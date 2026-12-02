require "rails_helper"

RSpec.describe ReminderEmailConfirmationJob, type: :job do
  let(:user) do
    User.create!(email_address: "student@example.com", password: "Password1!",
      email_reminders_opted_in: true, reminder_confirmation_requested_at: Time.current.change(usec: 0))
  end
  let(:request_time) { user.reminder_confirmation_requested_at.utc.iso8601(6) }

  before { ActionMailer::Base.deliveries.clear }

  it "rechecks off mode and the pilot allowlist after a job was queued" do
    allow(Rails.configuration.x).to receive(:reminder_email_mode).and_return("off")
    described_class.perform_now(user.id, request_time)
    allow(Rails.configuration.x).to receive(:reminder_email_mode).and_return("pilot")
    described_class.perform_now(user.id, request_time)
    expect(ActionMailer::Base.deliveries).to be_empty

    allow(Rails.configuration.x).to receive(:reminder_email_pilot_recipients).and_return([ user.email_address ])
    described_class.perform_now(user.id, request_time)
    expect(ActionMailer::Base.deliveries.sole.to).to eq([ user.email_address ])
  end

  it "skips an outdated request even if the user is still opted in" do
    request_time
    travel 31.minutes { described_class.perform_now(user.id, request_time) }
    expect(ActionMailer::Base.deliveries).to be_empty
  end

  it "skips an account that has since opted out" do
    user.update!(email_reminders_opted_in: false)
    described_class.perform_now(user.id, request_time)
    expect(ActionMailer::Base.deliveries).to be_empty
  end

  it "reports SMTP failure without logging provider details or marking ownership" do
    allow(ReminderEmailConfirmationMailer).to receive(:confirm_address).and_raise(Net::ReadTimeout, "private provider response")
    expect(Rails.logger).to receive(:warn).with("Reminder email confirmation delivery failed (Net::ReadTimeout)")
    described_class.perform_now(user.id, request_time)
    expect(user.reload).not_to be_reminder_email_verified
    expect(ActionMailer::Base.deliveries).to be_empty
  end
end
