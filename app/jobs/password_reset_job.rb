class PasswordResetJob < ApplicationJob
  class DeliveryError < StandardError; end

  self.log_arguments = false

  def perform(email_address)
    return unless PasswordsMailer.recipient_allowed?(email_address)

    user = User.find_by(email_address: email_address)
    PasswordsMailer.reset(user).deliver_now if user
  rescue Net::SMTPError, IOError, SystemCallError, SocketError, Timeout::Error, OpenSSL::SSL::SSLError => error
    # Keep provider response text and credentials out of persisted job errors and logs.
    raise DeliveryError, "Password reset email delivery failed (#{error.class.name})", cause: nil
  end
end
