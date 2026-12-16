require "application_system_test_case"

class DashboardTourTest < ApplicationSystemTestCase
  test "a new account gets sample records and opens the tour automatically" do
    page.current_window.resize_to(390, 844)
    visit sign_up_path
    fill_in "Email", with: "tour-empty@example.com"
    fill_in "Password", with: "Password1!", exact: true
    fill_in "Confirm Password", with: "Password1!"
    click_button "Create Account"
    assert_selector "main h1", text: "Dashboard"
    assert_selector ".purchase-card h2", text: "Sample purchase"
    assert_selector ".rc-tour-panel[data-tour-step=add]", text: "Step 1 of 7"
    assert_selector ".rc-page-heading a.rc-btn.rc-tour-highlight"
    assert page.evaluate_script(<<~JS), "Tour panel should sit just below the highlighted control"
      (() => {
        const target = document.querySelector(".rc-tour-highlight").getBoundingClientRect()
        const panel = document.querySelector(".rc-tour-panel").getBoundingClientRect()
        return panel.top >= target.bottom - 1 && panel.top - target.bottom <= 40
      })()
    JS
    assert page.evaluate_script("getComputedStyle(document.querySelector('.rc-tour-panel')).animationName.includes('rc-tour-enter')")
    page.execute_script("window.scrollTo(0, document.documentElement.scrollHeight)")
    assert_equal 16, page.evaluate_script(<<~JS)
      (() => {
        const target = document.querySelector(".rc-tour-highlight").getBoundingClientRect()
        const panel = document.querySelector(".rc-tour-panel").getBoundingClientRect()
        return Math.round(panel.top - target.bottom)
      })()
    JS
    page.execute_script("window.scrollTo(0, 0)")
    within(".rc-tour-panel") { click_button "Next" }
    assert_selector ".rc-tour-panel[data-tour-step=overview]", text: "Step 2 of 7"
    within(".rc-tour-panel") { click_button "Back" }
    assert_selector ".rc-tour-panel[data-tour-step=add]"
    find(".rc-tour-panel h2").send_keys(:escape)
    assert_no_selector ".rc-tour-panel"
    assert_selector "main h1:focus"
    assert_no_selector "main[inert], main [inert], header[inert]", visible: :all

    user = User.find_by!(email_address: "tour-empty@example.com")
    wait_for_builtin_policies(user)
    assert_equal [ "Sample purchase", "Sample refunded purchase", "Sample kept purchase" ], user.purchases.order(:id).pluck(:item_name)
    assert_operator user.purchases.find_by!(item_name: "Sample purchase").days_left, :<=, 7
    assert_operator user.purchases.find_by!(item_name: "Sample purchase").days_left, :>=, 0
    assert_equal [ "Sample Store", "Amazon", "Walmart", "Target", "Best Buy", "Costco", "Home Depot", "Lowe's", "Nike", "Apple", "IKEA", "Sephora", "Zara", "Wayfair" ], user.store_policies.order(:id).pluck(:store_name)

    visit settings_path
    click_link "Replay dashboard tour"
    assert_selector ".rc-tour-panel[data-tour-step=add]", text: "Step 1 of 7"
    within(".rc-tour-panel") { click_button "Exit tour" }
  end

  test "the tour protects real actions and avoids overlap on narrow and landscape screens" do
    user = User.create!(email_address: "tour-layout@example.com", password: "Password1!")
    policy = user.store_policies.create!(store_name: "Campus Store", window_days: 30)
    purchase = user.purchases.create!(item_name: "Layout notebook", price: 12, purchase_date: Date.current, store_policy: policy)
    visit new_session_path
    fill_in "Email", with: user.email_address
    fill_in "Password", with: "Password1!"
    click_button "Sign In"
    assert_selector "main h1", text: "Dashboard"

    [ [ 320, 844 ], [ 844, 390 ] ].each do |width, height|
      page.current_window.resize_to(width, height)
      visit dashboard_path(tour: 1)
      assert_selector ".rc-tour-panel", text: "Step 1 of 7"
      7.times do |index|
        assert_selector ".rc-tour-panel", text: "Step #{index + 1} of 7"
        assert_current_path(history_path) if index == 5
        assert_current_path(store_policies_path) if index == 6
        assert_selector ".rc-tour-highlight", count: 1
        assert_selector ".rc-tour-panel[role=dialog][aria-modal=true]"
        assert page.evaluate_script("!!document.querySelector('.rc-tour-highlight').closest('[inert]')")
        assert page.evaluate_script(<<~JS), "Tour overlap at #{width}x#{height}, step #{index + 1}"
          (() => {
            const target = document.querySelector(".rc-tour-highlight").getBoundingClientRect()
            const panel = document.querySelector(".rc-tour-panel").getBoundingClientRect()
            return target.top >= -1 && target.bottom <= window.innerHeight + 1 &&
              target.left >= -1 && target.right <= document.documentElement.clientWidth + 1 &&
              (panel.bottom <= target.top + 1 || panel.top >= target.bottom - 1 ||
                panel.right <= target.left + 1 || panel.left >= target.right - 1)
          })()
        JS
        if index == 3
          page.execute_script("document.querySelector('.rc-tour-highlight').click()")
          assert_equal "active", purchase.reload.status
          assert_current_path dashboard_path
          assert_selector ".rc-tour-panel[data-tour-step=status]"
        end
        if index == 6
          within(".rc-tour-panel") { click_button "Back" }
          assert_current_path history_path
          assert_selector ".rc-tour-panel", text: "Step 6 of 7"
          within(".rc-tour-panel") { click_button "Back" }
          assert_current_path dashboard_path
          assert_selector ".rc-tour-panel", text: "Step 5 of 7"
          within(".rc-tour-panel") { click_button "Next" }
          assert_current_path history_path
          assert_selector ".rc-tour-panel", text: "Step 6 of 7"
          within(".rc-tour-panel") { click_button "Next" }
          assert_current_path store_policies_path
          assert_selector ".rc-tour-panel", text: "Step 7 of 7"
        end
        within(".rc-tour-panel") { click_button(index == 6 ? "Finish tour" : "Next") }
      end
      assert_no_selector ".rc-tour-panel"
      assert_current_path dashboard_path
      assert_no_selector "main[inert], main [inert], header[inert]", visible: :all
    end
    assert_equal "active", purchase.reload.status
    assert_equal 1, user.purchases.count
  end

  test "the tour is optional when browser scripts are disabled" do
    user = User.create!(email_address: "tour-noscript@example.com", password: "Password1!")
    page.driver.browser.execute_cdp("Emulation.setScriptExecutionDisabled", value: true)
    visit new_session_path
    fill_in "Email", with: user.email_address
    fill_in "Password", with: "Password1!"
    click_button "Sign In"
    assert_selector "main h1", text: "Dashboard"
    assert_no_button "Show me around Dashboard"
    assert_no_selector ".rc-tour-panel", visible: true
    assert_link "Add your first purchase"
  ensure
    page.driver.browser.execute_cdp("Emulation.setScriptExecutionDisabled", value: false)
  end
end
