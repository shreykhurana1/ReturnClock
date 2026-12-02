require "rails_helper"
require "fugit"

RSpec.describe ReminderJob, type: :job do
  let(:user) { User.create!(email_address: "someone@example.com", password: "Password1!",
    email_reminders_opted_in: true, reminder_email_verified_address: "someone@example.com") }
  let(:policy) { user.store_policies.create!(store_name: "Target", window_days: 30) }
  let(:today) { Date.new(2026, 12, 28) }

  # Bought on Nov 30 with a 30-day window, so the deadline is Dec 30.
  def add_purchase(owner: user, **attributes)
    owner_policy = owner == user ? policy : owner.store_policies.create!(store_name: "Target", window_days: 30)
    owner.purchases.create!({ store_policy: owner_policy, item_name: "Jacket", price: 20, purchase_date: Date.new(2026, 11, 30) }.merge(attributes))
  end

  def scan_on(date)
    travel_to(date.noon) { described_class.perform_now }
  end

  def deliveries_to(email)
    ActionMailer::Base.deliveries.select { |mail| mail.to.include?(email) }
  end

  before { ActionMailer::Base.deliveries.clear }

  it "emails once when the deadline is within the owner's lead time" do
    purchase = add_purchase
    scan_on(today)
    mail = deliveries_to(user.email_address).sole
    expect(mail.subject).to eq("Return Jacket to Target by Dec 30, 2026")
    expect(purchase.reload.reminded_at).to be_present
  end

  it "waits until the lead time is reached" do
    add_purchase
    scan_on(today - 1)
    expect(ActionMailer::Base.deliveries).to be_empty
  end

  it "follows each user's own lead time" do
    user.update!(reminder_days_before: 7)
    add_purchase
    scan_on(Date.new(2026, 12, 23))
    expect(deliveries_to(user.email_address).size).to eq(1)
  end

  it "sends each purchase only one reminder" do
    add_purchase
    scan_on(today)
    scan_on(today + 1)
    expect(deliveries_to(user.email_address).size).to eq(1)
  end

  it "skips purchases whose deadline has passed" do
    add_purchase
    scan_on(Date.new(2026, 12, 31))
    expect(ActionMailer::Base.deliveries).to be_empty
  end

  { "active" => 1, "returning" => 1, "keeping" => 0, "shipped_back" => 0, "refund_pending" => 0, "refunded" => 0 }.each do |status, count|
    it "sends #{count} reminder(s) for a #{status} purchase" do
      add_purchase(status: status)
      scan_on(today)
      expect(ActionMailer::Base.deliveries.size).to eq(count)
    end
  end

  it "emails only the purchase's owner" do
    other = User.create!(email_address: "bob@example.com", password: "Password1!",
      email_reminders_opted_in: true, reminder_email_verified_address: "bob@example.com")
    add_purchase
    add_purchase(owner: other, purchase_date: Date.new(2026, 12, 20))
    scan_on(today)
    expect(deliveries_to(other.email_address)).to be_empty
    expect(deliveries_to(user.email_address).size).to eq(1)
  end

  it "sends nothing when reminder emails are disabled, as in production" do
    allow(Rails.configuration.x).to receive(:reminder_emails_enabled).and_return(false)
    purchase = add_purchase
    scan_on(today)
    expect(ActionMailer::Base.deliveries).to be_empty
    expect(purchase.reload.reminded_at).to be_nil
  end

  it "requires both consent and verified ownership of the current account address" do
    purchase = add_purchase
    user.update!(email_reminders_opted_in: false)
    scan_on(today)
    user.update!(email_reminders_opted_in: true, reminder_email_verified_address: nil)
    scan_on(today)
    user.update!(reminder_email_verified_address: "old-address@example.com")
    scan_on(today)
    expect(ActionMailer::Base.deliveries).to be_empty
    expect(purchase.reminder_deliveries).to be_empty
  end

  it "does not start bulk sending in pilot mode" do
    allow(Rails.configuration.x).to receive(:reminder_email_mode).and_return("pilot")
    add_purchase

    expect { scan_on(today) }.not_to change(ReminderDelivery, :count)
    expect(ActionMailer::Base.deliveries).to be_empty
  end

  it "uses the owner's date rather than UTC to find expired purchases" do
    user.update!(time_zone: "Auckland")
    add_purchase
    other = User.create!(email_address: "hawaii@example.com", password: "Password1!", time_zone: "Hawaii",
      email_reminders_opted_in: true, reminder_email_verified_address: "hawaii@example.com")
    add_purchase(owner: other)

    travel_to(Time.utc(2026, 12, 31, 2)) { described_class.perform_now }
    expect(ActionMailer::Base.deliveries.map(&:to)).to eq([ [ other.email_address ] ])
  end

  it "clears old sent state when the deadline moves and remembers old deadlines if restored" do
    purchase = add_purchase
    scan_on(today)
    purchase.reload.update!(item_name: "Winter Jacket")
    expect(purchase.reminded_at).to be_present
    purchase.update!(purchase_date: Date.new(2026, 12, 1))
    expect(purchase.reminded_at).to be_nil
    scan_on(today + 1)
    purchase.update!(purchase_date: Date.new(2026, 11, 30))
    scan_on(today + 1)

    expect(deliveries_to(user.email_address).map(&:subject)).to contain_exactly(
      "Return Jacket to Target by Dec 30, 2026", "Return Winter Jacket to Target by Dec 31, 2026"
    )
    expect(purchase.reminder_deliveries.where(state: "sent").count).to eq(2)
  end

  {
    "opting out" => ->(purchase) { purchase.user.update!(email_reminders_opted_in: false) },
    "changing the lead time" => ->(purchase) { purchase.user.update!(reminder_days_before: 1) },
    "marking it shipped" => ->(purchase) { purchase.update!(status: "shipped_back") },
    "moving the deadline" => ->(purchase) { purchase.update!(purchase_date: Date.new(2026, 12, 1)) },
    "deleting it" => ->(purchase) { purchase.destroy! }
  }.each do |change, action|
    it "rechecks eligibility after #{change} during the scan" do
      add_purchase
      allow(ReminderDelivery).to receive(:claim).and_wrap_original do |claim, candidate, now|
        result = claim.call(candidate, now)
        action.call(Purchase.find(candidate.id))
        result
      end
      scan_on(today)
      expect(ActionMailer::Base.deliveries).to be_empty
      expect(ReminderDelivery.where.not(state: "pending")).to be_empty
    end
  end

  it "retries an open timeout only after backoff, and marks a later success" do
    purchase = add_purchase
    attempt = 0
    allow(ReminderMailer).to receive(:return_deadline).and_wrap_original do |mailer, record|
      attempt += 1
      raise Net::OpenTimeout, "private provider message" if attempt == 1

      mailer.call(record)
    end

    travel_to(today.noon) { described_class.perform_now }
    expect(purchase.reload.reminded_at).to be_nil
    expect(purchase.reminder_deliveries.sole).to have_attributes(state: "retryable", attempts: 1)
    travel_to(today.noon + 14.minutes) { described_class.perform_now }
    expect(attempt).to eq(1)
    travel_to(today.noon + 1.hour) { described_class.perform_now }
    expect(deliveries_to(user.email_address).size).to eq(1)
    expect(purchase.reload.reminded_at).to be_present
    expect(purchase.reminder_deliveries.sole).to have_attributes(state: "sent", attempts: 2)
  end

  it "stops retrying known connection failures after three attempts" do
    purchase = add_purchase
    allow(ReminderMailer).to receive(:return_deadline).and_raise(Net::OpenTimeout)

    4.times do |hour|
      travel_to(today.noon + hour.hours) { described_class.perform_now }
    end
    expect(ReminderMailer).to have_received(:return_deadline).exactly(3).times
    expect(purchase.reminder_deliveries.sole).to have_attributes(state: "failed", attempts: 3)
    expect(purchase.reload.reminded_at).to be_nil
  end

  it "isolates ambiguous errors, redacts their text, and holds the affected deadline" do
    first = add_purchase
    second = add_purchase(item_name: "Shoes")
    allow(ReminderMailer).to receive(:return_deadline).and_wrap_original do |mailer, record|
      raise Net::ReadTimeout, "private provider content" if record.id == first.id

      mailer.call(record)
    end
    allow(Rails.logger).to receive(:warn).and_call_original

    scan_on(today)
    scan_on(today + 1)
    expect(Rails.logger).to have_received(:warn).with("Return deadline reminder uncertain (Net::ReadTimeout)").once
    expect(first.reload.reminded_at).to be_nil
    expect(first.reminder_deliveries.sole).to have_attributes(state: "uncertain", attempts: 1)
    expect(second.reload.reminded_at).to be_present
    expect(ActionMailer::Base.deliveries.map(&:subject)).to eq([ "Return Shoes to Target by Dec 30, 2026" ])
  end

  it "does not reclaim an attempt left active by a crashed worker" do
    purchase = add_purchase
    travel_to(today.noon) { ReminderDelivery.claim(purchase, Time.current) }
    scan_on(today + 1)

    expect(purchase.reminder_deliveries.sole).to have_attributes(state: "sending", attempts: 1)
    expect(purchase.reload.reminded_at).to be_nil
    expect(ActionMailer::Base.deliveries).to be_empty
  end

  it "records an accepted reminder without marking a deadline edited during SMTP" do
    purchase = add_purchase
    allow(ReminderMailer).to receive(:return_deadline).and_wrap_original do |mailer, record|
      if record.return_by == Date.new(2026, 12, 30)
        Purchase.find(record.id).update!(purchase_date: Date.new(2026, 12, 1))
      end
      mailer.call(record)
    end

    scan_on(today)
    expect(purchase.reload).to have_attributes(return_by: Date.new(2026, 12, 31), reminded_at: nil)
    expect(purchase.reminder_deliveries.sole).to have_attributes(return_by: Date.new(2026, 12, 30), state: "sent")
    scan_on(today + 1)
    expect(purchase.reload.reminded_at).to be_present
    expect(purchase.reminder_deliveries.count).to eq(2)
  end

  it "is scheduled hourly on a queue the production Puma worker consumes" do
    recurring = Rails.application.config_for(:recurring, env: "production").fetch(:return_reminders)
    expect(recurring.slice(:class, :queue)).to eq(class: described_class.name, queue: described_class.queue_name)
    expect(Fugit.parse(recurring.fetch(:schedule)).next_time(Time.utc(2026, 12, 1, 12, 1)).to_t)
      .to eq(Time.utc(2026, 12, 1, 13))
    expect(Rails.application.config_for(:queue, env: "production").fetch(:workers)).to include(a_hash_including(queues: "*"))
  end
end
