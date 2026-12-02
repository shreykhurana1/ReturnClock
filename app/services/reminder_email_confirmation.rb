class ReminderEmailConfirmation
  COOLDOWN = 5.minutes
  IP_LIMIT = 10
  ACCOUNT_DAILY_LIMIT = 3

  def self.sending_allowed?(user)
    settings = Rails.configuration.x
    return false unless settings.reminder_emails_enabled
    return false if Rails.env.production? && !Rails.configuration.action_mailer.default_url_options[:host].to_s.match?(/\A[a-z0-9-]+(?:\.[a-z0-9-]+)+\z/i)

    settings.reminder_email_mode == "live" ||
      (settings.reminder_email_mode == "pilot" && settings.reminder_email_pilot_recipients.include?(user.email_address))
  end

  def self.request(user, ip:)
    requested_at = user.with_lock do
      return :unnecessary unless user.email_reminders_opted_in? && !user.reminder_email_verified?
      return :paused unless sending_allowed?(user)
      return :limited if user.reminder_confirmation_requested_at && user.reminder_confirmation_requested_at > COOLDOWN.ago

      return :limited if rate_limited?(user, ip)

      user.update!(reminder_confirmation_requested_at: Time.current)
      user.reminder_confirmation_requested_at.utc.iso8601(6)
    end

    ReminderEmailConfirmationJob.perform_later(user.id, requested_at) ? :queued : :unavailable
  rescue ActiveJob::EnqueueError, SolidQueue::Job::EnqueueError => error
    Rails.logger.warn("Reminder email confirmation could not be queued (#{error.class.name})")
    :unavailable
  end

  def self.notice(outcome)
    case outcome
    when :queued then "Confirmation email requested. Check your inbox."
    when :paused then "Confirmation emails are currently unavailable for this account."
    when :limited then "Please wait before requesting another confirmation email."
    when :unavailable then "We could not request a confirmation email. Try again later."
    end
  end

  def self.confirm(token, account: nil)
    return false unless token.is_a?(String) && token.present?

    user = User.find_by_token_for(:reminder_email_confirmation, token)
    return false unless user && (!account || account.id == user.id)

    user.with_lock do
      next false if user.reminder_email_verified? || !user.email_reminders_opted_in?
      next false unless User.uncached { User.find_by_token_for(:reminder_email_confirmation, token) }

      user.update!(reminder_email_verified_address: user.email_address)
    end
  rescue ActiveRecord::RecordNotFound
    false
  end

  def self.rate_limited?(user, ip)
    ip_attempts = Rails.cache.increment("reminder-email-confirmation:ip:#{ip}", 1, expires_in: 1.hour)
    return true if ip_attempts && ip_attempts > IP_LIMIT

    account_attempts = Rails.cache.increment("reminder-email-confirmation:account:#{user.id}", 1, expires_in: 1.day)
    account_attempts && account_attempts > ACCOUNT_DAILY_LIMIT
  end
  private_class_method :rate_limited?
end
