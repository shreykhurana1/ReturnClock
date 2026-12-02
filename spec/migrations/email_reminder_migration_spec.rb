require "rails_helper"
require Rails.root.join("db/migrate/20261201180000_add_email_reminder_preferences_and_deliveries.rb")
require Rails.root.join("db/migrate/20261201180100_add_reminder_confirmation_requested_at_to_users.rb")

RSpec.describe AddEmailReminderPreferencesAndDeliveries do
  it "leaves existing records unverified and opted out without changing purchases" do
    connection = ActiveRecord::Base.connection
    user = User.create!(email_address: "legacy@example.com", password: "Password1!")
    policy = user.store_policies.create!(store_name: "Store", window_days: 30)
    purchase = user.purchases.create!(store_policy: policy, item_name: "Book", price: 12, purchase_date: Date.current)
    previous = purchase.attributes
    migration = described_class.new
    confirmation_migration = AddReminderConfirmationRequestedAtToUsers.new

    connection.transaction(requires_new: true) do
      ActiveRecord::Migration.suppress_messages do
        confirmation_migration.migrate(:down)
        migration.migrate(:down)
        expect(connection.table_exists?(:reminder_deliveries)).to be(false)
        migration.migrate(:up)
        confirmation_migration.migrate(:up)
      end
      User.reset_column_information
      expect(user.reload).to have_attributes(email_reminders_opted_in: false, reminder_email_verified_address: nil,
        reminder_confirmation_requested_at: nil)
      expect(purchase.reload.attributes).to eq(previous)
      expect(ReminderDelivery.count).to eq(0)
      raise ActiveRecord::Rollback
    end
  ensure
    User.reset_column_information
  end
end
