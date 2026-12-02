class PasswordResetJob < ApplicationJob
  queue_as :default
  self.log_arguments = false

  REQUEST_BUDGETS = { 15.minutes => 5, 1.day => 20 }.freeze
  REQUEST_BUDGET_LOCK = 0x5254434C50575253 # Dedicated PostgreSQL advisory lock for recovery requests.

  def self.request(email)
    enqueue(email) if reserve_request(email)
  end

  def self.enqueue(email, completed: false)
    perform_later(email, completed: completed)
  rescue ActiveJob::EnqueueError, SolidQueue::Job::EnqueueError => error
    Rails.logger.warn("Password recovery email could not be queued (#{error.class.name})")
  end

  def perform(email, completed: false)
    return unless PasswordsMailer.allowed_for?(email)
    return if enqueued_at && enqueued_at < 15.minutes.ago

    user = User.find_by(email_address: email)
    return unless user

    delivery = completed ? PasswordsMailer.password_changed(user) : PasswordsMailer.reset(user)
    delivery.message.perform_deliveries = true
    delivery.message.raise_delivery_errors = true
    delivery.deliver_now
  rescue Net::SMTPError, OpenSSL::SSL::SSLError, SocketError, Timeout::Error, IOError, SystemCallError => error
    # SMTP may have accepted the message before a timeout. Let the user request another link.
    Rails.logger.warn("Password recovery email delivery failed (#{error.class.name})")
  end

  private_class_method def self.reserve_request(email)
    cache = Rails.cache
    unless cache.is_a?(SolidCache::Store)
      return !Rails.env.production? && within_address_limit?(cache, email)
    end

    SolidCache::Entry.with_connection do |connection|
      connection.transaction do
        # Solid Cache can race on the first increment of a missing key. Serialize all reservations.
        connection.execute("SELECT pg_advisory_xact_lock(#{REQUEST_BUDGET_LOCK})")
        within_shared_budget?(cache, email)
      end
    end
  rescue ActiveRecord::ActiveRecordError => error
    Rails.logger.warn("Password recovery rate limit unavailable (#{error.class.name})")
    false
  end

  private_class_method def self.within_shared_budget?(cache, email)
    now = Time.current.to_i
    budgets = REQUEST_BUDGETS.map do |window, limit|
      [ "password-reset-budget:#{window.to_i}:#{now / window.to_i}", window, limit ]
    end
    return false if budgets.any? { |key, _, limit| cache.read(key).to_i >= limit }
    return false unless within_address_limit?(cache, email)

    budgets.all? do |key, window, limit|
      count = cache.increment(key, 1, expires_in: window)
      count && count <= limit
    end
  end

  private_class_method def self.within_address_limit?(cache, email)
    # Apply the same throttling before enqueueing, regardless of account existence.
    key = "password-reset-email:#{Digest::SHA256.hexdigest(email)}"
    return false unless cache.write("#{key}:cooldown", true, expires_in: 5.minutes, unless_exist: true)

    count = cache.increment("#{key}:daily", 1, expires_in: 1.day)
    count ? count <= 3 : cache.is_a?(ActiveSupport::Cache::NullStore)
  end
end
