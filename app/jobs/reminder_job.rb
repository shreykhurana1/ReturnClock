class ReminderJob < ApplicationJob
  queue_as :default

  def perform
    settings = Rails.configuration.x
    return unless settings.reminder_emails_enabled && settings.reminder_email_mode == "live"

    PurchaseReminder.eligible.each do |purchase|
      PurchaseReminder.new(purchase).deliver
    rescue StandardError => error
      # An interrupted send stays claimed for review.
      Rails.logger.error("Return deadline reminder interrupted (#{error.class.name})")
    end
  end
end
