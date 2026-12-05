require "rails_helper"

RSpec.describe "Onboarding sample purchases", type: :request do
  let(:email) { "onboarding-reminders@example.test" }
  let(:password) { "Password1!" }
  let(:owner) { User.find_by!(email_address: email) }
  let(:sample) { owner.purchases.find_by!(status: "active") }

  before do
    post sign_up_path, params: { user: { email_address: email, password: password, password_confirmation: password } }
    expect(response).to redirect_to(dashboard_path)
  end

  it "excludes generated examples from the scheduled job even at a matching lead time after verification" do
    ActionMailer::Base.deliveries.clear
    expect(owner.purchases.count).to eq(3)
    expect(owner.purchases).to all(be_onboarding_sample)
    expect(owner.store_policies.sole).to eq(sample.store_policy)
    expect(sample.days_left).to eq(5)

    # An identical real purchase must keep the normal reminder behavior.
    post purchases_path, params: { purchase: sample.attributes.slice("item_name", "price", "purchase_date", "store_policy_id", "status")
      .merge(onboarding_sample: true) }
    genuine = owner.purchases.genuine.sole
    expect(genuine.return_by).to eq(sample.return_by)
    expect(genuine.store_policy_id).to eq(sample.store_policy_id)

    owner.update!(reminder_days_before: 7)
    ReminderJob.perform_now
    owner.update!(email_reminders_opted_in: true)
    ReminderJob.perform_now
    expect(ActionMailer::Base.deliveries).to be_empty

    owner.update!(reminder_email_verified_address: email, reminder_days_before: 2)
    ReminderJob.perform_now
    expect(ActionMailer::Base.deliveries).to be_empty

    owner.update!(reminder_days_before: 7)
    expect(PurchaseReminder.eligible.to_a).to eq([ genuine ])
    expect(PurchaseReminder.new(sample.reload).deliver).to eq(:skipped)
    2.times { ReminderJob.perform_now }
    expect(ActionMailer::Base.deliveries.sole.to).to eq([ email ])
    expect(genuine.reminder_deliveries.sole).to have_attributes(state: "sent", attempts: 1)
    expect(sample.reload.reminded_at).to be_nil
    expect(sample.reminder_deliveries).to be_empty
  ensure
    ActionMailer::Base.deliveries.clear
  end

  it "keeps an edited example excluded and restricts the example and its policy to its owner" do
    get edit_purchase_path(sample)
    expect(response.parsed_body.text).to include("Edits to this onboarding example")
    patch purchase_path(sample), params: { purchase: { item_name: "Renamed example", onboarding_sample: false } }
    expect(sample.reload).to have_attributes(item_name: "Renamed example", onboarding_sample: true)
    owner.update!(email_reminders_opted_in: true, reminder_email_verified_address: email, reminder_days_before: 7)
    expect(PurchaseReminder.eligible_now?(sample.reload)).to be(false)

    delete session_path
    other_email = "other-onboarding@example.test"
    post sign_up_path, params: { user: { email_address: other_email, password: password, password_confirmation: password } }
    other = User.find_by!(email_address: other_email)
    get dashboard_path
    expect(response.parsed_body.css(".purchase-card").map { |card| card["id"] }).to eq([ "purchase_#{other.purchases.find_by!(status: 'active').id}" ])
    get edit_purchase_path(sample)
    expect(response).to have_http_status(:not_found)
    patch purchase_path(sample), params: { purchase: { status: "refunded" }, quick: 1 }, headers: { "Accept" => "text/vnd.turbo-stream.html" }
    expect(response).to have_http_status(:not_found)
    get edit_store_policy_path(sample.store_policy)
    expect(response).to have_http_status(:not_found)
    expect(sample.reload.status).to eq("active")
  end
end
