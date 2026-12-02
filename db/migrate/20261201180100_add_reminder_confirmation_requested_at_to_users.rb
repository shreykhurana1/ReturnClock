class AddReminderConfirmationRequestedAtToUsers < ActiveRecord::Migration[8.1]
  def change
    add_column :users, :reminder_confirmation_requested_at, :datetime
  end
end
