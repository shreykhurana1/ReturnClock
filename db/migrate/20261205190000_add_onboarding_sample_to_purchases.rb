class AddOnboardingSampleToPurchases < ActiveRecord::Migration[8.1]
  def up
    add_column :purchases, :onboarding_sample, :boolean, default: false, null: false

    # PR #49 created the policy and examples during signup, before creating the
    # session. Use the original seed values and signup timestamps to distinguish
    # recognizable legacy examples from purchases entered later.
    execute <<~SQL
      UPDATE purchases
      SET onboarding_sample = TRUE
      FROM users, store_policies
      WHERE purchases.user_id = users.id
        AND purchases.store_policy_id = store_policies.id
        AND store_policies.user_id = users.id
        AND store_policies.store_name = 'Sample Store'
        AND store_policies.created_at >= users.created_at
        AND purchases.created_at BETWEEN store_policies.created_at AND users.created_at + INTERVAL '1 minute'
        AND (purchases.item_name, purchases.price) IN (
          ('Sample purchase', 49.99),
          ('Sample refunded purchase', 29.99),
          ('Sample kept purchase', 39.99)
        )
        AND NOT EXISTS (
          SELECT 1 FROM sessions
          WHERE sessions.user_id = users.id AND sessions.created_at <= purchases.created_at
        )
    SQL
  end

  def down
    remove_column :purchases, :onboarding_sample
  end
end
