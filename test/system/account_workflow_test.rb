require "application_system_test_case"

class AccountWorkflowTest < ApplicationSystemTestCase
  test "a new shopper creates a policy and purchase using ordinary navigation" do
    page.current_window.resize_to(390, 844)
    visit sign_up_path
    fill_in "Email", with: "direct-setup@example.com"
    fill_in "Password", with: "Password1!", exact: true
    fill_in "Confirm Password", with: "Password1!"
    click_button "Create Account"

    assert_selector ".rc-tour-panel[data-tour-step=add]"
    within(".rc-tour-panel") { click_button "Exit tour" }
    assert_no_selector ".rc-tour-panel"
    assert_page_ready
    assert_text "Account created successfully!"

    user = User.find_by!(email_address: "direct-setup@example.com")
    wait_for_builtin_policies(user)
    user.purchases.destroy_all
    user.store_policies.destroy_all

    within(".rc-topnav") { click_link "Store Policies" }
    assert_current_path store_policies_path
    assert_page_ready
    click_link "Create your first store policy"
    within("dialog[open]") do
      assert_text "December 31 deadline"
      fill_in "Store Name", with: "Campus Store"
      fill_in "Return Window (days)", with: "30"
      click_button "Create Store Policy"
    end
    assert_selector ".rc-policy-card h2", text: "Campus Store"
    within(".rc-topnav") { click_link "Dashboard" }
    assert_current_path dashboard_path
    assert_page_ready
    click_link "Add your first purchase"
    within("dialog[open]") do
      fill_in "Item Name", with: "First notebook"
      fill_in "Price", with: "12.50"
      fill_in "Purchase Date", with: Date.current
      select "Campus Store", from: "Store Policy"
      select "Active", from: "Status"
      click_button "Add Purchase"
    end
    assert_selector ".purchase-card h2", text: "First notebook"
    assert_page_ready
    within(".rc-topnav") { click_link "History" }
    assert_current_path history_path
    assert_page_ready
    assert_no_selector ".rc-filter-row"
    find(".rc-account-menu summary").click
    assert_button "Sign Out"
    click_link "Account Settings"
    assert_current_path settings_path
    assert_page_ready
    assert_unchecked_field "Email me return deadline reminders"
    assert_text "Reminders go to your registered email after verification."
    user = User.find_by!(email_address: "direct-setup@example.com")
    assert_equal 1, user.purchases.count
    assert_equal 1, user.store_policies.count
    assert_not user.email_reminders_opted_in?
  end

  test "a browser with JavaScript disabled can follow the basic setup links" do
    page.driver.browser.execute_cdp("Emulation.setScriptExecutionDisabled", value: true)
    visit sign_up_path
    fill_in "Email", with: "noscript-direct@example.com"
    fill_in "Password", with: "Password1!", exact: true
    fill_in "Confirm Password", with: "Password1!"
    click_button "Create Account"
    assert_current_path dashboard_path
    assert_page_ready
    user = User.find_by!(email_address: "noscript-direct@example.com")
    user.purchases.destroy_all
    user.store_policies.destroy_all
    within(".rc-topnav") { click_link "Store Policies" }
    assert_current_path store_policies_path
    click_link "Create your first store policy"
    assert_current_path new_store_policy_path
    fill_in "Store Name", with: "No Script Shop"
    fill_in "Return Window (days)", with: "30"
    click_button "Create Store Policy"
    assert_current_path store_policies_path
    assert_selector ".rc-policy-card h2", text: "No Script Shop"
    within(".rc-topnav") { click_link "Dashboard" }
    click_link "Add your first purchase"
    assert_current_path new_purchase_path
    fill_in "Item Name", with: "Plain notebook"
    fill_in "Price", with: "10"
    fill_in "Purchase Date", with: Date.current
    select "No Script Shop", from: "Store Policy"
    click_button "Add Purchase", exact: true
    assert_current_path dashboard_path
    assert_selector ".purchase-card h2", text: "Plain notebook"
    assert_no_selector ".rc-list-search"
    within(".rc-topnav") { click_link "Store Policies" }
    assert_selector ".rc-policy-card h2", text: "No Script Shop"
    assert_no_selector ".rc-list-search"
    within(".rc-topnav") { click_link "History" }
    assert_text "No history yet."
    user = User.find_by!(email_address: "noscript-direct@example.com")
    assert_equal 1, user.purchases.count
    assert_equal 1, user.store_policies.count
  ensure
    page.driver.browser.execute_cdp("Emulation.setScriptExecutionDisabled", value: false)
  end

  test "a signed-in shopper changes the password from the security dialog" do
    user = User.create!(email_address: "dialog-password@example.com", password: "Password1!")
    visit new_session_path
    fill_in "Email", with: user.email_address
    fill_in "Password", with: "Password1!"
    click_button "Sign In"
    assert_selector "main h1", text: "Dashboard"
    visit settings_path

    assert_no_selector "dialog[open]"
    click_button "Change password"
    assert_selector "dialog[open] h2", text: "Change password"
    fill_in "Current Password", with: "Password1!"
    fill_in "New Password", with: "Different2!", exact: true
    fill_in "Confirm New Password", with: "Different2!"
    click_button "Save new password"

    assert_current_path new_session_path
    assert_text "Password changed. Please sign in again."
  end

  test "a shopper can correct and submit the same password form without JavaScript" do
    user = User.create!(email_address: "inline-password@example.test", password: "Password1!")
    page.driver.browser.execute_cdp("Emulation.setScriptExecutionDisabled", value: true)
    visit new_session_path
    fill_in "Email", with: user.email_address
    fill_in "Password", with: "Password1!"
    click_button "Sign In"
    assert_current_path dashboard_path
    visit settings_path

    click_button "Change password"
    assert_no_selector "dialog[open]"
    within("#security") do
      fill_in "Current Password", with: "WrongPassword1!"
      fill_in "New Password", with: "Different2!", exact: true
      fill_in "Confirm New Password", with: "Different2!"
      click_button "Save new password"
      assert_text "Current password is incorrect."
    end
    assert user.reload.authenticate("Password1!")

    within("#security") do
      fill_in "Current Password", with: "Password1!"
      fill_in "New Password", with: "Different2!", exact: true
      fill_in "Confirm New Password", with: "Different2!"
      click_button "Save new password"
    end
    assert_current_path new_session_path
    assert_text "Password changed. Please sign in again."
    assert user.reload.authenticate("Different2!")
    assert_empty user.sessions
  ensure
    page.driver.browser.execute_cdp("Emulation.setScriptExecutionDisabled", value: false)
  end

  test "a shopper can cancel account deletion or confirm it using their current password" do
    user = User.create!(email_address: "delete-account@example.com", password: "Password1!")
    visit new_session_path
    fill_in "Email", with: user.email_address
    fill_in "Password", with: "Password1!"
    click_button "Sign In"
    assert_current_path dashboard_path
    visit settings_path

    within("#security") { click_link "Delete account" }
    assert_selector "h1", text: "Delete account"
    assert_text user.email_address
    click_link "Cancel", exact: true
    assert_current_path settings_path
    assert User.exists?(user.id)

    within("#security") { click_link "Delete account" }
    fill_in "Current password", with: "WrongPassword1!"
    click_button "Permanently delete account"
    assert_selector "[role='alert']", text: "Current password is incorrect."
    assert User.exists?(user.id)

    fill_in "Current password", with: "Password1!"
    click_button "Permanently delete account"
    assert_current_path new_session_path
    assert_text "Your account was deleted."
    assert_not User.exists?(user.id)
    visit settings_path
    assert_current_path new_session_path
  end

  test "an existing empty account has direct navigation at desktop and mobile widths" do
    user = User.create!(email_address: "old-empty@example.com", password: "Password1!")
    visit new_session_path
    fill_in "Email", with: user.email_address
    fill_in "Password", with: "Password1!"
    click_button "Sign In"
    assert_selector "main h1", text: "Dashboard"
    [ [ 320, 844 ], [ 390, 844 ], [ 844, 390 ], [ 1400, 1000 ] ].each do |width, height|
      page.current_window.resize_to(width, height)
      assert_page_ready
      assert_link "Add your first purchase"
      assert page.evaluate_script("document.documentElement.scrollWidth <= window.innerWidth")
    end
  end

  test "refreshing an empty dashboard does not create data" do
    user = User.create!(email_address: "empty-refresh@example.com", password: "Password1!")
    visit new_session_path
    fill_in "Email", with: user.email_address
    fill_in "Password", with: "Password1!"
    click_button "Sign In"
    assert_selector "main h1", text: "Dashboard"
    visit dashboard_path
    assert_page_ready
    assert_link "Add your first purchase"
    page.refresh
    assert_page_ready
    assert_empty user.purchases
    assert_empty user.store_policies
  end

  private

  def assert_page_ready
    assert_selector "main h1"
    assert_no_selector "dialog[open]"
    assert_no_selector "main[inert], main [inert], header[inert]", visible: :all
  end
end
