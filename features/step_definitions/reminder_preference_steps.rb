When("I opt in to deadline reminder emails") do
  check "Email me return deadline reminders"
end

When("I opt out of deadline reminder emails") do
  uncheck "Email me return deadline reminders"
end

Then("the deadline reminder emails checkbox should be {word}") do |state|
  expected = { "checked" => true, "unchecked" => false }.fetch(state)
  expect(find_field("Email me return deadline reminders").checked?).to eq(expected)
end
