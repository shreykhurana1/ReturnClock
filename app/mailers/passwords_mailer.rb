class PasswordsMailer < ApplicationMailer
  before_deliver :require_allowed_recipient

  def self.recipient_allowed?(email_address)
    settings = Rails.configuration.x
    allowlist = settings.password_reset_allowed_recipients
    settings.password_resets_enabled && (allowlist.nil? || allowlist.include?(email_address))
  end

  def reset(user)
    @recipient = user.email_address
    @reset_url = edit_passwords_url(anchor: "token=#{user.password_reset_token}")
    @expires_in = user.password_reset_token_expires_in

    headers["X-Mailgun-Track"] = "no"
    headers["X-Mailgun-Track-Clicks"] = "no"
    headers["X-Mailgun-Track-Opens"] = "no"
    headers["X-Mailgun-Require-TLS"] = "yes"
    mail subject: "Reset your ReturnClock password", to: @recipient
  end

  private
    def require_allowed_recipient
      throw :abort unless self.class.recipient_allowed?(@recipient)
    end
end
