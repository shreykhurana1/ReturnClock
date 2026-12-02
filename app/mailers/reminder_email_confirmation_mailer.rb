class ReminderEmailConfirmationMailer < ApplicationMailer
  def confirm_address(user)
    @confirmation_url = reminder_email_confirmation_url(anchor: "token=#{user.generate_token_for(:reminder_email_confirmation)}")
    mail to: user.email_address, subject: "Confirm your ReturnClock reminder email"
  end
end
