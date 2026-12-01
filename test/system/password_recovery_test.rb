require "application_system_test_case"

class PasswordRecoveryTest < ApplicationSystemTestCase
  include ActiveJob::TestHelper

  test "a user opens the emailed link, corrects confirmation, and can sign in with the new password" do
    user = User.create!(email_address: "browser-recovery@example.com", password: "Password1!")
    visit new_session_path
    click_link "Forgot your password?"
    fill_in "Email", with: user.email_address
    perform_enqueued_jobs do
      click_button "Email reset instructions"
      assert_text "If this address can receive a password reset email"
    end

    message = ActionMailer::Base.deliveries.last
    assert_equal [ user.email_address ], message.to
    url = URI.parse(Nokogiri::HTML(message.html_part.body.decoded).at_css("a")["href"])
    visit "#{url.path}##{url.fragment}"
    assert_selector "main h1", text: "Update your password"
    assert_field "Enter new password"
    assert_equal "", page.evaluate_script("window.location.hash")
    assert_current_path edit_passwords_path

    fill_in "Enter new password", with: "Replacement1!"
    fill_in "Repeat new password", with: "DoesNotMatch1!"
    click_button "Save"
    assert_selector "#reset-errors", text: "must match the new password"
    assert_selector "#reset-errors:focus"
    assert_field "Enter new password", with: ""
    assert_field "Repeat new password", with: ""

    fill_in "Enter new password", with: "Replacement1!"
    fill_in "Repeat new password", with: "Replacement1!"
    click_button "Save"
    assert_text "Password has been reset. Please sign in."
    assert_current_path new_session_path

    fill_in "Email", with: user.email_address
    fill_in "Password", with: "Replacement1!"
    click_button "Sign In"
    assert_selector "main h1", text: "Dashboard"
  end
end
