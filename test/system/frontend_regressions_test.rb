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
      assert_selector ".rc-save-summary dd", text: "25 days left", exact_text: true
    end

    accept_confirm("Discard unsaved changes?") { find("dialog[open] .rc-dialog-close").click }
    assert_no_selector "dialog[open]"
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
    accept_confirm("Discard unsaved store policy changes?") { click_link "Back to Add Purchase" }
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
      assert_draft_links_are_not_prefetched
      dismiss_confirm("Discard unsaved store policy changes?") { click_link "Cancel", exact: true }
      assert_field "Store Name", with: "Not saved"
      accept_confirm("Discard unsaved store policy changes?") { click_link "Cancel", exact: true }
      assert_purchase_fields "Edited textbook", "49.99", Date.current - 2, "Returning"
      assert_select "Store Policy", selected: policy.label
      assert_equal original, purchase.reload.attributes
      assert_equal 1, @user.store_policies.count

      click_button "Create Store Policy", exact: true
      fill_in "Store Name", with: "   "
      fill_in "Return Window (days)", with: "45"
      assert_draft_links_are_not_prefetched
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
    purchase = @user.purchases.create!(store_policy: policy, item_name: "Boots", price: 80, purchase_date: Date.current - 29)
    visit dashboard_path
    page.execute_script("window.quickActionDocument = document.querySelector('header')")
    assert_selector "#deadline-purchase-list .purchase-card .rc-chip-danger", exact_text: "Active"
    assert_dashboard_totals "1", "1", "$80.00", "$0.00"

    within(".purchase-card", text: "Boots") { click_button "Return it" }
    assert_selector "#quick-action-status", text: "Return started"
    assert_current_path dashboard_path
    assert_dashboard_totals "1", "0", "$80.00", "$0.00"
    assert_equal "returning", purchase.reload.status
    within(".purchase-card", text: "Boots") do
      assert_selector ".rc-chip", text: "Returning"
      assert_no_button "Keep it"
      click_button "Sent it back"
    end
    assert_selector "#quick-action-status", text: "shipped back"
    assert_no_selector "#deadline-purchases"
    assert_no_selector "#deadline-purchase-list .purchase-card", text: "Boots"
    assert_dashboard_totals "1", "0", "$0.00", "$0.00"
    assert_equal "shipped_back", purchase.reload.status
    within(".rc-refund-group .purchase-card", text: "Boots") do
      assert_selector ".rc-chip", exact_text: "Shipped back"
      assert_selector ".rc-outcome", text: "Shipped back on"
      click_button "Refund received"
    end
    assert_selector "#quick-action-status", text: "Marked as refunded"
    assert_current_path dashboard_path
    assert_no_selector ".purchase-card", text: "Boots"
    assert_selector ".rc-empty", text: "No actionable purchases yet."
    assert_no_selector ".rc-refund-group"
    assert_dashboard_totals "0", "0", "$0.00", "$80.00"
    assert_equal "refunded", purchase.reload.status
    assert page.evaluate_script("window.quickActionDocument === document.querySelector('header')")
    click_link "History", exact: true
    within(".purchase-card", text: "Boots") { assert_selector ".rc-chip", exact_text: "Refunded" }
  end

  test "keeping a purchase updates Dashboard search results and clamps the current page" do
    policy = @user.store_policies.create!(store_name: "Campus Store", window_days: 30)
    7.times do |i|
      @user.purchases.create!(store_policy: policy, item_name: "Notebook #{i}", price: 10, purchase_date: Date.current - 25 + i)
    end
    @user.purchases.create!(store_policy: policy, item_name: "Unrelated pen", price: 5, purchase_date: Date.current)
    visit dashboard_path
    fill_in "Search purchases", with: "Notebook"
    click_button "Search", exact: true
    click_button "Next page"
    assert_text "Page 2 of 2"
    within(".purchase-card", text: "Notebook 6") { click_button "Keep it" }

    assert_selector "#quick-action-status", text: "Marked as kept"
    assert_field "Search purchases", with: "Notebook"
    assert_selector ".purchase-card", count: 6
    assert_no_text "Unrelated pen"
    assert_no_text "Page 2 of 2"
    assert_current_path dashboard_path
    assert_dashboard_totals "7", "3", "$65.00", "$0.00"
  end

  def assert_dashboard_totals(*values)
    values.each_with_index do |value, index|
      assert_selector ".rc-stat:nth-child(#{index + 1}) strong", exact_text: value
    end
  end
  private :assert_dashboard_totals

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
    visit settings_path(anchor: "alerts")
    assert_selector ".rc-settings-nav a[href='#alerts'][aria-current='location']"
    page.execute_script(<<~JS)
      const leadTime = document.querySelector("#user_reminder_days_before")
      leadTime.add(new Option("Invalid test option", "5"))
    JS
    select "Invalid test option", from: "Reminder lead time"
    assert_equal "5", find_field("Reminder lead time").value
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
      assert_selector ".rc-saved-status strong", exact_text: "Active"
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
        document.querySelector('#upcoming-purchases').getBoundingClientRect().bottom <=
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
    assert_selector "#quick-action-status", text: "Marked as kept"
    assert_current_path dashboard_path
    assert_no_selector ".purchase-card", text: "Layout active"
  end

  test "status disclosure stays inside the card and Escape restores focus" do
    policy = @user.store_policies.create!(store_name: "Campus Store", window_days: 30)
    @user.purchases.create!(store_policy: policy, item_name: "Layout check", price: 80, purchase_date: Date.current - 5)
    visit dashboard_path

    [ 320, 721, 1024, 1440 ].each do |width|
      page.current_window.resize_to(width, 1000)
      within(".purchase-card", text: "Layout check") do
        find(".rc-card-more summary").click
        assert_selector ".rc-card-more[open] .rc-card-more-panel"
        assert page.evaluate_script(<<~JS), "Status panel must fit its card at #{width}px"
          (() => {
            const panel = document.querySelector('.rc-card-more[open] .rc-card-more-panel')
            const bounds = panel.closest('.purchase-card').getBoundingClientRect()
            const rect = panel.getBoundingClientRect()
            return rect.left >= bounds.left - 1 && rect.right <= bounds.right + 1
          })()
        JS
        assert_button "Confirm status", disabled: true
        assert_select "New status", selected: "Active"
        find_field("New status").send_keys(:escape)
        assert_no_selector ".rc-card-more[open]"
        assert_selector ".rc-card-more summary:focus"
      end
      expected_columns = width <= 720 ? 1 : (width <= 1050 ? 2 : 3)
      assert_equal expected_columns, page.evaluate_script("getComputedStyle(document.querySelector('.purchase-grid')).gridTemplateColumns.split(' ').length")
      assert page.evaluate_script("document.documentElement.scrollWidth <= window.innerWidth")
    end
  end

  test "long account email and reminder preferences fit narrow settings pages" do
    @user.update!(email_address: "#{'a' * 60}@#{'b' * 55}.example.com")
    visit settings_path

    [ 320, 390, 768 ].each do |width|
      page.current_window.resize_to(width, 1000)
      assert_selector ".rc-profile-line", text: @user.email_address
      assert_selector ".rc-deadline-form .rc-deadline-opt-in"
      assert page.evaluate_script("document.documentElement.scrollWidth <= window.innerWidth"), "Settings must fit at #{width}px"
    end
  end

  test "changed purchase forms confirm before closing while clean forms close directly" do
    @user.store_policies.create!(store_name: "Campus Store", window_days: 30)
    click_link "Add your first purchase"
    within("dialog[open]") do
      assert_text "Optional. Leave blank to save as $0.00."
      fill_in "Item Name", with: "Unfinished purchase"
      dismiss_confirm("Discard unsaved changes?") { find(".rc-dialog-close").click }
      assert_field "Item Name", with: "Unfinished purchase"
      accept_confirm("Discard unsaved changes?") { find_field("Item Name").send_keys(:escape) }
    end
    assert_no_selector "dialog[open]"
    click_link "Add your first purchase"
    within("dialog[open]") do
      assert_field "Item Name", with: ""
      find(".rc-dialog-close").click
    end
    assert_no_selector "dialog[open]"
    assert_equal 0, @user.purchases.count
  end

  test "history count matches visible filtered records and policy deletion reason appears only on hover" do
    policy = @user.store_policies.create!(store_name: "Campus Store", window_days: 30)
    @user.purchases.create!(store_policy: policy, item_name: "Refunded book", price: 25, purchase_date: Date.current - 5, status: "refunded")
    @user.purchases.create!(store_policy: policy, item_name: "Kept book", price: 12, purchase_date: Date.current - 5, status: "keeping")
    visit history_path
    click_button "Refunded", exact: true
    assert_selector ".purchase-card", count: 1
    click_button "Expired", exact: true
    assert_text "No purchases match this status."
    click_button "All", exact: true
    assert_selector ".purchase-card", count: 2
    visit store_policies_path
    assert_no_selector ".rc-policy-delete-reason", visible: true
    find(".rc-policy-delete-hint").hover
    assert_selector ".rc-policy-delete-reason", text: "In use by purchases; cannot be deleted."
    find("h1", exact_text: "Store Policies").hover
    assert_no_selector ".rc-policy-delete-reason", visible: true
  end

  test "history pagination searches before limiting and retains the filter on reload" do
    policy = @user.store_policies.create!(store_name: "Campus Store", window_days: 30)
    8.times do |i|
      @user.purchases.create!(store_policy: policy, item_name: "Refunded book #{i}", price: 25, purchase_date: Date.current - 5, status: "refunded")
    end
    @user.purchases.create!(store_policy: policy, item_name: "Kept book", price: 12, purchase_date: Date.current - 5, status: "keeping")
    visit history_path
    click_button "Refunded", exact: true
    assert_selector ".purchase-card", count: 6
    assert_text "Page 1 of 2"
    click_button "Next page"
    assert_text "Page 2 of 2"
    assert_selector ".purchase-card", count: 2
    click_button "Previous page"
    assert_text "Page 1 of 2"
    assert_selector ".purchase-card", count: 6
    click_button "Next page"
    assert_text "Page 2 of 2"
    assert_selector ".purchase-card", count: 2
    page.refresh
    assert_selector "button[aria-pressed=true]", text: "Refunded"
    assert_text "Page 2 of 2"
    fill_in "Search purchases", with: "Refunded book 0"
    click_button "Search", exact: true
    assert_selector ".purchase-card", count: 1
    assert_selector ".purchase-card h2", text: "Refunded book 0"
    assert_not URI.parse(page.current_url).query.to_s.include?("q=")
    page.refresh
    assert_field "Search purchases", with: "Refunded book 0"
    assert_selector ".purchase-card", count: 1
    within(".purchase-card", text: "Refunded book 0") { click_link "Edit", exact: true }
    within("dialog[open]") do
      fill_in "Price", with: "29.00"
      click_button "Save Purchase"
    end
    assert_notice "Purchase updated."
    assert_selector "button[aria-pressed=true]", text: "Refunded"
    assert_field "Search purchases", with: "Refunded book 0"
    assert_selector ".purchase-card", count: 1
    assert_equal 29, @user.purchases.find_by!(item_name: "Refunded book 0").price
    assert_not URI.parse(page.current_url).query.to_s.include?("q=")
  end

  test "history remains readable when browser scripts are disabled" do
    policy = @user.store_policies.create!(store_name: "Campus Store", window_days: 30)
    @user.purchases.create!(store_policy: policy, item_name: "Kept notebook", price: 10, purchase_date: Date.current, status: "keeping")
    page.driver.browser.execute_cdp("Emulation.setScriptExecutionDisabled", value: true)
    visit history_path
    assert_selector ".purchase-card h2", text: "Kept notebook"
    assert_no_selector ".rc-list-search"
    assert_no_selector ".rc-filter-row"
    assert_no_selector ".rc-pagination"
  ensure
    page.driver.browser.execute_cdp("Emulation.setScriptExecutionDisabled", value: false)
  end

  test "unsaved reminder checkbox edits warn before leaving settings" do
    visit settings_path
    check "Email me return deadline reminders"
    assert_text "Unsaved changes"
    dismiss_confirm("Discard unsaved changes?") { click_link "Dashboard", exact: true }
    assert_checked_field "Email me return deadline reminders"
    accept_confirm("Discard unsaved changes?") { click_link "Dashboard", exact: true }
    assert_current_path dashboard_path
    assert_not @user.reload.email_reminders_opted_in?
  end

  test "saving a dashboard card keeps its page open" do
    policy = @user.store_policies.create!(store_name: "Campus Store", window_days: 30)
    8.times do |i|
      @user.purchases.create!(store_policy: policy, item_name: "Item #{i}", price: 20, purchase_date: Date.current - 20 + i)
    end
    visit dashboard_path
    click_button "Next page"
    assert_text "Page 2 of 2"
    within(".purchase-card", text: "Item 7") { click_link "Edit", exact: true }
    within("dialog[open]") do
      fill_in "Price", with: "22.00"
      click_button "Save Purchase"
    end
    assert_notice "Purchase updated."
    assert_text "Page 2 of 2"
    assert_selector ".purchase-card", text: "Item 7"
    assert_equal 22, @user.purchases.find_by!(item_name: "Item 7").price
  end

  test "dashboard and policy search use only the current rendered cards" do
    policy = @user.store_policies.create!(store_name: "Campus Store", window_days: 30)
    @user.store_policies.create!(store_name: "Other Store", window_days: 15)
    7.times do |i|
      @user.purchases.create!(store_policy: policy, item_name: "Search item #{i}", price: 20, purchase_date: Date.current - 20 + i)
    end
    visit dashboard_path
    fill_in "Search purchases", with: "SEARCH ITEM 6"
    click_button "Search", exact: true
    assert_selector ".purchase-card", count: 1
    assert_selector ".purchase-card h2", text: "Search item 6"
    click_button "Clear search"
    assert_selector ".purchase-card", count: 6
    visit store_policies_path
    fill_in "Search store policies", with: "campus"
    click_button "Search", exact: true
    assert_selector ".rc-policy-card", count: 1
    assert_selector ".rc-policy-card h2", text: "Campus Store"
  end

  test "updated purchases hidden by a filter can be revealed without changing the server redirect" do
    policy = @user.store_policies.create!(store_name: "Campus Store", window_days: 30)
    kept = @user.purchases.create!(store_policy: policy, item_name: "Kept book", price: 12, purchase_date: Date.current - 5, status: "keeping")
    visit history_path
    click_button "Keeping", exact: true
    within(".purchase-card", text: "Kept book") { click_link "Edit", exact: true }
    within("dialog[open]") do
      select "Refunded", from: "Status"
      click_button "Save Purchase"
    end
    assert_notice "Purchase updated."
    assert_selector ".rc-updated-purchase", text: "outside your current filter"
    assert_no_selector ".purchase-card"
    click_button "View purchase", exact: true
    assert_selector ".purchase-card", text: "Kept book"
    assert_selector "button[aria-pressed=true]", text: "All"
    assert_no_selector ".rc-updated-purchase"
    assert_equal "refunded", kept.reload.status
  end

  test "history distinguishes an empty search from an empty filter and can reset both" do
    policy = @user.store_policies.create!(store_name: "Campus Store", window_days: 30)
    @user.purchases.create!(store_policy: policy, item_name: "Kept book", price: 12, purchase_date: Date.current - 5, status: "keeping")
    visit history_path
    fill_in "Search purchases", with: "Missing"
    click_button "Search", exact: true
    assert_text "No purchases match your search."
    click_button "Refunded", exact: true
    assert_text "No purchases match your search and filter."
    click_button "Clear search"
    assert_text "No purchases match this status."
    click_button "Reset filters"
    assert_selector ".purchase-card", text: "Kept book"
  end

  test "creating a purchase during a search clears filters without guessing a card" do
    policy = @user.store_policies.create!(store_name: "Campus Store", window_days: 30)
    @user.purchases.create!(item_name: "Existing book", price: 8, purchase_date: Date.current, store_policy: policy)
    visit dashboard_path
    fill_in "Search purchases", with: "Existing book"
    click_button "Search", exact: true
    click_link "Add Purchase", exact: true
    within("dialog[open]") do
      fill_in "Item Name", with: "New mouse"
      fill_in "Price", with: "15"
      fill_in "Purchase Date", with: Date.current
      select policy.store_name, from: "Store Policy"
      click_button "Add Purchase"
    end
    assert_notice "Purchase added."
    assert_field "Search purchases", with: ""
    assert_selector ".purchase-card h2", text: "Existing book"
    assert_selector ".purchase-card h2", text: "New mouse"
    assert_link "View purchase list", href: "#upcoming-purchases"
    assert_no_selector ".purchase-card h2:focus"
    assert_equal 2, @user.purchases.count
  end

  test "a failed navigation restores protection for unsaved settings" do
    visit settings_path
    check "Email me return deadline reminders"
    assert_text "Unsaved changes"
    page.execute_script(<<~JS)
      document.addEventListener("turbo:before-visit", event => {
        if (new URL(event.detail.url).pathname === "/dashboard") {
          event.preventDefault()
          document.body.dispatchEvent(new CustomEvent("turbo:fetch-request-error", { bubbles: true }))
        }
      }, { once: true })
    JS
    accept_confirm("Discard unsaved changes?") { click_link "Dashboard", exact: true }
    assert_current_path settings_path
    assert_checked_field "Email me return deadline reminders"
    assert_text "Unsaved changes"
    dismiss_confirm("Discard unsaved changes?") { click_link "Dashboard", exact: true }
    assert_current_path settings_path
    assert_not @user.reload.email_reminders_opted_in?
  end

  test "checking an uncertain save in a new tab preserves the original dirty form" do
    visit settings_path
    check "Email me return deadline reminders"
    assert_text "Unsaved changes"
    page.execute_script('document.body.dispatchEvent(new CustomEvent("turbo:fetch-request-error", { bubbles: true }))')
    assert_selector ".rc-request-error:not([hidden])"
    original_window = current_window
    checked_window = window_opened_by do
      within(".rc-request-error") { click_link "Check saved changes in a new tab" }
    end
    within_window(checked_window) do
      assert_current_path settings_path
      assert_unchecked_field "Email me return deadline reminders"
    end
    checked_window.close
    within_window(original_window) do
      assert_checked_field "Email me return deadline reminders"
      assert_text "Unsaved changes"
      dismiss_confirm("Discard unsaved changes?") { click_link "Dashboard", exact: true }
      assert_current_path settings_path
    end
    assert_not @user.reload.email_reminders_opted_in?
  end

  test "global and open-modal network feedback can be dismissed independently" do
    @user.store_policies.create!(store_name: "Campus Store", window_days: 30)
    page.execute_script(<<~JS)
      document.body.dispatchEvent(new CustomEvent("turbo:fetch-request-error", { bubbles: true }))
    JS
    assert_selector ".rc-request-error:not([hidden])", text: "Network request failed"
    within(".rc-request-error") do
      assert_link "Check Dashboard", href: dashboard_path
      assert_link "Check History", href: history_path
    end
    within(".rc-request-error") { find("button[aria-label='Dismiss network error']").click }
    assert_no_selector ".rc-request-error:not([hidden])"
    click_link "Add your first purchase"
    within("dialog[open]") do
      page.execute_script(<<~JS)
        document.querySelector("dialog[open] form").dispatchEvent(new CustomEvent("turbo:fetch-request-error", { bubbles: true }))
      JS
      assert_selector ".rc-modal-network-error:not([hidden])", text: "Network request failed"
      within(".rc-modal-network-error") { find("button[aria-label='Dismiss network error']").click }
      assert_no_selector ".rc-modal-network-error:not([hidden])"
    end
    assert_no_selector ".rc-request-error:not([hidden])"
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

  def assert_draft_links_are_not_prefetched
    page.execute_script(<<~JS)
      window.rcDraftPrefetches = 0
      document.addEventListener("turbo:before-fetch-request", event => {
        const url = event.detail.url
        if (url && new URL(url).searchParams.has("draft") &&
            (event.detail.fetchOptions.method || "GET").toUpperCase() === "GET") window.rcDraftPrefetches++
      }, { once: false })
    JS
    find_link("Cancel", exact: true).hover
    page.driver.browser.execute_async_script("const done = arguments[arguments.length - 1]; setTimeout(done, 300)")
    assert_equal 0, page.evaluate_script("window.rcDraftPrefetches"), "Hovering a return link must not consume its one-use draft"
  end

  def assert_error_focus_and_tab_to(label, message)
    assert_selector "[role='alert']", text: message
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
