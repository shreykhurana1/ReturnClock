When("I open the store policy form from the purchase form") do
  click_button "Create Store Policy", exact: true
end

When("I visit the sample purchase form for {string}") do |name|
  visit new_purchase_path(sample: name)
end

Then("the order email import should include {string} for the signed-in account") do |store_name|
  section = find(".rc-email-import")
  expect(section["data-controller"].split).to include("rc-email-import")
  expect(section["data-rc-email-import-user-value"]).to eq(find("body")["data-rc-ui-account"])
  policies = JSON.parse(section["data-rc-email-import-policies-value"])
  expect(policies.map { |policy| policy["store_name"] }).to include(store_name)
  expect(section).to have_selector("#rc-email-import-text")
end

Then("the order email import should keep parsing local by default") do
  section = find(".rc-email-import")
  expect(section["data-rc-email-import-external-model-value"]).to be_nil
  expect(section).to have_button("Extract details")
end

Then("the order email import should not be available") do
  expect(page).not_to have_selector(".rc-email-import")
end

Then("the policy form should contain a purchase draft token") do
  expect(find("input[name='draft']", visible: :all).value).to be_present
end

Then("no purchases should have been saved") do
  expect(Purchase.count).to eq(0)
end

Then("the built-in template for {string} with a {int}-day return window should not be offered") do |store_name, days|
  matching = all(".rc-template-card", visible: :all).any? do |card|
    card["data-store-name"] == store_name && card["data-window-days"] == days.to_s
  end
  expect(matching).to be(false)
end

Then("the built-in template for {string} with a {int}-day return window should be offered") do |store_name, days|
  matching = all(".rc-template-card", visible: :all).any? do |card|
    card["data-store-name"] == store_name && card["data-window-days"] == days.to_s
  end
  expect(matching).to be(true)
end

Then("the template catalog should not create store policies") do
  expect(StorePolicy.count).to eq(3)
end
