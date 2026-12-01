namespace :gmail do
  desc "Send one Gmail SMTP test email to the configured developer inbox"
  task smtp_test: :environment do
    abort "Gmail SMTP smoke test is only available in production." unless Rails.env.production?
    abort "Set CONFIRM_GMAIL_SMTP_TEST=send-one for this command." unless ENV["CONFIRM_GMAIL_SMTP_TEST"] == "send-one"
    unless Rails.configuration.x.gmail_smtp_configured
      abort "Set GMAIL_SMTP_USERNAME and GMAIL_SMTP_APP_PASSWORD, and set MAIL_FROM_ADDRESS to the same Gmail address."
    end

    recipient = ENV.fetch("GMAIL_SMTP_TEST_RECIPIENT", "").strip
    unless URI::MailTo::EMAIL_REGEXP.match?(recipient)
      abort "Set GMAIL_SMTP_TEST_RECIPIENT to one email address you control."
    end

    delivery = GmailSmtpTestMailer.smoke_test(recipient)
    delivery.message.perform_deliveries = true
    delivery.deliver_now
    puts "Gmail accepted one ReturnClock SMTP test message. Check the configured inbox."
  rescue Net::SMTPError, OpenSSL::SSL::SSLError, SocketError, Timeout::Error, IOError, SystemCallError => error
    raise "Gmail SMTP smoke test failed (#{error.class.name}).", cause: nil
  end
end
