namespace :reminders do
  desc "Run the ordinary reminder scan (only sends in live mode)"
  task run: :environment do
    ReminderJob.perform_now
  end

  desc "List eligible account and purchase IDs and message counts without sending"
  task preview: :environment do
    settings = Rails.configuration.x
    recipients = settings.reminder_email_mode == "pilot" ? settings.reminder_email_pilot_recipients : [ nil ]
    account_ids = Set.new
    message_count = 0
    recipients.each do |recipient|
      PurchaseReminder.eligible(recipient: recipient).each do |purchase|
        puts "Account ID #{purchase.user_id}, purchase ID #{purchase.id}"
        account_ids.add(purchase.user_id)
        message_count += 1
      end
    end
    puts "#{message_count} eligible message(s) for #{account_ids.size} verified, opted-in account(s)."
    held = ReminderDelivery.where(state: "uncertain").or(
      ReminderDelivery.where(state: "sending", updated_at: ..15.minutes.ago)
    )
    puts "#{held.count} delivery claim(s) held for review after an ambiguous outcome or interrupted send."
  end

  desc "Send one eligible reminder for an explicitly selected pilot purchase"
  task pilot: :environment do
    abort "Set CONFIRM_REMINDER_PILOT=send-one for this command." unless ENV["CONFIRM_REMINDER_PILOT"] == "send-one"
    settings = Rails.configuration.x
    abort "Gmail and REMINDER_EMAIL_MODE=pilot must be configured." unless
      settings.reminder_emails_enabled && settings.reminder_email_mode == "pilot"

    recipient = ENV.fetch("REMINDER_PILOT_RECIPIENT", "").strip.downcase
    abort "Select one address on the pilot allowlist." unless settings.reminder_email_pilot_recipients.include?(recipient)
    purchase_id = Integer(ENV["REMINDER_PILOT_PURCHASE_ID"], exception: false)
    abort "Set REMINDER_PILOT_PURCHASE_ID from the preview output." unless purchase_id&.positive?

    purchase = PurchaseReminder.eligible(recipient: recipient).find { |candidate| candidate.id == purchase_id }
    abort "That purchase has no eligible reminder." unless purchase

    outcome = PurchaseReminder.new(purchase, pilot_recipient: recipient).deliver
    abort "Pilot did not complete (#{outcome}). Check the preview before retrying." unless outcome == :sent
    puts "SMTP accepted one return deadline reminder. Check the configured inbox."
  end
end
