class AddEmailReminderPreferencesAndDeliveries < ActiveRecord::Migration[8.1]
  def change
    add_column :users, :email_reminders_opted_in, :boolean, null: false, default: false
    add_column :users, :reminder_email_verified_address, :string

    create_table :reminder_deliveries do |t|
      t.references :purchase, null: false, index: false, foreign_key: { on_delete: :cascade }
      t.date :return_by, null: false
      t.string :state, null: false, default: "pending"
      t.integer :attempts, null: false, default: 0
      t.datetime :retry_at
      t.timestamps

      t.index [ :purchase_id, :return_by ], unique: true
    end
  end
end
