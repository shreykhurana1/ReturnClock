class ReminderEmailConfirmationJob < ApplicationJob
  queue_as :default

  def perform(user_id, requested_at)
    return unless Rails.configuration.x.reminder_emails_enabled

    user = User.find_by(id: user_id)
    return unless user&.email_reminders_opted_in? && !user.reminder_email_verified?
    request_time = user.reminder_confirmation_requested_at
    return unless request_time&.utc&.iso8601(6) == requested_at && request_time > 30.minutes.ago
    return unless ReminderEmailConfirmation.sending_allowed?(user)

    delivery = ReminderEmailConfirmationMailer.confirm_address(user)
    delivery.message.perform_deliveries = true
    delivery.message.raise_delivery_errors = true
    delivery.deliver_now
  rescue Net::SMTPError, OpenSSL::SSL::SSLError, SocketError, Timeout::Error, IOError, SystemCallError => error
    Rails.logger.warn("Reminder email confirmation delivery failed (#{error.class.name})")
  end
end
