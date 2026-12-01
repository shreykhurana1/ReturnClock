class GmailSmtpTestMailer < ApplicationMailer
  def smoke_test(recipient)
    mail(to: recipient, subject: "ReturnClock SMTP test") do |format|
      format.text { render plain: "This is a one-time email to verify ReturnClock's SMTP configuration." }
    end
  end
end
