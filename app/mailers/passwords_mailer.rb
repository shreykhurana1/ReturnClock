class PasswordsMailer < ApplicationMailer
  before_deliver :require_allowed_recipient

  def self.allowed_for?(email)
    settings = Rails.configuration.x
    allowlist = settings.password_reset_allowed_recipients
    settings.password_resets_enabled && (allowlist.nil? || allowlist.include?(email))
  end

  def reset(user)
    @recipient = user.email_address
    @reset_url = edit_passwords_url(anchor: "token=#{user.password_reset_token}")
    @expires_in = user.password_reset_token_expires_in
    mail subject: "Reset your ReturnClock password", to: @recipient
  end

  def password_changed(user)
    @recipient = user.email_address
    mail subject: "Your ReturnClock password was reset", to: @recipient
  end

  private

  def require_allowed_recipient
    throw :abort unless self.class.allowed_for?(@recipient)
  end
end
