require "rails_helper"

RSpec.describe "Deadline alert settings", type: :request do
  let(:user) { User.create!(email_address: "student@example.com", password: "Password1!") }

  before { post session_path, params: { email_address: user.email_address, password: "Password1!" } }

  def selected_option
    response.parsed_body.at_css("select[name='user[reminder_days_before]'] option[selected]").text
  end

  it "defaults to 2 days before and saves a new lead time" do
    get settings_path
    expect(selected_option).to eq("2 days before")
    expect(response.parsed_body.css("#alerts legend").map(&:text)).to eq([ "Deadline timing", "Email reminders" ])
    expect(response.parsed_body.at_css(".rc-deadline-email-status").text).to include("Your registered email is unverified.",
      "Enabled when email reminders are on and your address is verified.")

    patch settings_path, params: { user: { reminder_days_before: 7 } }
    expect(response).to redirect_to(settings_path(section: "alerts", anchor: "alerts"))
    expect(user.reload.reminder_days_before).to eq(7)
    follow_redirect!
    html = response.parsed_body
    expect(html.css("#alerts [role='status'] p").map(&:text)).to eq([ "Settings updated." ])
    expect(html.css("main [role='status']").size).to eq(1)
    expect(html.at_css(".rc-settings-nav [aria-current='location']")["href"]).to eq("#alerts")
    expect(selected_option).to eq("1 week before")
  end

  it "rejects a lead time that is not offered" do
    patch settings_path, params: { user: { reminder_days_before: 5 } }
    expect(response).to have_http_status(:unprocessable_content)
    expect(user.reload.reminder_days_before).to eq(2)
    html = response.parsed_body
    expect(html.at_css("#alerts [role='alert']").text).to include("Check the highlighted deadline alert fields.")
    expect(html.at_css("#alert-preference-errors").text).to include("Choose a reminder lead time")
    expect(html.at_css("#user_reminder_days_before")["aria-invalid"]).to eq("true")
    expect(html.at_css("#user_reminder_days_before")["aria-describedby"].split).to include("alert-preference-errors")
    expect(html.at_css(".rc-settings-nav [aria-current='location']")["href"]).to eq("#alerts")
    expect(html.at_css("#security [role='alert']")).to be_nil
  end

  it "requires authentication before changing preferences" do
    delete session_path
    patch settings_path, params: { user: { reminder_days_before: 7 } }
    expect(response).to redirect_to(new_session_path)
    expect(user.reload.reminder_days_before).to eq(2)
  end

  it "changes only the current user's preference despite submitted ownership fields" do
    other = User.create!(email_address: "other@example.com", password: "Password1!")
    patch settings_path, params: { id: other.id, user_id: other.id, user: { id: other.id, reminder_days_before: 7 } }
    expect(user.reload.reminder_days_before).to eq(7)
    expect(other.reload.reminder_days_before).to eq(2)
  end

  it "ignores other user fields" do
    patch settings_path, params: { user: { reminder_days_before: 3, email_address: "changed@example.com" } }
    expect(user.reload.email_address).to eq("student@example.com")
  end

  it "defaults to opted out and saves consent independently of lead days" do
    get settings_path
    expect(response.parsed_body.at_css("#user_email_reminders_opted_in")["checked"]).to be_nil
    expect(response.parsed_body.at_css("#reminder-email-help").text).to include("registered email")

    patch settings_path, params: { user: { email_reminders_opted_in: "1", reminder_email_verified_address: user.email_address } }
    expect(user.reload).to have_attributes(email_reminders_opted_in: true, reminder_days_before: 2, reminder_email_verified_address: nil)
    patch settings_path, params: { user: { email_reminders_opted_in: "0" } }
    expect(user.reload).not_to be_email_reminders_opted_in
  end

  it "keeps preferences editable when automatic delivery is paused" do
    allow(Rails.configuration.x).to receive(:reminder_emails_enabled).and_return(false)
    get settings_path
    expect(response.parsed_body.at_css("#alerts select")).to be_present
    expect(response.parsed_body.at_css("#user_email_reminders_opted_in")).to be_present
    expect(response.parsed_body.at_css(".rc-deadline-email-status").text).to include("Automatic reminder delivery is currently paused.")

    patch settings_path, params: { user: { email_reminders_opted_in: "1" } }
    follow_redirect!
    html = response.parsed_body
    expect(html.at_css("#alerts [role='status']").text).to include("Settings updated.")
    expect(html.at_css("#alerts [role='alert']").text).to include("Confirmation emails are currently unavailable")
    expect(html.at_css("#alerts form[action='#{request_reminder_email_confirmation_path}']")).to be_nil
  end

  it "distinguishes pilot availability from automatic delivery" do
    allow(Rails.configuration.x).to receive(:reminder_email_mode).and_return("pilot")
    allow(Rails.configuration.x).to receive(:reminder_email_pilot_recipients).and_return([ user.email_address ])
    get settings_path
    expect(response.parsed_body.at_css(".rc-deadline-email-status").text).to include("Automatic delivery is paused.", "eligible for pilot reminders")

    allow(Rails.configuration.x).to receive(:reminder_email_pilot_recipients).and_return([])
    get settings_path
    expect(response.parsed_body.at_css(".rc-deadline-email-status").text).to include("Automatic reminder delivery is currently paused.")
  end

  it "turns cards red using the chosen lead time" do
    policy = user.store_policies.create!(store_name: "Campus Store", window_days: 30)
    user.purchases.create!(store_policy: policy, item_name: "Lamp", price: 20, purchase_date: Date.current - 25)
    get dashboard_path
    expect(response.parsed_body.at_css(".rc-card-top .rc-chip-warning")).to be_present

    user.update!(reminder_days_before: 7)
    get dashboard_path
    expect(response.parsed_body.at_css(".rc-card-top .rc-chip-danger")).to be_present
  end
end
