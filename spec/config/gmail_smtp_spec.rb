require "rails_helper"
require "open3"

RSpec.describe "Gmail SMTP configuration" do
  let(:gmail_settings) do
    {
      "GMAIL_SMTP_USERNAME" => " ReturnClock@gmail.com ",
      "GMAIL_SMTP_APP_PASSWORD" => "abcd efgh ijkl mnop",
      "MAIL_FROM_ADDRESS" => "returnclock@gmail.com"
    }
  end

  def boot_mail_configuration(environment: "production", settings: {})
    env = {
      "RAILS_ENV" => environment,
      "RAILS_MASTER_KEY" => nil,
      "SECRET_KEY_BASE" => "dummy-key-for-local-gmail-configuration-spec-only",
      "DATABASE_URL" => "postgresql:///unused_gmail_config_spec",
      "APP_HOST" => "returnclock.example.test",
      "RAILS_LOG_LEVEL" => "warn",
      "GMAIL_SMTP_USERNAME" => nil,
      "GMAIL_SMTP_APP_PASSWORD" => nil,
      "MAIL_FROM_ADDRESS" => nil,
      "PASSWORD_RESETS_ENABLED" => nil,
      "PASSWORD_RESET_ALLOWED_RECIPIENTS" => nil,
      "REMINDER_EMAIL_MODE" => nil,
      "REMINDER_EMAIL_PILOT_RECIPIENTS" => nil
    }.merge(settings)

    script = <<~'RUBY'
      require "net/smtp"
      Net::SMTP.prepend(Module.new do
        def start(...)
          raise "Network delivery must not run in this check"
        end
      end)
      require "./config/environment"

      mailer = GmailSmtpTestMailer
      message = mailer.smoke_test("developer@example.test").message
      message.deliver
      probe_user = Struct.new(:email_address) do
        def generate_token_for(_purpose)
          "dummy-confirmation-token"
        end
      end.new("recipient@example.test")
      confirmation = ReminderEmailConfirmationMailer.confirm_address(probe_user).message
      confirmation_link = Nokogiri::HTML(confirmation.html_part.body.decoded).at_css("a")["href"]
      reset_user = Struct.new(:email_address, :password_reset_token, :password_reset_token_expires_in)
        .new("recipient@example.test", "dummy-reset-token", 15.minutes)
      reset = PasswordsMailer.reset(reset_user).message
      reset_link = Nokogiri::HTML(reset.html_part.body.decoded).at_css("a")["href"]
      reminder_settings = Rails.configuration.x
      unless reminder_settings.reminder_emails_enabled
        ReminderJob.perform_now
        ReminderEmailConfirmationJob.perform_now(-1, "dummy-request")
      end
      smtp = mailer.smtp_settings || {}
      puts JSON.generate(
        configured: Rails.configuration.x.gmail_smtp_configured,
        reminders_enabled: Rails.configuration.x.reminder_emails_enabled,
        reminder_mode: Rails.configuration.x.reminder_email_mode,
        pilot_recipients: Rails.configuration.x.reminder_email_pilot_recipients,
        confirmation_link: confirmation_link,
        recovery_enabled: Rails.configuration.x.password_resets_enabled,
        reset_link: reset_link,
        reset_recipient_allowed: PasswordsMailer.allowed_for?("recipient@example.test"),
        unlisted_reset_allowed: PasswordsMailer.allowed_for?("unlisted@example.test"),
        delivery_method: mailer.delivery_method,
        perform_deliveries: mailer.perform_deliveries,
        raise_delivery_errors: mailer.raise_delivery_errors,
        mailer_logging_disabled: mailer.logger.nil?,
        sender: message[:from].display_names,
        from: message.from,
        host: mailer.default_url_options[:host],
        protocol: mailer.default_url_options[:protocol],
        smtp: smtp.slice(:address, :port, :authentication, :enable_starttls, :openssl_verify_mode, :open_timeout, :read_timeout),
        auth_matches: smtp[:user_name] == "returnclock@gmail.com" && smtp[:password] == "abcdefghijklmnop",
        test_deliveries: ActionMailer::Base.deliveries.size
      )
    RUBY
    output, errors, status = Open3.capture3(env, RbConfig.ruby, "-e", script, chdir: Rails.root.to_s)
    expect(status.success?).to be(true), errors
    JSON.parse(output.lines.last, symbolize_names: true)
  end

  it "boots production with email, reminders, and recovery disabled by default" do
    expect(boot_mail_configuration).to include(
      configured: false, reminders_enabled: false, recovery_enabled: false, perform_deliveries: false,
      host: "returnclock.example.test", protocol: "https", from: [ "from@example.com" ]
    )
  end

  it "configures Gmail with mandatory verified STARTTLS while ordinary delivery remains off" do
    expect(boot_mail_configuration(settings: gmail_settings)).to include(
      configured: true, reminders_enabled: false, recovery_enabled: false, perform_deliveries: false,
      delivery_method: "smtp", raise_delivery_errors: true, mailer_logging_disabled: true,
      sender: [ "ReturnClock" ], from: [ "returnclock@gmail.com" ], auth_matches: true,
      confirmation_link: "https://returnclock.example.test/reminder-email/confirm#token=dummy-confirmation-token",
      smtp: {
        address: "smtp.gmail.com", port: 587, authentication: "plain", enable_starttls: "always",
        openssl_verify_mode: "peer", open_timeout: 5, read_timeout: 10
      }
    )
  end

  it "fails closed when the app password is missing" do
    settings = gmail_settings.merge("GMAIL_SMTP_APP_PASSWORD" => " ")
    expect(boot_mail_configuration(settings: settings)).to include(configured: false, perform_deliveries: false)
  end

  it "fails closed when the sender does not match the authenticated Gmail account" do
    settings = gmail_settings.merge("MAIL_FROM_ADDRESS" => "other@gmail.com")
    expect(boot_mail_configuration(settings: settings)).to include(configured: false, perform_deliveries: false)
  end

  it "requires a nonempty, valid allowlist in pilot mode" do
    settings = gmail_settings.merge("REMINDER_EMAIL_MODE" => "pilot", "REMINDER_EMAIL_PILOT_RECIPIENTS" => "invalid")
    expect(boot_mail_configuration(settings: settings)).to include(reminders_enabled: false, reminder_mode: "pilot")
    settings["REMINDER_EMAIL_PILOT_RECIPIENTS"] = " Test@Example.test,invalid "
    expect(boot_mail_configuration(settings: settings)).to include(
      reminders_enabled: true, reminder_mode: "pilot", pilot_recipients: [ "test@example.test" ], perform_deliveries: false
    )
  end

  it "requires both explicit live mode and valid Gmail configuration" do
    settings = { "REMINDER_EMAIL_MODE" => "live" }
    expect(boot_mail_configuration(settings: settings)).to include(reminders_enabled: false)
    expect(boot_mail_configuration(settings: gmail_settings.merge(settings))).to include(
      reminders_enabled: true, reminder_mode: "live", perform_deliveries: false, recovery_enabled: false
    )
  end

  it "supports public recovery with HTTPS and keeps the reminder mode independent" do
    settings = gmail_settings.merge("PASSWORD_RESETS_ENABLED" => "true", "REMINDER_EMAIL_MODE" => "live")
    expect(boot_mail_configuration(settings: settings)).to include(
      recovery_enabled: true, reminders_enabled: true, reset_recipient_allowed: true, unlisted_reset_allowed: true,
      reset_link: "https://returnclock.example.test/passwords/edit#token=dummy-reset-token"
    )
  end

  it "limits the pilot to configured addresses and fails closed on invalid configuration" do
    settings = gmail_settings.merge("PASSWORD_RESETS_ENABLED" => "true", "PASSWORD_RESET_ALLOWED_RECIPIENTS" => " RECIPIENT@example.test ")
    expect(boot_mail_configuration(settings: settings)).to include(
      recovery_enabled: true, reset_recipient_allowed: true, unlisted_reset_allowed: false, reminders_enabled: false
    )
    expect(boot_mail_configuration(settings: settings.merge("PASSWORD_RESET_ALLOWED_RECIPIENTS" => ""))).to include(recovery_enabled: false)
    expect(boot_mail_configuration(settings: settings.merge("GMAIL_SMTP_APP_PASSWORD" => nil))).to include(recovery_enabled: false)
  end

  %w[development test].each do |environment|
    it "uses the in-memory mailer in #{environment} even when Gmail credentials are present" do
      expect(boot_mail_configuration(environment: environment, settings: gmail_settings))
        .to include(delivery_method: "test", test_deliveries: 1, auth_matches: false)
    end
  end
end
