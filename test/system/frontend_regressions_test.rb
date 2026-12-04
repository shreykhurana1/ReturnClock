require "application_system_test_case"

class FrontendRegressionsTest < ApplicationSystemTestCase
  setup do
    page.current_window.resize_to(1400, 1000)
    @user = User.create!(email_address: "browser@example.com", password: "Password1!")
    visit new_session_path
    fill_in "Email", with: @user.email_address
    fill_in "Password", with: "Password1!"
    click_button "Sign In"
    assert_selector "main h1", text: "Dashboard"
  end

  test "purchase modal preserves validation errors and save and deletion notices" do
    policy = @user.store_policies.create!(store_name: "Campus Store", window_days: 30)
    click_link "Add Purchase", exact: true
    within("dialog[open]") do
      fill_in "Item Name", with: "Textbook"
      fill_in "Price", with: "49.99"
      fill_in "Purchase Date", with: Date.current
      select policy.store_name, from: "Store Policy"
      click_button "Add Purchase"
    end
    assert_notice "Purchase added."
    assert_selector ".purchase-card h2", text: "Textbook"

    within(".purchase-card", text: "Textbook") { click_link "Edit", exact: true }
    within("dialog[open]") do
      # Whitespace passes HTML required validation but exercises the server's presence validation.
      fill_in "Item Name", with: "   "
      click_button "Save Purchase"
      assert_selector "[role='alert']", text: "Item name can't be blank"
      assert_error_focus_and_tab_to "Item Name", "Item name can't be blank"
      assert_field "Price", with: "49.99"
      fill_in "Item Name", with: "Updated Textbook"
      select "Keeping", from: "Status"
      click_button "Save Purchase"
    end
    assert_notice "Purchase updated."
    assert_current_path history_path
    within(".purchase-card", text: "Updated Textbook") { click_link "Delete", exact: true }
    within("dialog[open]") { click_link "Cancel", exact: true }
    assert_no_selector "dialog[open]"
    assert_selector ".purchase-card h2", text: "Updated Textbook"
    within(".purchase-card", text: "Updated Textbook") { click_link "Delete", exact: true }
    within("dialog[open]") { click_button "Delete Purchase" }
    assert_notice "Purchase deleted."
    assert_current_path history_path
    assert_no_selector ".purchase-card h2", text: "Updated Textbook"
  end

  test "purchase form shows what it would save and what it would reject without saving" do
    policy = @user.store_policies.create!(store_name: "Campus Store", window_days: 30)
    click_link "Add Purchase", exact: true
    within("dialog[open]") do
      assert_selector ".rc-save-summary dd", text: "$0.00"
      assert_no_selector ".rc-live-error", text: /\S/
      assert_price_prefix_aligned
      find_field("Item Name").send_keys(:tab)
      assert_selector "input[name='purchase[price]']:focus"
      assert_no_selector ".rc-live-error", text: "Item name can't be blank"

      fill_in "Item Name", with: "   "
      fill_in "Price", with: "-5"
      assert_selector ".rc-live-error", text: "Item name can't be blank"
      assert_selector ".rc-live-error", text: "Price must be greater than or equal to 0"
      assert_selector ".rc-save-summary dd", text: "Fix the price to save"

      fill_in "Price", with: ""
      assert_no_selector ".rc-live-error", text: "Price"
      assert_selector ".rc-save-summary dd", text: "$0.00"

      fill_in "Purchase Date", with: Date.current - 5
      select policy.label, from: "Store Policy"
      assert_selector ".rc-save-summary dd", text: policy.label
      assert_selector ".rc-save-summary dd", text: (Date.current + 25).strftime("%B %-d, %Y")
      assert_selector ".rc-save-summary dd", text: "25", exact_text: true
    end

    page.current_window.resize_to(390, 844)
    visit new_purchase_path
    assert_no_selector "dialog[open]"
    assert_price_prefix_aligned
    find_field("Item Name").send_keys(:tab)
    assert_selector "input[name='purchase[price]']:focus"
    assert_no_selector ".rc-live-error", text: "Item name can't be blank"
    assert_equal 0, @user.purchases.count
  end

  test "first policy stays in the purchase modal and management saves refresh the policy list" do
    click_link "Add Purchase", exact: true
    within("dialog[open]") do
      fill_in "Item Name", with: "Notebook"
      fill_in "Price", with: "10.00"
      fill_in "Purchase Date", with: Date.current - 3
      select "Returning", from: "Status"
      click_button "Create Store Policy", exact: true
      fill_in "Store Name", with: "   "
      fill_in "Return Window (days)", with: "30"
      click_button "Create Store Policy"
      assert_selector "[role='alert']", text: "Store name can't be blank"
      assert_error_focus_and_tab_to "Store Name", "Store name can't be blank"
      assert_field "Return Window (days)", with: "30"
      fill_in "Store Name", with: "Campus Store"
      click_button "Create Store Policy"
      assert_selector "[role='status']", text: "Store return policy created."
      assert_select "Store Policy", selected: "Campus Store — 30 days"
      assert_purchase_fields "Notebook", "10.00", Date.current - 3, "Returning"
      click_button "Add Purchase"
    end
    assert_notice "Purchase added."
    click_link "Store Policies", exact: true
    click_link "Create Store Policy", exact: true
    within("dialog[open]") do
      fill_in "Store Name", with: "Book Shop"
      fill_in "Return Window (days)", with: "14"
      click_button "Create Store Policy"
    end
    assert_notice "Store return policy created."
    assert_current_path store_policies_path
    within(".rc-policy-card", text: "Book Shop") { click_link "Edit", exact: true }
    within("dialog[open]") do
      fill_in "Store Name", with: "   "
      click_button "Save Store Policy"
      assert_selector "[role='alert']", text: "Store name can't be blank"
      assert_field "Return Window (days)", with: "14"
      fill_in "Store Name", with: "Updated Book Shop"
      click_button "Save Store Policy"
    end
    assert_notice "Store policy updated. Existing purchase deadlines are unchanged."
    assert_current_path store_policies_path
    assert_selector ".rc-policy-card h2", text: "Updated Book Shop"
  end

  test "standalone mobile purchase keeps edited sample values through policy errors and returning without saving" do
    page.current_window.resize_to(390, 844)
    visit new_purchase_path(sample: "Wireless Headphones")
    assert_no_selector "dialog"
    fill_in "Item Name", with: "My edited headphones"
    fill_in "Price", with: "29.95"
    fill_in "Purchase Date", with: Date.current - 2
    select "Keeping", from: "Status"
    click_button "Create Store Policy", exact: true
    fill_in "Store Name", with: "   "
    fill_in "Return Window (days)", with: "14"
    click_button "Create Store Policy"
    assert_selector "[role='alert']", text: "Store name can't be blank"
    assert_error_focus_and_tab_to "Store Name", "Store name can't be blank"
    click_link "Back to Add Purchase"
    assert_purchase_fields "My edited headphones", "29.95", Date.current - 2, "Keeping"
    assert_equal 0, @user.store_policies.count

    click_button "Create Store Policy", exact: true
    fill_in "Store Name", with: "Mobile Shop"
    fill_in "Return Window (days)", with: "14"
    click_button "Create Store Policy"
    assert_select "Store Policy", selected: "Mobile Shop — 14 days"
    assert_purchase_fields "My edited headphones", "29.95", Date.current - 2, "Keeping"
    fill_in "Item Name", with: "   "
    click_button "Add Purchase"
    assert_selector "[role='alert']", text: "Item name can't be blank"
    assert_error_focus_and_tab_to "Item Name", "Item name can't be blank"
    assert_purchase_fields "   ", "29.95", Date.current - 2, "Keeping"
    fill_in "Item Name", with: "My edited headphones"
    # Enter must still submit the purchase, not open policy creation again.
    find_field("Item Name").send_keys(:enter)
    assert_notice "Purchase added."
    assert_current_path history_path
    assert_selector ".purchase-card h2", text: "My edited headphones"
    assert_equal Date.current + 12, @user.purchases.sole.return_by
  end

  [ 1400, 390 ].each do |width|
    test "edit policy handoff restores unsaved values and accessible errors at #{width}px" do
      page.current_window.resize_to(width, 844)
      policy = @user.store_policies.create!(store_name: "Campus Store", window_days: 30)
      purchase = @user.purchases.create!(store_policy: policy, item_name: "Textbook", price: "40.00",
        purchase_date: Date.current - 5, status: "active")
      original = purchase.attributes
      if width == 1400
        visit dashboard_path
        within(".purchase-card", text: "Textbook") { click_link "Edit", exact: true }
        assert_selector "dialog[open]"
      else
        visit edit_purchase_path(purchase)
        assert_no_selector "dialog"
      end
      assert_price_prefix_aligned

      fill_in "Item Name", with: "Edited textbook"
      fill_in "Price", with: "49.99"
      fill_in "Purchase Date", with: Date.current - 2
      select "Returning", from: "Status"
      click_button "Create Store Policy", exact: true
      fill_in "Store Name", with: "Not saved"
      click_link "Cancel", exact: true
      assert_purchase_fields "Edited textbook", "49.99", Date.current - 2, "Returning"
      assert_select "Store Policy", selected: policy.label
      assert_equal original, purchase.reload.attributes
      assert_equal 1, @user.store_policies.count

      click_button "Create Store Policy", exact: true
      fill_in "Store Name", with: "   "
      fill_in "Return Window (days)", with: "45"
      click_button "Create Store Policy"
      assert_error_focus_and_tab_to "Store Name", "Store name can't be blank"
      fill_in "Store Name", with: "New Store"
      click_button "Create Store Policy"
      assert_purchase_fields "Edited textbook", "49.99", Date.current - 2, "Returning"
      assert_select "Store Policy", selected: "New Store — 45 days"
      assert_equal original, purchase.reload.attributes

      fill_in "Item Name", with: "   "
      click_button "Save Purchase"
      assert_error_focus_and_tab_to "Item Name", "Item name can't be blank"
      assert_purchase_fields "   ", "49.99", Date.current - 2, "Returning"
      assert_equal original, purchase.reload.attributes
      fill_in "Item Name", with: "Edited textbook"
      find_field("Item Name").send_keys(:enter)
      assert_notice "Purchase updated."
      assert_current_path dashboard_path
      assert_selector ".purchase-card h2", text: "Edited textbook"
      assert_equal Date.current + 43, purchase.reload.return_by
      assert_equal "returning", purchase.status
    end
  end

  test "mobile navigation fits its links and settings selection follows browser history" do
    [ 320, 390, 720 ].each do |width|
      page.current_window.resize_to(width, 844)
      nav = find(".rc-topnav")
      assert_operator nav.native.rect.height, :>=, 44
      assert page.evaluate_script("document.querySelector('.rc-topnav').scrollHeight <= document.querySelector('.rc-topnav').clientHeight")
      assert page.evaluate_script("document.documentElement.scrollWidth <= window.innerWidth")
    end
    within("header") do
      find("summary[aria-label='Profile menu']").click
      click_link "Account Settings"
    end
    # Turbo can replace the Settings navigation after Stimulus highlights the clicked link.
    settings_nav = "html:not([aria-busy='true']) .rc-settings-nav"
    find("#{settings_nav} a[href='#security']", exact_text: "Account security").click
    assert_selector "#{settings_nav} a[href='#security'][aria-current='location'].active"
    find("#{settings_nav} a[href='#account']", exact_text: "Account details").click
    assert_selector "#{settings_nav} a[href='#account'][aria-current='location'].active"
    page.go_back
    assert_selector "#{settings_nav} a[href='#security'][aria-current='location'].active"
    page.go_forward
    assert_selector "#{settings_nav} a[href='#account'][aria-current='location'].active"
  end

  test "card quick actions walk a purchase through the return and move it to history" do
    policy = @user.store_policies.create!(store_name: "Campus Store", window_days: 30)
    @user.purchases.create!(store_policy: policy, item_name: "Boots", price: 80, purchase_date: Date.current - 5)
    visit dashboard_path

    within(".purchase-card", text: "Boots") { click_button "Return it" }
    assert_notice "Purchase updated."
    within(".purchase-card", text: "Boots") do
      assert_selector ".rc-chip", text: "Returning"
      assert_no_button "Keep it"
      click_button "Sent it back"
    end
    assert_notice "Purchase updated."
    within(".purchase-card", text: "Boots") do
      assert_selector ".rc-outcome", text: "Shipped back on"
      click_button "Refund received"
    end
    assert_notice "Purchase updated."
    assert_current_path history_path
    within(".purchase-card", text: "Boots") do
      assert_selector ".rc-chip", text: "Refunded"
      assert_selector ".rc-outcome", text: "Refunded on"
      assert_no_button "Refund received"
    end
  end

  test "changing the alert lead time in Settings recolours the dashboard card" do
    policy = @user.store_policies.create!(store_name: "Campus Store", window_days: 30)
    @user.purchases.create!(store_policy: policy, item_name: "Lamp", price: 20, purchase_date: Date.current - 25)
    visit dashboard_path
    assert_selector ".purchase-card .rc-chip-warning", text: "Active"

    visit settings_path
    within(".rc-settings-nav") do
      click_link "Deadline alerts"
      assert_selector "a[href='#alerts'][aria-current='location'].active"
    end
    assert_select "Reminder lead time", selected: "2 days before"
    select "1 week before", from: "Reminder lead time"
    click_button "Save settings"
    assert_selector "#alerts [role='status']", text: "Settings updated."
    assert_selector ".rc-settings-nav a[href='#alerts'][aria-current='location'].active"
    assert_selector "#deadline-alerts-feedback:focus"
    assert_select "Reminder lead time", selected: "1 week before"

    visit dashboard_path
    assert_selector ".purchase-card .rc-chip-danger", text: "Active"
  end

  test "a rejected alert preference keeps its error and focus in Deadline Alerts on mobile" do
    page.current_window.resize_to(390, 844)
    visit settings_path
    click_link "Deadline alerts"
    assert_selector ".rc-settings-nav a[href='#alerts'][aria-current='location']"
    page.execute_script(<<~JS)
      const leadTime = document.querySelector("#user_reminder_days_before")
      leadTime.add(new Option("Invalid test option", "5", false, true))
    JS
    click_button "Save settings"

    assert_selector "#deadline-alerts-feedback:focus [role='alert']", text: "Check the highlighted deadline alert fields."
    assert_selector "#alert-preference-errors", text: "Choose a reminder lead time"
    assert_selector ".rc-settings-nav a[href='#alerts'][aria-current='location']"
    assert_equal 2, @user.reload.reminder_days_before
    assert page.evaluate_script(<<~JS)
      (() => {
        const feedback = document.querySelector("#deadline-alerts-feedback").getBoundingClientRect()
        return feedback.top >= 0 && feedback.bottom <= window.innerHeight
      })()
    JS
  end

  test "card status changes can be dismissed and confirmed with the keyboard on mobile" do
    policy = @user.store_policies.create!(store_name: "Campus Store", window_days: 30)
    purchase = @user.purchases.create!(store_policy: policy, item_name: "Boots", price: 80, purchase_date: Date.current - 5)
    page.current_window.resize_to(390, 844)
    visit dashboard_path

    within(".purchase-card", text: "Boots") do
      find(".rc-card-more summary").send_keys(:enter)
      assert_selector ".rc-saved-status strong", exact_text: "Active"
      assert_select "New status", selected: "Active"
      assert_button "Confirm status", disabled: true
      select "Keeping", from: "New status"
      assert_button "Confirm status", disabled: false
      find_field("New status").send_keys(:escape)
      assert_no_selector ".rc-card-more[open]"
      assert_selector ".rc-card-more summary:focus"
      assert_equal "active", purchase.reload.status

      find(".rc-card-more summary:focus").send_keys(:enter)
      assert_select "New status", selected: "Active"
      assert_button "Confirm status", disabled: true
      select "Keeping", from: "New status"
    end

    find("main h1").click
    within(".purchase-card", text: "Boots") do
      assert_no_selector ".rc-card-more[open]"
      find(".rc-card-more summary").send_keys(:enter)
      assert_select "New status", selected: "Active"
      assert_button "Confirm status", disabled: true
      select "Keeping", from: "New status"
      find_button("Confirm status", disabled: false).send_keys(:enter)
    end

    assert_notice "Purchase updated."
    assert_current_path history_path
    assert_selector ".purchase-card .rc-chip", exact_text: "Keeping"
    assert_equal "keeping", purchase.reload.status
  end

  test "real purchase quick actions fit narrow cards without overlapping or clipped labels" do
    policy = @user.store_policies.create!(store_name: "Campus Store", window_days: 30)
    %w[active returning shipped_back refund_pending].each do |status|
      @user.purchases.create!(store_policy: policy, item_name: "Layout #{status}", price: 80,
        purchase_date: Date.current - 5, status: status)
    end
    visit dashboard_path
    assert_selector ".purchase-card[data-sample='false']", count: 4
    [ 320, 390, 720, 1400 ].each do |width|
      page.current_window.resize_to(width, 1000)
      assert page.evaluate_script(<<~JS), "Upcoming purchases must appear above statistics at #{width}px"
        document.querySelector('[aria-labelledby="upcoming-purchases"]').getBoundingClientRect().bottom <=
          document.querySelector('.rc-stat-grid').getBoundingClientRect().top
      JS
      problems = page.evaluate_script(<<~JS)
        Array.from(document.querySelectorAll('.purchase-card')).flatMap(card => {
          const bounds = card.getBoundingClientRect()
          const controls = Array.from(card.querySelectorAll('.rc-card-actions .rc-btn'))
            .filter(control => control.checkVisibility())
          const issues = []
          controls.forEach((control, index) => {
            const rect = control.getBoundingClientRect()
            const label = control.textContent.trim()
            if (rect.left < bounds.left - 1 || rect.right > bounds.right + 1 || control.scrollWidth > control.clientWidth + 1) {
              issues.push(`${card.dataset.status}: clipped ${label}`)
            }
            controls.slice(index + 1).forEach(other => {
              const next = other.getBoundingClientRect()
              if (Math.min(rect.right, next.right) - Math.max(rect.left, next.left) > 1 &&
                  Math.min(rect.bottom, next.bottom) - Math.max(rect.top, next.top) > 1) {
                issues.push(`${card.dataset.status}: overlapping ${label} and ${other.textContent.trim()}`)
              }
            })
          })
          return issues
        })
      JS
      assert_empty problems, "Action layout at #{width}px: #{problems.join(', ')}"
      assert page.evaluate_script("document.documentElement.scrollWidth <= window.innerWidth")
    end
    within(".purchase-card", text: "Layout active") { click_button "Keep it" }
    assert_notice "Purchase updated."
    assert_current_path history_path
    assert_selector ".purchase-card .rc-chip", text: "Keeping"
  end

  private

  def assert_price_prefix_aligned
    assert_field "Price", type: "number"
    assert_selector ".rc-input-prefix > span[aria-hidden='true']", text: "$"
    delta = page.evaluate_script(<<~JS)
      (() => {
        const wrap = document.querySelector(".rc-input-prefix")
        const center = element => element.getBoundingClientRect().top + element.getBoundingClientRect().height / 2
        return center(wrap.querySelector("span")) - center(wrap.querySelector("input"))
      })()
    JS
    assert_in_delta 0, delta, 0.5
  end

  def assert_error_focus_and_tab_to(label, message)
    assert_selector "[role='alert']:focus"
    field = find_field(label)
    assert_equal "true", field["aria-invalid"]
    error_id = field["aria-describedby"].split.last
    assert_selector "##{error_id}", text: message
    find("[role='alert']:focus").send_keys(:tab)
    assert_selector "##{field[:id]}:focus"
  end

  def assert_purchase_fields(name, price, date, status)
    assert_field "Item Name", with: name
    assert_field "Price", with: price
    assert_field "Purchase Date", with: date.iso8601
    assert_select "Status", selected: status
    assert page.evaluate_script("document.documentElement.scrollWidth <= window.innerWidth")
  end

  def assert_notice(message)
    assert_selector "main [role='status']", text: message
    assert_no_selector "dialog[open]"
    # The notice can be visible before Turbo finishes the visit and restores scrolling.
    assert_no_selector "html[aria-busy='true']", wait: 5
  end
end
