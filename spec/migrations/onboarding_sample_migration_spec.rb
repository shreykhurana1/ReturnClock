require "rails_helper"
require Rails.root.join("db/migrate/20261205190000_add_onboarding_sample_to_purchases.rb")

RSpec.describe AddOnboardingSampleToPurchases do
  it "marks recognizable signup records without reclassifying identical genuine purchases" do
    signed_up_at = Time.utc(2026, 12, 5, 12)
    user = User.create!(email_address: "legacy-onboarding@example.test", password: "Password1!", created_at: signed_up_at)
    policy = user.store_policies.create!(store_name: "Sample Store", window_days: 30, created_at: signed_up_at + 1.second)
    example = user.purchases.create!(store_policy: policy, item_name: "Sample purchase", price: 49.99,
      purchase_date: Date.current - 25, status: "returning", created_at: signed_up_at + 2.seconds)
    user.sessions.create!(created_at: signed_up_at + 3.seconds)
    genuine = user.purchases.create!(store_policy: policy, item_name: "Sample purchase", price: 49.99,
      purchase_date: example.purchase_date, created_at: signed_up_at + 4.seconds)
    later = user.purchases.create!(store_policy: policy, item_name: "Sample refunded purchase", price: 29.99,
      purchase_date: example.purchase_date, status: "refunded", created_at: signed_up_at + 1.day)

    ActiveRecord::Base.transaction(requires_new: true) do
      ActiveRecord::Migration.suppress_messages do
        described_class.new.migrate(:down)
        described_class.new.migrate(:up)
      end
      Purchase.reset_column_information
      expect(example.reload).to have_attributes(onboarding_sample: true, status: "returning")
      expect(genuine.reload).not_to be_onboarding_sample
      expect(later.reload).not_to be_onboarding_sample
      raise ActiveRecord::Rollback
    end
  ensure
    Purchase.reset_column_information
  end
end
