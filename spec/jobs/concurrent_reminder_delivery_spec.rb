require "rails_helper"

RSpec.describe "Concurrent reminder delivery", type: :job do
  self.use_transactional_tests = false

  it "claims a deadline once and releases database locks before SMTP" do
    user = User.create!(email_address: "concurrent-reminder@example.com", password: "Password1!",
      email_reminders_opted_in: true, reminder_email_verified_address: "concurrent-reminder@example.com")
    policy = user.store_policies.create!(store_name: "Target", window_days: 30)
    purchase = user.purchases.create!(store_policy: policy, item_name: "Jacket", price: 20, purchase_date: Date.current - 29)
    entered_mailer = Queue.new
    release_mailer = Queue.new
    initial_deliveries = ActionMailer::Base.deliveries.size

    allow(ReminderMailer).to receive(:return_deadline).and_wrap_original do |mailer, record|
      entered_mailer << true
      Timeout.timeout(10) { release_mailer.pop }
      mailer.call(record)
    end

    first = Thread.new { Rails.application.executor.wrap { ReminderJob.perform_now } }
    Timeout.timeout(10) { entered_mailer.pop }
    expect(purchase.reminder_deliveries.sole.state).to eq("sending")
    Timeout.timeout(5) do
      ReminderJob.perform_now
      purchase.update!(item_name: "Edited while sending")
    end

    release_mailer << true
    Timeout.timeout(10) { first.value }
    expect(ActionMailer::Base.deliveries.size - initial_deliveries).to eq(1)
    expect(purchase.reminder_deliveries.sole).to have_attributes(state: "sent", attempts: 1)
  ensure
    release_mailer&.push(true)
    first&.join(10)
    user&.destroy!
  end
end
