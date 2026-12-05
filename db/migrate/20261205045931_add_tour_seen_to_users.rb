class AddTourSeenToUsers < ActiveRecord::Migration[8.1]
  def change
    add_column :users, :tour_seen, :boolean, default: true, null: false
  end
end
