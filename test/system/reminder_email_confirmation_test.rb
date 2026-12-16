require "application_system_test_case"

class ReminderEmailConfirmationTest < ApplicationSystemTestCase
  include ActiveJob::TestHelper

  test "a new user opts in and confirms their address using the emailed link" do
    controller = ReminderEmailConfirmationsController
    original_protection = controller.allow_forgery_protection
    original_settings_protection = SettingsController.allow_forgery_protection
    controller.allow_forgery_protection = true
    SettingsController.allow_forgery_protection = true
    email = "browser-confirmation@example.com"
    ActionMailer::Base.deliveries.clear
    visit sign_up_path
    fill_in "Email", with: email
    fill_in "Password", with: "Password1!", exact: true
    fill_in "Confirm Password", with: "Password1!"
    click_button "Create Account"
    assert_selector "main h1", text: "Dashboard"
    wait_for_builtin_policies(User.find_by!(email_address: email))

    page.current_window.resize_to(390, 844)
    visit settings_path(anchor: "alerts")
    assert_unchecked_field "Email me return deadline reminders"
    check "Email me return deadline reminders"
    perform_enqueued_jobs do
      click_button "Save settings"
      assert_selector "#alerts [role='status'] p", text: "Settings updated."
      assert_selector "#alerts [role='status'] p", text: "Confirmation email requested."
      assert_alert_feedback_visible
    end

    message = ActionMailer::Base.deliveries.sole
    assert_equal [ email ], message.to
    assert_checked_field "Email me return deadline reminders"
    assert_selector "#alerts .rc-deadline-email-status", text: "Your registered email is awaiting verification."
    click_button "Request another confirmation email"
    assert_selector "#alerts [role='status']", text: "Please wait before requesting another confirmation email."
    assert_alert_feedback_visible
    assert_no_text "Settings updated."
    assert_equal [ message ], ActionMailer::Base.deliveries
    link = URI.parse(Nokogiri::HTML(message.html_part.body.decoded).at_css("a")["href"])
    visit "#{link.path}##{link.fragment}"
    assert_button "Confirm email"
    assert_equal "", page.evaluate_script("window.location.hash")
    token = URI.decode_www_form(link.fragment).to_h.fetch("token")
    assert_field "token", type: "hidden", with: token, visible: :hidden
    assert_only_first_party_resources
    content_width, viewport_width = page.evaluate_script("[document.documentElement.scrollWidth, document.documentElement.clientWidth]")
    assert_operator viewport_width, :<=, 390
    assert_operator content_width, :<=, viewport_width
    click_button "Confirm email"
    assert_selector "#alerts [role='status']", text: "Your email is confirmed for ReturnClock reminders."
    assert_alert_feedback_visible
    assert_checked_field "Email me return deadline reminders"
    assert_selector "#alerts .rc-deadline-email-status", text: "Your registered email is verified for reminders."
  ensure
    controller.allow_forgery_protection = original_protection
    SettingsController.allow_forgery_protection = original_settings_protection
  end

  private

  def assert_alert_feedback_visible
    assert_selector ".rc-settings-nav a[href='#alerts'][aria-current='location'].active"
    assert_selector "#deadline-alerts-feedback:focus"
    assert_selector "main [role='status']", count: 1
    assert page.evaluate_script(<<~JS)
      (() => {
        const feedback = document.querySelector("#deadline-alerts-feedback").getBoundingClientRect()
        return feedback.top >= 0 && feedback.bottom <= window.innerHeight
      })()
    JS
  end
end
