Given("the account {string} has a purchase named {string} from {string} with a {int}-day return window") do |email, name, store, days|
  user = User.find_by!(email_address: email)
  policy = user.store_policies.create!(store_name: store, window_days: days)
  user.purchases.create!(item_name: name, price: "49.99", purchase_date: Date.current, store_policy: policy)
end

Given("the account {string} has a policy named {string} with a {int}-day return window") do |email, name, days|
  User.find_by!(email_address: email).store_policies.create!(store_name: name, window_days: days)
end

When("I edit purchase {string}") do |name|
  within(find(".purchase-card", text: name, exact_text: false)) { click_link "Edit", exact: true }
end

When("I save the purchase as {string} costing {string} bought {int} days ago using {string}") do |name, price, days, store|
  fill_in "Item Name", with: name
  fill_in "Price", with: price
  fill_in "Purchase Date", with: (Date.current - days).iso8601
  select store, from: "Store Policy"
  click_button "Save Purchase"
end

When("I set purchase {string} to status {string}") do |name, status|
  within(find(".purchase-card", text: name, exact_text: false)) { click_link "Edit", exact: true }
  select status, from: "Status"
  click_button "Save Purchase"
end

When("I quickly update purchase {string} to status {string}") do |name, status|
  within(find(".purchase-card", text: name, exact_text: false)) do
    find("summary").click
    select status, from: "New status"
    click_button "Confirm status"
  end
end

Then("purchase {string} should show status {string}") do |name, status|
  card = find(".purchase-card h2", exact_text: name).ancestor(".purchase-card")
  expect(card).to have_selector(".rc-card-top .rc-chip", exact_text: status)
end

Then("purchase {string} should be listed under {string}") do |name, heading|
  section = find("main section h2", exact_text: heading).ancestor("section")
  expect(section).to have_selector(".purchase-card h2", exact_text: name)
end

Then("the Dashboard should show {string} for {string}") do |amount, label|
  within("[role='group'][aria-label='Purchase overview']") do
    statistic = find(".rc-stat-title", exact_text: label).ancestor(".rc-stat")
    expect(statistic).to have_selector("strong", exact_text: amount)
  end
end

When("I ask to delete purchase {string}") do |name|
  within(find(".purchase-card", text: name, exact_text: false)) do
    click_link "Delete", exact: true
  end
end

When("I confirm purchase deletion") do
  click_button "Delete Purchase"
end

When("I change policy {string} to a {int}-day return window") do |name, days|
  within(find(".purchase-card", text: name, exact_text: false)) { click_link "Edit" }
  fill_in "Return Window (days)", with: days
  click_button "Save Store Policy"
end

When("I ask to delete the policy for {string}") do |name|
  within(find(".rc-policy-card h2", exact_text: name).ancestor(".rc-policy-card")) do
    click_link "Delete", exact: true
  end
end

Then("the {string} policy should explain why deletion is disabled") do |name|
  within(find(".purchase-card", text: name, exact_text: false)) do
    expect(find(".rc-policy-delete-reason").text).to eq("In use by purchases; cannot be deleted.")
    expect(page).to have_button("Delete", disabled: true)
  end
end

When("I choose store policy {string}") do |store|
  select store, from: "Store Policy"
end

Then("the {string} field should explain {string}") do |label, message|
  field = find_field(label, exact: true)
  expect(field["aria-invalid"]).to eq("true")
  explanations = field["aria-describedby"].split.map { |id| find("##{id}").text }.join(" ")
  expect(explanations).to include(message)
end

Then("purchase {string} should have a deadline {int} days from today") do |name, days|
  card = find(".purchase-card h2", exact_text: name).ancestor(".purchase-card")
  label = %w[shipped_back refund_pending].include?(card["data-status"]) ? "Original return deadline" : "Return deadline"
  deadline = card.find("dt", exact_text: label).find(:xpath, "following-sibling::*[1][self::dd]")
  expect(deadline).to have_selector("time[datetime='#{(Date.current + days).iso8601}']")
end

Then("I should not see a purchase named {string}") do |name|
  expect(page).not_to have_selector(".purchase-card h2", exact_text: name)
end

Then("the {string} card should show {string}") do |name, text|
  card = find(".purchase-card h2", exact_text: name).ancestor(".purchase-card")
  expect(card).to have_text(text)
end
