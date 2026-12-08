When("{int} minutes pass") do |minutes|
  travel minutes.minutes
end

When("I set deadline alerts to {string}") do |preference|
  select preference, from: "Reminder lead time"
  click_button "Save settings"
end

Then("purchase {string} should show a/an {string} deadline indicator") do |name, color|
  classes = { "amber" => "warning", "red" => "danger", "green" => "success" }
  card = find(".purchase-card h2", exact_text: name).ancestor(".purchase-card")
  expect(card).to have_selector(".rc-card-top .rc-chip-#{classes.fetch(color)}", exact_text: "Active")
end

When("I choose {string} for purchase {string}") do |action, name|
  within(find(".purchase-card h2", exact_text: name).ancestor(".purchase-card")) do
    click_button action, exact: true
  end
end

Then("purchase {string} should show {string} dated today") do |name, label|
  card = find(".purchase-card h2", exact_text: name).ancestor(".purchase-card")
  outcome = card.find(".rc-outcome", text: label)
  expect(outcome).to have_selector("time[datetime='#{Date.current.iso8601}']")
end

When("I set my time zone to {string}") do |zone|
  select zone, from: "Time zone"
  click_button "Save settings"
end

Then("my time zone should be set to {string}") do |zone|
  expect(find_field("Time zone").value).to eq(zone)
end
