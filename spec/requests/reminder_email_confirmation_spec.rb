require "rails_helper"

RSpec.describe "Self-service reminder email confirmation", type: :request do
  include ActiveJob::TestHelper

  let(:user) { User.create!(email_address: "student@example.com", password: "Password1!") }
  let(:other) { User.create!(email_address: "other@example.com", password: "Password1!") }

  before do
    ActionMailer::Base.deliveries.clear
    sign_in(user)
  end

  def sign_in(account)
    post session_path, params: { email_address: account.email_address, password: "Password1!" }
  end

  def opt_in
    patch settings_path, params: { user: { email_reminders_opted_in: "1" } }
  end

  def opt_out
    patch settings_path, params: { user: { email_reminders_opted_in: "0" } }
  end

  def email_link
    mail = ActionMailer::Base.deliveries.sole
    URI.parse(Nokogiri::HTML(mail.html_part.body.decoded).at_css("a")["href"])
  end

  def email_token
    URI.decode_www_form(email_link.fragment).to_h.fetch("token")
  end

  it "sends a confirmation without purchase data and only releases eligible reminders after verifying" do
    policy = user.store_policies.create!(store_name: "Private Shop", window_days: 30)
    purchase = user.purchases.create!(store_policy: policy, item_name: "Private Item", price: 20, purchase_date: Date.current - 29)

    perform_enqueued_jobs { opt_in }
    mail = ActionMailer::Base.deliveries.sole
    expect(mail.to).to eq([ user.email_address ])
    expect(mail.subject).to eq("Confirm your ReturnClock reminder email")
    text = mail.text_part.body.decoded
    html = Nokogiri::HTML(mail.html_part.body.decoded)
    [ text, html.text ].each do |body|
      expect(body).to include("send reminders to the right inbox", "Confirm email", "30 minutes", "can only be used once")
    end
    expect(text).to include(email_link.to_s)
    expect(html.at_css("a").text).to eq("Open the email confirmation page")
    expect(mail.encoded).not_to include("Private Shop", "Private Item")
    expect(email_link.path).to eq(reminder_email_confirmation_path)
    expect(email_link.query).to be_nil

    ReminderJob.perform_now
    expect(ActionMailer::Base.deliveries.length).to eq(1)
    expect(purchase.reload.reminded_at).to be_nil
    expect(user.reload.reminder_email_verified?).to be(false)

    get reminder_email_confirmation_path
    expect(response.headers["Cache-Control"]).to include("no-store")
    expect(response.headers["Referrer-Policy"]).to eq("same-origin")
    expect(response.body).not_to include(email_token)
    expect(user.reload.reminder_email_verified?).to be(false)

    post reminder_email_confirmation_path, params: { token: email_token, user_id: other.id }
    expect(response).to redirect_to(settings_path(section: "alerts", anchor: "alerts"))
    expect(response.location).not_to include(email_token)
    expect(request.filtered_parameters["token"]).to eq("[FILTERED]")
    expect(user.reload).to be_reminder_email_verified
    expect(other.reload).not_to be_reminder_email_verified

    ReminderJob.perform_now
    expect(ActionMailer::Base.deliveries.last.subject).to start_with("Return Private Item to Private Shop")
    expect(purchase.reload.reminded_at).to be_present
  end

  it "confirms from a signed-out browser without starting a session and rejects replay" do
    perform_enqueued_jobs { opt_in }
    token = email_token
    delete session_path
    expect do
      post reminder_email_confirmation_path, params: { token: token }
    end.not_to change(Session, :count)
    expect(response).to redirect_to(new_session_path)
    expect(user.reload).to be_reminder_email_verified

    post reminder_email_confirmation_path, params: { token: token }
    follow_redirect!
    expect(response.body).to include("This confirmation link is unavailable.")
  end

  it "rejects expired, malformed, and URL-only tokens" do
    perform_enqueued_jobs { opt_in }
    token = email_token
    post reminder_email_confirmation_path(token: token)
    post reminder_email_confirmation_path, params: { token: [ token ] }
    post reminder_email_confirmation_path, params: { token: "tampered-link" }
    expect(user.reload).not_to be_reminder_email_verified

    travel 31.minutes do
      post reminder_email_confirmation_path, params: { token: token }
      expect(user.reload).not_to be_reminder_email_verified
      follow_redirect!
      expect(response.body).to include("This confirmation link is unavailable.")
    end
  end

  it "rejects a confirmation from a different signed-in account and after the address changes" do
    perform_enqueued_jobs { opt_in }
    token = email_token
    sign_in(other)
    post reminder_email_confirmation_path, params: { token: token }
    expect(user.reload).not_to be_reminder_email_verified
    expect(other.reload).not_to be_reminder_email_verified

    user.update!(email_address: "changed@example.com")
    sign_in(user)
    post reminder_email_confirmation_path, params: { token: token }
    expect(user.reload).not_to be_reminder_email_verified
  end

  it "blocks confirmation while opted out and preserves verification if an already verified user opts out" do
    perform_enqueued_jobs { opt_in }
    token = email_token
    opt_out
    post reminder_email_confirmation_path, params: { token: token }
    expect(user.reload).to have_attributes(email_reminders_opted_in: false, reminder_email_verified_address: nil)

    travel 6.minutes do
      ActionMailer::Base.deliveries.clear
      perform_enqueued_jobs { opt_in }
      post reminder_email_confirmation_path, params: { token: email_token }
      expect(user.reload).to be_reminder_email_verified
      opt_out
      expect(user.reload).to have_attributes(email_reminders_opted_in: false, reminder_email_verified_address: user.email_address)
    end
  end

  it "requires sign-in and prior consent for a resend" do
    expect { post request_reminder_email_confirmation_path }.not_to have_enqueued_job(ReminderEmailConfirmationJob)
    delete session_path
    expect { post request_reminder_email_confirmation_path }.not_to have_enqueued_job(ReminderEmailConfirmationJob)
    expect(response).to redirect_to(new_session_path)
  end

  it "keeps consent and lets the shopper retry when the confirmation job cannot be queued" do
    allow(ReminderEmailConfirmationJob).to receive(:perform_later).and_raise(ActiveJob::EnqueueError)

    expect { opt_in }.not_to change(ActionMailer::Base.deliveries, :count)
    expect(response).to redirect_to(settings_path(section: "alerts", anchor: "alerts"))
    follow_redirect!
    expect(response.parsed_body.at_css("#alerts [role='alert']").text).to include("We could not request a confirmation email.")
    expect(response.body).not_to include("Confirmation email requested.")
    expect(user.reload).to have_attributes(email_reminders_opted_in: true, reminder_email_verified_address: nil)

    allow(ReminderEmailConfirmationJob).to receive(:perform_later).and_call_original
    travel 6.minutes do
      perform_enqueued_jobs { post request_reminder_email_confirmation_path }
      expect(response).to redirect_to(settings_path(section: "alerts", anchor: "alerts"))
      expect(ActionMailer::Base.deliveries.sole.to).to eq([ user.email_address ])
      post reminder_email_confirmation_path, params: { token: email_token }
      expect(user.reload).to be_reminder_email_verified
    end
  end

  it "requires a CSRF token to consume the confirmation when forgery protection is on" do
    perform_enqueued_jobs { opt_in }
    controller = ReminderEmailConfirmationsController
    original = controller.allow_forgery_protection
    controller.allow_forgery_protection = true
    get reminder_email_confirmation_path
    csrf = response.parsed_body.at_css("main form[action='#{reminder_email_confirmation_path}'] input[name='authenticity_token']")["value"]

    post reminder_email_confirmation_path, params: { token: email_token }
    expect(response).to have_http_status(:unprocessable_content)
    expect(user.reload).not_to be_reminder_email_verified
    post reminder_email_confirmation_path, params: { token: email_token, authenticity_token: csrf }
    expect(response).to redirect_to(settings_path(section: "alerts", anchor: "alerts"))
    expect(user.reload).to be_reminder_email_verified
  ensure
    controller.allow_forgery_protection = original if controller
  end

  it "shares a cooldown between opt-in and resend and invalidates the previous link on resend" do
    perform_enqueued_jobs { opt_in }
    old_token = email_token
    expect { post request_reminder_email_confirmation_path }.not_to have_enqueued_job(ReminderEmailConfirmationJob)
    follow_redirect!
    html = response.parsed_body
    expect(html.css("#alerts [role='status'] p").map(&:text)).to eq([ "Please wait before requesting another confirmation email." ])
    expect(html.css("main [role='status']").size).to eq(1)

    travel 6.minutes do
      ActionMailer::Base.deliveries.clear
      perform_enqueued_jobs { post request_reminder_email_confirmation_path }
      new_token = email_token
      post reminder_email_confirmation_path, params: { token: old_token }
      expect(user.reload).not_to be_reminder_email_verified
      post reminder_email_confirmation_path, params: { token: new_token }
      expect(user.reload).to be_reminder_email_verified
    end
  end

  it "limits confirmation requests from one IP and for one account" do
    cache = ActiveSupport::Cache::MemoryStore.new
    allow(Rails).to receive(:cache).and_return(cache)
    cache.write("reminder-email-confirmation:ip:127.0.0.1", 10)
    expect { opt_in }.not_to have_enqueued_job(ReminderEmailConfirmationJob)
    expect(user.reload).to be_email_reminders_opted_in
    cache.clear
    cache.write("reminder-email-confirmation:account:#{user.id}", 3)
    expect { post request_reminder_email_confirmation_path }.not_to have_enqueued_job(ReminderEmailConfirmationJob)
  end

  it "saves consent in off mode without requesting email" do
    allow(Rails.configuration.x).to receive(:reminder_email_mode).and_return("off")
    expect { opt_in }.not_to have_enqueued_job(ReminderEmailConfirmationJob)
    expect(user.reload).to have_attributes(email_reminders_opted_in: true, reminder_confirmation_requested_at: nil)
  end

  it "requests confirmation in pilot mode only for an exact allowlisted address" do
    allow(Rails.configuration.x).to receive(:reminder_email_mode).and_return("pilot")
    allow(Rails.configuration.x).to receive(:reminder_email_pilot_recipients).and_return([ user.email_address ])
    expect { opt_in }.to have_enqueued_job(ReminderEmailConfirmationJob).with(user.id, kind_of(String))
    sign_in(other)
    expect { opt_in }.not_to have_enqueued_job(ReminderEmailConfirmationJob)
  end
end
