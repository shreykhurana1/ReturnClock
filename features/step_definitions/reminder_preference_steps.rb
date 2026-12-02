Around("@reminder-confirmation") do |_, scenario|
  original_adapter = ReminderEmailConfirmationJob.queue_adapter
  ReminderEmailConfirmationJob.queue_adapter = :inline
  ActionMailer::Base.deliveries.clear
  scenario.call
ensure
  ReminderEmailConfirmationJob.queue_adapter = original_adapter
  ActionMailer::Base.deliveries.clear
end

When("I opt in to deadline reminder emails") do
  check "Email me return deadline reminders"
end

When("I confirm my reminder email using the message sent to {string}") do |email|
  message = ActionMailer::Base.deliveries.sole
  expect(message.to).to eq([ email ])
  link = URI.parse(Nokogiri::HTML(message.html_part.body.decoded).at_css("a")["href"])
  visit link.request_uri

  # RackTest submits the token from the email; Chrome covers the Stimulus behavior.
  token = URI.decode_www_form(link.fragment).to_h.fetch("token")
  form = find("form[action='#{reminder_email_confirmation_path}']", visible: :all)
  form.find("input[name='token']", visible: :all).set(token)
  form.find_button("Confirm email", visible: :all).click
end

When("I opt out of deadline reminder emails") do
  uncheck "Email me return deadline reminders"
end

Then("the deadline reminder emails checkbox should be {word}") do |state|
  expected = { "checked" => true, "unchecked" => false }.fetch(state)
  expect(find_field("Email me return deadline reminders").checked?).to eq(expected)
end
