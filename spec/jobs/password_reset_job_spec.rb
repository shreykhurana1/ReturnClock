require "rails_helper"

RSpec.describe PasswordResetJob, type: :job do
  let!(:allowed) { User.create!(email_address: "allowed@example.com", password: "Password1!") }
  let!(:blocked) { User.create!(email_address: "blocked@example.com", password: "Password1!") }

  it "delivers only for accounts currently on the pilot allowlist" do
    allow(Rails.configuration.x).to receive(:password_reset_allowed_recipients)
      .and_return([ allowed.email_address, "unknown@example.com" ])

    expect do
      [ allowed.email_address, blocked.email_address, "unknown@example.com" ].each do |email|
        described_class.perform_now(email)
      end
    end.to change(ActionMailer::Base.deliveries, :count).by(1)
    expect(ActionMailer::Base.deliveries.last.to).to eq([ allowed.email_address ])
  end

  it "does not deliver work already enqueued when recovery is switched off" do
    allow(Rails.configuration.x).to receive(:password_resets_enabled).and_return(false)

    expect { described_class.perform_now(allowed.email_address) }.not_to change(ActionMailer::Base.deliveries, :count)
  end

  it "fails visibly but strips details from SMTP authentication errors" do
    allow(PasswordsMailer).to receive(:reset).with(allowed)
      .and_raise(Net::SMTPAuthenticationError, "private provider response")

    expect { described_class.perform_now(allowed.email_address) }
      .to raise_error(described_class::DeliveryError, "Password reset email delivery failed (Net::SMTPAuthenticationError)") { |error|
        expect(error.cause).to be_nil
      }
  end
end
