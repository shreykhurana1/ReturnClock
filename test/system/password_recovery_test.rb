require "application_system_test_case"

class PasswordRecoveryTest < ApplicationSystemTestCase
  include ActiveJob::TestHelper

  test "a user opens the emailed link, corrects confirmation, and can sign in with the new password" do
    protection = PasswordsController.allow_forgery_protection
    PasswordsController.allow_forgery_protection = true
    ActionMailer::Base.deliveries.clear
    user = User.create!(email_address: "browser-recovery@example.com", password: "Password1!")
    page.current_window.resize_to(390, 844)
    visit new_session_path
    click_link "Forgot password?"
    assert_selector "form[action='#{passwords_path}'][data-turbo='false'] input[type='email']"
    fill_in "Email", with: user.email_address
    page.execute_script("window.rcPasswordRequestPage = true")
    perform_enqueued_jobs do
      click_button "Email reset instructions"
      assert_current_path new_session_path
      assert_selector "#password-reset-request-status[role='status']:focus h2", text: "Check your email"
      assert_selector "#password-reset-request-status p", text: "Check your inbox and spam folder."
    end
    assert_nil page.evaluate_script("window.rcPasswordRequestPage")
    assert_selector "meta[name='turbo-cache-control'][content='no-cache']", visible: :all
    find("#password-reset-request-status:focus").send_keys(:tab)
    assert_selector "input[name='email_address']:focus"
    assert_fits_mobile_viewport

    message = ActionMailer::Base.deliveries.last
    assert_equal [ user.email_address ], message.to
    url = URI.parse(Nokogiri::HTML(message.html_part.body.decoded).at_css("a")["href"])
    page.current_window.resize_to(1400, 1000)
    visit "#{url.path}##{url.fragment}"
    assert_selector "main h1", text: "Choose a new password"
    assert_field "New password"
    assert_equal "", page.evaluate_script("window.location.hash")
    assert_current_path edit_passwords_path
    assert_only_first_party_resources

    page.current_window.resize_to(390, 844)
    fill_in "New password", with: "Replacement1!", exact: true
    fill_in "Confirm new password", with: "DoesNotMatch1!"
    click_button "Reset password"
    assert_selector "#reset-errors", text: "must match the new password"
    assert_selector "#reset-errors:focus"
    assert_field "New password", with: ""
    assert_field "Confirm new password", with: ""
    assert_only_first_party_resources
    assert_fits_mobile_viewport

    fill_in "New password", with: "Replacement1!", exact: true
    fill_in "Confirm new password", with: "Replacement1!"
    click_button "Reset password"
    assert_text "Password has been reset. Please sign in."
    assert_current_path new_session_path

    fill_in "Email", with: user.email_address
    fill_in "Password", with: "Replacement1!"
    click_button "Sign In"
    assert_selector "main h1", text: "Dashboard"
  ensure
    PasswordsController.allow_forgery_protection = protection
  end

  private

  def assert_fits_mobile_viewport
    content_width, viewport_width = page.evaluate_script("[document.documentElement.scrollWidth, document.documentElement.clientWidth]")
    assert_operator viewport_width, :<=, 390
    assert_operator content_width, :<=, viewport_width
  end
end
