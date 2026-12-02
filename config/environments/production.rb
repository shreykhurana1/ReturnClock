require "active_support/core_ext/integer/time"

Rails.application.configure do
  # Settings specified here will take precedence over those in config/application.rb.

  # Code is not reloaded between requests.
  config.enable_reloading = false

  # Eager load code on boot for better performance and memory savings (ignored by Rake tasks).
  config.eager_load = true

  # Full error reports are disabled.
  config.consider_all_requests_local = false

  # Turn on fragment caching in view templates.
  config.action_controller.perform_caching = true

  # Cache assets for far-future expiry since they are all digest stamped.
  config.public_file_server.headers = { "cache-control" => "public, max-age=#{1.year.to_i}" }

  # Enable serving of images, stylesheets, and JavaScripts from an asset server.
  # config.asset_host = "http://assets.example.com"

  # Store uploaded files on the local file system (see config/storage.yml for options).
  config.active_storage.service = :local

  # Heroku supplies X-Forwarded-Proto. Preserve it so HTTP still redirects.
  config.assume_ssl = false

  # Force all access to the app over SSL, use Strict-Transport-Security, and use secure cookies.
  config.force_ssl = true

  # Skip http-to-https redirect for the default health check endpoint.
  # config.ssl_options = { redirect: { exclude: ->(request) { request.path == "/up" } } }

  # Log to STDOUT with the current request id as a default log tag.
  config.log_tags = [ :request_id ]
  config.logger   = ActiveSupport::TaggedLogging.logger(STDOUT)

  # Change to "debug" to log everything (including potentially personally-identifiable information!).
  config.log_level = ENV.fetch("RAILS_LOG_LEVEL", "info")

  # Prevent health checks from clogging up the logs.
  config.silence_healthcheck_path = "/up"

  # Don't log any deprecations.
  config.active_support.report_deprecations = false

  # Replace the default in-process memory cache store with a durable alternative.
  config.cache_store = :solid_cache_store

  # Replace the default in-process and non-durable queuing backend for Active Job.
  config.active_job.queue_adapter = :solid_queue
  # Solid Queue inherits the application's primary database connection.

  # Set host to be used by links generated in mailer templates.
  config.action_mailer.default_url_options = { host: ENV["APP_HOST"], protocol: "https" }

  # Application email requires an explicitly authorized per-message send.
  config.action_mailer.perform_deliveries = false
  config.action_mailer.raise_delivery_errors = true

  gmail_username = ENV.fetch("GMAIL_SMTP_USERNAME", "").strip.downcase
  gmail_app_password = ENV.fetch("GMAIL_SMTP_APP_PASSWORD", "").delete(" ").strip
  from_address = ENV.fetch("MAIL_FROM_ADDRESS", "").strip.downcase
  config.x.gmail_smtp_configured = URI::MailTo::EMAIL_REGEXP.match?(gmail_username) &&
    gmail_app_password.present? && from_address == gmail_username

  # An unset allowlist allows public recovery. A configured empty list fails closed.
  config.x.password_reset_allowed_recipients = ENV["PASSWORD_RESET_ALLOWED_RECIPIENTS"]&.split(",")&.filter_map do |value|
    email = value.strip.downcase
    email if URI::MailTo::EMAIL_REGEXP.match?(email)
  end
  config.x.password_resets_enabled = ENV["PASSWORD_RESETS_ENABLED"] == "true" &&
    config.x.gmail_smtp_configured &&
    ENV["APP_HOST"].to_s.match?(/\A[a-z0-9-]+(?:\.[a-z0-9-]+)+\z/i) &&
    config.x.password_reset_allowed_recipients != []

  config.x.reminder_email_mode = ENV.fetch("REMINDER_EMAIL_MODE", "off")
  config.x.reminder_email_pilot_recipients = ENV.fetch("REMINDER_EMAIL_PILOT_RECIPIENTS", "")
    .split(",").map { |email| email.strip.downcase }.uniq.select { |email| URI::MailTo::EMAIL_REGEXP.match?(email) }
  config.x.reminder_emails_enabled = config.x.gmail_smtp_configured &&
    (config.x.reminder_email_mode == "live" ||
      (config.x.reminder_email_mode == "pilot" && config.x.reminder_email_pilot_recipients.any?))

  if config.x.gmail_smtp_configured
    config.action_mailer.default_options = { from: "ReturnClock <#{from_address}>" }
    config.action_mailer.delivery_method = :smtp
    config.action_mailer.smtp_settings = {
      address: "smtp.gmail.com", port: 587, authentication: :plain,
      user_name: gmail_username, password: gmail_app_password,
      enable_starttls: :always, openssl_verify_mode: "peer", open_timeout: 5, read_timeout: 10
    }
  end

  # Enable locale fallbacks for I18n (makes lookups for any locale fall back to
  # the I18n.default_locale when a translation cannot be found).
  config.i18n.fallbacks = true

  # Do not dump schema after migrations.
  config.active_record.dump_schema_after_migration = false

  # Only use :id for inspections in production.
  config.active_record.attributes_for_inspect = [ :id ]

  # Enable DNS rebinding protection and other `Host` header attacks.
  config.hosts << ENV["APP_HOST"] if ENV["APP_HOST"].present?
  # config.hosts = [
  #   "example.com",     # Allow requests from example.com
  #   /.*\.example\.com/ # Allow requests from subdomains like `www.example.com`
  # ]
  #
  # Skip DNS rebinding protection for the default health check endpoint.
  # config.host_authorization = { exclude: ->(request) { request.path == "/up" } }
end
