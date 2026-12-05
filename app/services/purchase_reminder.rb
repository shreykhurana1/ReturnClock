class PurchaseReminder
  def self.eligible(recipient: nil)
    today = Time.current.utc.to_date
    # The UTC window is only a prefilter. Each owner's local date is checked below.
    purchases = Purchase.genuine.joins(:user).includes(:user)
      .where(status: Purchase::OPEN_STATUSES, reminded_at: nil, returned_at: nil, refunded_at: nil,
             return_by: (today - 1)..(today + User::REMINDER_OPTIONS.values.max + 1))
      .where(users: { email_reminders_opted_in: true })
      .where("users.reminder_email_verified_address = users.email_address")
    purchases = purchases.where(users: { email_address: recipient }) if recipient

    purchases.find_each.lazy.select do |purchase|
      eligible_now?(purchase) && ready_for_delivery?(purchase)
    end
  end

  def self.eligible_now?(purchase)
    return false if purchase.onboarding_sample?

    owner = purchase.user
    return false unless owner&.email_reminders_opted_in? && owner.reminder_email_verified_address == owner.email_address
    return false unless Purchase::OPEN_STATUSES.include?(purchase.status)
    return false if purchase.reminded_at || purchase.returned_at || purchase.refunded_at

    today = Time.current.in_time_zone(owner.time_zone).to_date
    (today..(today + owner.reminder_days_before)).cover?(purchase.return_by)
  end

  def self.ready_for_delivery?(purchase)
    delivery = purchase.reminder_deliveries.find_by(return_by: purchase.return_by)
    !delivery || delivery.state == "pending" || (delivery.state == "retryable" && delivery.retry_at <= Time.current)
  end

  def initialize(purchase, pilot_recipient: nil)
    @purchase = purchase
    @pilot_recipient = pilot_recipient
  end

  def deliver
    return :disabled unless sending_allowed?
    return :skipped unless self.class.eligible_now?(@purchase)

    claim = ReminderDelivery.claim(@purchase, Time.current)
    return :skipped unless claim

    purchase = Purchase.uncached do
      Purchase.includes(:user, :store_policy).find_by(id: claim.purchase_id, return_by: claim.return_by)
    end
    unless purchase && (!@pilot_recipient || purchase.user.email_address == @pilot_recipient) && self.class.eligible_now?(purchase)
      claim.release
      return :skipped
    end

    outcome = send_message(purchase)
    case outcome
    when :sent then claim.mark_sent
    when :retry then claim.retry_or_fail
    else claim.record_outcome(outcome.to_s)
    end
    outcome
  end

  private

  def sending_allowed?
    settings = Rails.configuration.x
    return false unless settings.reminder_emails_enabled
    return settings.reminder_email_mode == "live" unless @pilot_recipient

    settings.reminder_email_mode == "pilot" && settings.reminder_email_pilot_recipients.include?(@pilot_recipient)
  end

  def send_message(purchase)
    delivery = ReminderMailer.return_deadline(purchase)
    delivery.message.perform_deliveries = true
    delivery.message.raise_delivery_errors = true
    delivery.deliver_now
    :sent
  rescue Net::OpenTimeout, SocketError, Errno::ECONNREFUSED, Errno::EHOSTUNREACH, Errno::ENETUNREACH => error
    delivery_problem(:retry, error)
  rescue Net::SMTPAuthenticationError, Net::SMTPFatalError, Net::SMTPSyntaxError, OpenSSL::SSL::SSLError => error
    delivery_problem(:failed, error)
  rescue Net::SMTPError, IOError, Timeout::Error, SystemCallError => error
    # The connection may have failed after the server accepted the message.
    delivery_problem(:uncertain, error)
  end

  def delivery_problem(outcome, error)
    Rails.logger.warn("Return deadline reminder #{outcome} (#{error.class.name})")
    outcome
  end
end
