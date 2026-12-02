require "rails_helper"
require "rake"

RSpec.describe "reminders:run" do
  before(:all) do
    Rails.application.load_tasks unless Rake::Task.task_defined?("reminders:run")
  end

  let(:task) { Rake::Task["reminders:run"] }
  let(:user) { User.create!(email_address: "someone@example.com", password: "Password1!",
    email_reminders_opted_in: true, reminder_email_verified_address: "someone@example.com") }
  let(:policy) { user.store_policies.create!(store_name: "Target", window_days: 30) }

  before do
    task.reenable
    ActionMailer::Base.deliveries.clear
  end

  it "emails reminders that are due today" do
    user.purchases.create!(store_policy: policy, item_name: "Jacket", price: 20, purchase_date: Date.current - 28)
    task.invoke
    expect(ActionMailer::Base.deliveries.map(&:to)).to eq([ [ user.email_address ] ])
  end

  it "does nothing when no purchase is due" do
    user.purchases.create!(store_policy: policy, item_name: "Jacket", price: 20, purchase_date: Date.current)
    task.invoke
    expect(ActionMailer::Base.deliveries).to be_empty
  end

  def invoke(name)
    Rake::Task["reminders:#{name}"].tap(&:reenable).invoke
  end

  it "previews only allowlisted eligible accounts in pilot mode without writing or sending" do
    purchase = user.purchases.create!(store_policy: policy, item_name: "Jacket", price: 20, purchase_date: Date.current - 28)
    allow(Rails.configuration.x).to receive(:reminder_email_mode).and_return("pilot")
    allow(Rails.configuration.x).to receive(:reminder_email_pilot_recipients).and_return([ user.email_address ])

    expect { invoke("preview") }.to output(/Account ID #{user.id}, purchase ID #{purchase.id}.*1 eligible message/m).to_stdout
    expect(purchase.reload.reminded_at).to be_nil
    expect(purchase.reminder_deliveries).to be_empty
    expect(ActionMailer::Base.deliveries).to be_empty
  end

  it "sends just the explicitly selected pilot purchase to its verified owner" do
    attrs = { store_policy: policy, item_name: "Jacket", price: 20, purchase_date: Date.current - 28 }
    purchase = user.purchases.create!(attrs)
    other = user.purchases.create!(attrs.merge(item_name: "Shoes"))
    allow(Rails.configuration.x).to receive(:reminder_email_mode).and_return("pilot")
    allow(Rails.configuration.x).to receive(:reminder_email_pilot_recipients).and_return([ user.email_address ])
    allow(ENV).to receive(:[]).and_call_original
    allow(ENV).to receive(:fetch).and_call_original
    allow(ENV).to receive(:[]).with("CONFIRM_REMINDER_PILOT").and_return("send-one")
    allow(ENV).to receive(:[]).with("REMINDER_PILOT_PURCHASE_ID").and_return(purchase.id.to_s)
    allow(ENV).to receive(:fetch).with("REMINDER_PILOT_RECIPIENT", "").and_return(user.email_address)

    expect { invoke("pilot") }.to output(/SMTP accepted one return deadline reminder/).to_stdout
    expect(ActionMailer::Base.deliveries.sole.to).to eq([ user.email_address ])
    expect(ActionMailer::Base.deliveries.sole.subject).to start_with("Return Jacket to Target by ")
    expect(purchase.reload.reminded_at).to be_present
    expect(other.reload.reminded_at).to be_nil
  end

  it "refuses a pilot without explicit confirmation" do
    allow(ENV).to receive(:[]).and_call_original
    allow(ENV).to receive(:[]).with("CONFIRM_REMINDER_PILOT").and_return(nil)
    expect do
      expect { invoke("pilot") }.to raise_error(SystemExit)
    end.to output(/CONFIRM_REMINDER_PILOT/).to_stderr
    expect(ActionMailer::Base.deliveries).to be_empty
  end

  it "refuses a pilot recipient outside the allowlist" do
    allow(Rails.configuration.x).to receive(:reminder_email_mode).and_return("pilot")
    allow(Rails.configuration.x).to receive(:reminder_email_pilot_recipients).and_return([ user.email_address ])
    allow(ENV).to receive(:[]).and_call_original
    allow(ENV).to receive(:fetch).and_call_original
    allow(ENV).to receive(:[]).with("CONFIRM_REMINDER_PILOT").and_return("send-one")
    allow(ENV).to receive(:fetch).with("REMINDER_PILOT_RECIPIENT", "").and_return("not-allowed@example.com")

    expect do
      expect { invoke("pilot") }.to raise_error(SystemExit)
    end.to output(/Select one address on the pilot allowlist/).to_stderr
    expect(ActionMailer::Base.deliveries).to be_empty
  end
end
