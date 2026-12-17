require "application_system_test_case"
require "securerandom"

class EmailImportWorkflowTest < ApplicationSystemTestCase
  setup do
    @user = User.create!(email_address: "email-import-#{SecureRandom.hex(4)}@example.com", password: "Password1!")
    @policy = @user.store_policies.create!(store_name: "Campus Store", window_days: 30)
    visit new_session_path
    fill_in "Email", with: @user.email_address
    fill_in "Password", with: "Password1!"
    click_button "Sign In"
    assert_selector "main h1", text: "Dashboard"
  end

  test "multi-item import keeps selected cards through Create Store Policy and saves each item" do
    order_date = Date.current - 2
    policy = nil

    click_link "Add Purchase", exact: true
    within("dialog[open]") do
      fill_in "Order email text", with: <<~EMAIL
        From: Target <orders@target.com>
        Order date: #{order_date.strftime("%B %d, %Y")}
        Order #: 1234567890

        Items:
        Apple AirPods Pro — $189.99
        Apple Watch SE — $249.99

        Order total: $439.98
      EMAIL
      click_button "Extract details"

      assert_selector ".rc-email-import-item[aria-pressed='true']", count: 2
      assert_equal "Apple AirPods Pro; Apple Watch SE", find("input[name='purchase[item_name]']", visible: :all).value
      assert_equal "439.98", find("input[name='purchase[price]']", visible: :all).value
      assert_equal order_date.iso8601, find("input[name='purchase[purchase_date]']", visible: :all).value
      assert_equal "", find("select[name='purchase[store_policy_id]']", visible: :all).value

      click_button "Create Store Policy", exact: true
      assert_selector "input[name='store_policy[store_name]']", wait: 5
      fill_in "Store Name", with: "Target"
      fill_in "Return Window (days)", with: "60"
      click_button "Create Store Policy", exact: true

      assert_selector "input[name='purchase[item_name]']", wait: 5
      policy = @user.store_policies.find_by!(store_name: "Target")
      policy_select = find("select[name='purchase[store_policy_id]']")
      assert_equal policy.id.to_s, policy_select.value
      assert_equal "Target — 60 days", find("select[name='purchase[store_policy_id]'] option[value='#{policy.id}']").text
      assert_field "Item Name", with: "Apple AirPods Pro; Apple Watch SE"
      assert_field "Price", with: "439.98"
      assert_field "Purchase Date", with: order_date.iso8601
      assert_selector ".rc-email-import-item[aria-pressed='true']", count: 2
      assert_selector "[data-rc-email-import-target='status']", text: /Restored 2 selected items/
      assert_equal 0, @user.purchases.count

      click_button "Add Purchase"
    end

    assert_selector ".purchase-card h2", text: "Apple AirPods Pro", wait: 8
    assert_selector ".purchase-card h2", text: "Apple Watch SE", wait: 8
    assert_current_path dashboard_path

    purchases = @user.purchases.order(:id).pluck(:item_name, :price, :purchase_date, :return_by, :store_policy_id)
    assert_equal [ "Apple AirPods Pro", "Apple Watch SE" ], purchases.map(&:first)
    assert_equal [ BigDecimal("189.99"), BigDecimal("249.99") ], purchases.map { |row| row[1] }
    assert_equal [ order_date, order_date ], purchases.map { |row| row[2] }
    assert_equal [ order_date + 60, order_date + 60 ], purchases.map { |row| row[3] }
    assert_equal [ policy.id, policy.id ], purchases.map(&:last)
  end

  test "choosing a matched candidate policy updates the form summary and saved deadline" do
    @user.store_policies.create!(store_name: "Acme Coffee Roasters", window_days: 30)
    long_policy = @user.store_policies.create!(store_name: "Acme Coffee Roasters", window_days: 60)
    order_date = Date.current - 2
    expected_deadline = (order_date + 60).strftime("%B %-d, %Y")

    click_link "Add Purchase", exact: true
    within("dialog[open]") do
      fill_in "Order email text", with: <<~EMAIL
        From: Acme Coffee Roasters <orders@acme-coffee.example>
        Order date: #{order_date.strftime("%B %d, %Y")}
        Order #1042
        Ethiopia Coffee 12oz — $18.50
        Order total: $18.50
      EMAIL
      click_button "Extract details"

      assert_selector ".rc-email-import-policy-choice", count: 2
      assert_equal "", find("select[name='purchase[store_policy_id]']").value
      click_button long_policy.label, exact: true

      assert_equal long_policy.id.to_s, find("select[name='purchase[store_policy_id]']").value
      assert_selector ".rc-save-summary dd", text: long_policy.label
      assert_selector ".rc-save-summary dd", text: expected_deadline
      click_button "Add Purchase"
    end

    assert_selector ".purchase-card h2", text: "Ethiopia Coffee 12oz", wait: 5
    purchase = @user.purchases.sole
    assert_equal long_policy.id, purchase.store_policy_id
    assert_equal order_date + 60, purchase.return_by
  end

  test "selecting a built-in template policy waits until submission before creating it" do
    order_date = Date.current - 2

    click_link "Add Purchase", exact: true
    within("dialog[open]") do
      fill_in "Order email text", with: <<~EMAIL
        From: Amazon.com <auto-confirm@amazon.com>
        Order date: #{order_date.strftime("%B %d, %Y")}
        Order #113-1234567-1234567
        Wireless Mouse $25.99
        Order total: $25.99
      EMAIL
      click_button "Extract details"

      assert_selector ".rc-email-import-item[aria-pressed='true']", count: 1
      option = find("select[name='purchase[store_policy_id]'] option", text: "Amazon — 30 days")
      assert_equal "template:amazon-standard", option.value
      select "Amazon — 30 days", from: "Store Policy"
      sleep 0.4
      assert_equal 0, @user.store_policies.where(store_name: "Amazon", window_days: 30).count
      assert_equal "template:amazon-standard", find("select[name='purchase[store_policy_id]']").value
      assert_selector ".rc-save-summary dd", text: "Amazon — 30 days"
      click_button "Add Purchase"
    end

    assert_selector ".purchase-card h2", text: "Wireless Mouse", wait: 8
    amazon = @user.store_policies.find_by!(store_name: "Amazon", window_days: 30)
    purchase = @user.purchases.sole
    assert_equal amazon.id, purchase.store_policy_id
    assert_equal order_date + 30, purchase.return_by
  end

  test "opening the order email form does not load external model dependencies by default" do
    page.execute_script(<<~JS)
      window.__rcWorkerCount = 0
      window.__rcExternalFetches = []
      const NativeWorker = window.Worker
      window.Worker = function(...args) {
        window.__rcWorkerCount += 1
        return new NativeWorker(...args)
      }
      const nativeFetch = window.fetch.bind(window)
      window.fetch = (...args) => {
        const url = typeof args[0] === "string" ? args[0] : (args[0] && args[0].url) || ""
        if (/(?:huggingface\\.co|jsdelivr\\.net|onnxruntime)/i.test(url)) window.__rcExternalFetches.push(url)
        return nativeFetch(...args)
      }
    JS

    click_link "Add Purchase", exact: true
    within("dialog[open]") { assert_selector "#rc-email-import-text" }
    sleep 2.2

    assert_equal 0, page.evaluate_script("window.__rcWorkerCount")
    assert_equal [], page.evaluate_script("window.__rcExternalFetches")
    assert_equal false, page.evaluate_script(
      "document.querySelector('.rc-email-import').hasAttribute('data-rc-email-import-external-model-value')"
    )
  end

  test "partial multi-card save failure keeps saved cards and retries only remaining items" do
    order_date = Date.current - 2

    click_link "Add Purchase", exact: true
    within("dialog[open]") do
      fill_in "Order email text", with: <<~EMAIL
        From: Campus Store <orders@campus.example>
        Order date: #{order_date.strftime("%B %d, %Y")}
        Order #A100
        First Item — $10.00
        Second Item — $20.00
        Order total: $30.00
      EMAIL
      click_button "Extract details"

      assert_selector ".rc-email-import-item[aria-pressed='true']", count: 2
      assert_equal @policy.id.to_s, find("select[name='purchase[store_policy_id]']", visible: :all).value
      page.execute_script(<<~JS)
        window.__rcFailSecondPurchase = true
        window.__rcPurchasePostCount = 0
        window.__rcNativeFetch = window.fetch.bind(window)
        window.fetch = function(...args) {
          const [resource, options = {}] = args
          const url = typeof resource === "string" ? resource : (resource && resource.url) || ""
          const path = new URL(url, window.location.href).pathname
          if (path === "/purchases" && String(options.method || "GET").toUpperCase() === "POST") {
            window.__rcPurchasePostCount += 1
            if (window.__rcFailSecondPurchase && window.__rcPurchasePostCount === 2) {
              return Promise.resolve(new Response("<html><body>Unprocessable</body></html>", {
                status: 422,
                headers: { "Content-Type": "text/html" }
              }))
            }
          }
          return window.__rcNativeFetch(...args)
        }
      JS
      click_button "Add Purchase"

      assert_selector "[data-rc-email-import-target='status']",
        text: /Saved 1 of 2 cards\. Not saved: Second Item\. Please retry\./, wait: 8
      assert_equal 1, @user.purchases.count
      assert_equal "First Item", @user.purchases.sole.item_name
      assert_selector "input[type='submit'][value='Add Purchase']:not([disabled])"

      page.execute_script("window.__rcFailSecondPurchase = false")
      click_button "Add Purchase"
    end

    assert_selector ".purchase-card h2", text: "Second Item", wait: 8
    assert_current_path dashboard_path
    assert_equal [ "First Item", "Second Item" ], @user.purchases.order(:id).pluck(:item_name)
    assert_equal [ BigDecimal("10.00"), BigDecimal("20.00") ], @user.purchases.order(:id).pluck(:price)
  end
end
