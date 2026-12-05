require "application_system_test_case"

class StorePolicyDeletionTest < ApplicationSystemTestCase
  setup do
    @user = User.create!(email_address: "policy-delete@example.com", password: "Password1!")
    @policy = @user.store_policies.create!(store_name: "Campus Store", window_days: 30)
    @other_policy = @user.store_policies.create!(store_name: "Campus Store", window_days: 60)
    @used_policy = @user.store_policies.create!(store_name: "Book Shop", window_days: 14)
    @purchase = @user.purchases.create!(store_policy: @used_policy, item_name: "Textbook", price: 20, purchase_date: Date.current)
  end

  test "a shopper can cancel and explicitly confirm deletion without JavaScript" do
    page.driver.browser.execute_cdp("Emulation.setScriptExecutionDisabled", value: true)
    page.current_window.resize_to(390, 844)
    sign_in
    visit store_policies_path
    request_deletion
    assert_confirmation
    assert_equal 3, @user.store_policies.count
    click_link "Cancel", exact: true
    assert_current_path store_policies_path
    assert_equal 3, @user.store_policies.count
    request_deletion
    assert_confirmation
    click_button "Delete Store Policy", exact: true
    assert_deleted
  ensure
    page.driver.browser.execute_cdp("Emulation.setScriptExecutionDisabled", value: false)
  end

  test "the same confirmation works with JavaScript and restores the search after cancellation" do
    page.current_window.resize_to(320, 844)
    sign_in
    visit store_policies_path
    fill_in "Search store policies", with: "Campus Store"
    click_button "Search", exact: true
    assert_no_selector ".rc-policy-card h2", exact_text: "Book Shop"
    request_deletion
    assert_modal_confirmation
    assert page.evaluate_script("document.documentElement.scrollWidth <= window.innerWidth")
    within("dialog[open]") { click_button "Cancel", exact: true }
    assert_current_path store_policies_path
    assert_field "Search store policies", with: "Campus Store"
    assert_no_selector ".rc-policy-card h2", exact_text: "Book Shop"
    assert_equal 3, @user.store_policies.count
    request_deletion
    assert_modal_confirmation
    within("dialog[open]") { click_button "Delete Store Policy", exact: true }
    assert_deleted
  end

  test "a policy that becomes used after confirmation still cannot be deleted" do
    sign_in
    visit store_policies_path
    request_deletion
    assert_modal_confirmation
    purchase = @user.purchases.create!(store_policy: @policy, item_name: "New purchase", price: 15, purchase_date: Date.current)
    within("dialog[open]") { click_button "Delete Store Policy", exact: true }
    assert_current_path store_policies_path
    assert_selector "main [role='alert']", text: "dependent purchases"
    assert_equal 3, @user.store_policies.count
    assert_equal @policy.id, purchase.reload.store_policy_id
    visit edit_store_policy_path(@policy, confirm_delete: 1)
    assert_selector ".rc-delete-warning", text: "In use by purchases; cannot be deleted."
    assert_no_button "Delete Store Policy"
  end

  private

  def sign_in
    visit new_session_path
    fill_in "Email", with: @user.email_address
    fill_in "Password", with: "Password1!"
    click_button "Sign In"
    assert_current_path dashboard_path
  end

  def request_deletion
    within(find(".rc-policy-card", text: /Campus Store.*30 days/m)) do
      click_link "Delete", exact: true
    end
  end

  def assert_confirmation
    assert_current_path edit_store_policy_path(@policy, confirm_delete: 1)
    assert_selector "h1", exact_text: "Delete Store Policy"
    assert_selector ".rc-delete-warning strong", exact_text: @policy.label
    assert_button "Delete Store Policy", exact: true
    assert StorePolicy.exists?(@policy.id)
  end

  def assert_modal_confirmation
    assert_current_path store_policies_path
    assert_selector "dialog[open]", text: "CONFIRM ACTION"
    assert_selector "dialog[open]", text: "Delete Store Policy"
    assert_selector "dialog[open] .rc-delete-warning", text: @policy.label
    within("dialog[open]") { assert_button "Delete Store Policy", exact: true }
    assert StorePolicy.exists?(@policy.id)
  end

  def assert_deleted
    assert_current_path store_policies_path
    assert_selector "main [role='status']", text: "Store policy deleted."
    assert_not StorePolicy.exists?(@policy.id)
    assert StorePolicy.exists?(@other_policy.id)
    assert StorePolicy.exists?(@used_policy.id)
    assert_equal @used_policy.id, @purchase.reload.store_policy_id
  end
end
