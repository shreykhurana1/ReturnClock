require "rails_helper"

RSpec.describe PasswordResetJob, type: :job do
  let!(:user) { User.create!(email_address: "recovery-job@example.com", password: "Password1!") }
  let!(:other) { User.create!(email_address: "unlisted-job@example.com", password: "Password1!") }

  before { ActionMailer::Base.deliveries.clear }

  describe "shared recovery request capacity" do
    let(:cache) { SolidCache::Store.new(namespace: "recovery-capacity-spec") }

    before { allow(Rails).to receive(:cache).and_return(cache) }

    it "limits each quarter-hour and the full UTC day" do
      ActiveJob::Base.queue_adapter.enqueued_jobs.clear
      start = Time.utc(2026, 12, 1, 12)
      4.times do |window|
        travel_to(start + window * 15.minutes)
        5.times { |number| described_class.request("window-#{window}-#{number}@example.com") }
        expect(described_class.request("overflow-#{window}@example.com")).to be_nil
      end
      expect(described_class).to have_been_enqueued.exactly(20).times

      travel_to(start + 1.hour)
      expect(described_class.request("daily-overflow@example.com")).to be_nil
      travel_to(Time.utc(2026, 12, 2))
      expect { described_class.request("next-day@example.com") }.to have_enqueued_job(described_class)
    end

    it "does not enqueue work if the shared counter cannot reserve capacity" do
      allow(cache).to receive(:increment).and_call_original
      allow(cache).to receive(:increment).with(a_string_starting_with("password-reset-budget:"), 1, expires_in: 15.minutes)
        .and_return(nil)

      expect { described_class.request(user.email_address) }.not_to have_enqueued_job(described_class)
    end
  end

  it "only delivers a public reset to a registered address, independent of reminder settings" do
    expect(user).not_to be_email_reminders_opted_in
    expect(user).not_to be_reminder_email_verified
    allow(Rails.configuration.x).to receive(:reminder_emails_enabled).and_return(false)

    described_class.perform_now(user.email_address)
    described_class.perform_now("unknown@example.com")

    expect(ActionMailer::Base.deliveries.map(&:to)).to eq([ [ user.email_address ] ])
  end

  it "rechecks the production flag and pilot allowlist at execution" do
    allow(Rails.configuration.x).to receive(:password_resets_enabled).and_return(false)
    described_class.perform_now(user.email_address)
    expect(ActionMailer::Base.deliveries).to be_empty

    allow(Rails.configuration.x).to receive(:password_resets_enabled).and_return(true)
    allow(Rails.configuration.x).to receive(:password_reset_allowed_recipients).and_return([ user.email_address ])
    described_class.perform_now(other.email_address)
    described_class.perform_now(user.email_address)

    expect(ActionMailer::Base.deliveries.map(&:to)).to eq([ [ user.email_address ] ])
  end

  it "sends a completion notice without a reset link or credential" do
    described_class.perform_now(user.email_address, completed: true)
    mail = ActionMailer::Base.deliveries.sole
    expect(mail.subject).to eq("Your ReturnClock password was reset")
    expect(mail.text_part.body.decoded).to include("previous sessions were signed out")
    expect(mail.html_part.body.decoded).not_to include("#token=", "Password1!")
  end

  it "reports SMTP errors without provider response text" do
    allow(PasswordsMailer).to receive(:reset).with(user).and_raise(Net::ReadTimeout, "private provider response")
    expect(Rails.logger).to receive(:warn).with("Password recovery email delivery failed (Net::ReadTimeout)")
    described_class.perform_now(user.email_address)
    expect(ActionMailer::Base.deliveries).to be_empty
  end
end
