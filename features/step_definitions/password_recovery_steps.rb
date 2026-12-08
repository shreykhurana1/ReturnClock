Around("@password-recovery") do |_, scenario|
  original_adapter = PasswordResetJob.queue_adapter
  PasswordResetJob.queue_adapter = :inline
  ActionMailer::Base.deliveries.clear
  scenario.call
ensure
  PasswordResetJob.queue_adapter = original_adapter
  ActionMailer::Base.deliveries.clear
end

Then("{int} password reset message(s) should be sent") do |count|
  expect(ActionMailer::Base.deliveries.size).to eq(count)
end

When("I open the password reset link from message {int} sent to {string}") do |number, email|
  expect(ActionMailer::Base.deliveries.size).to eq(number)
  message = ActionMailer::Base.deliveries.fetch(number - 1)
  expect(message.to).to eq([ email ])
  link = URI.parse(Nokogiri::HTML(message.html_part.body.decoded).at_css("a")["href"])
  visit link.request_uri

  # RackTest has no JavaScript. The Chrome suite exercises the fragment-handling controller.
  token = URI.decode_www_form(link.fragment).to_h.fetch("token")
  find("form[action='#{reset_passwords_path}'] input[name='token']", visible: :all).set(token)
end

When("I reset my password to {string}") do |password|
  within("form[action='#{reset_passwords_path}']", visible: :all) do
    fill_in "New password", with: password, exact: true, visible: :all
    fill_in "Confirm new password", with: password, exact: true, visible: :all
    click_button "Reset password", exact: true, visible: :all
  end
end
