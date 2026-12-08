require "rails_helper"

RSpec.describe "Account deletion", type: :request do
  let(:password) { "Password1!" }
  let(:user) { User.create!(email_address: "delete@example.com", password: password) }
  let(:credentials) { { email_address: user.email_address, password: password } }

  def create_purchase(owner)
    policy = owner.store_policies.create!(store_name: "Campus Store", window_days: 30)
    owner.purchases.create!(store_policy: policy, item_name: "Notebook", price: 12, purchase_date: Date.current - 29)
  end

  it "requires authentication to view the confirmation or delete the account" do
    user
    get settings_account_deletion_path
    expect(response).to redirect_to(new_session_path)
    expect do
      delete settings_account_deletion_path, params: { user: { id: user.id, current_password: password } }
    end.not_to change(User, :count)
    expect(response).to redirect_to(new_session_path)
  end

  context "when signed in" do
    before { post session_path, params: credentials }

    it "links to a read-only confirmation with the account address, password field, and cancel link" do
      get settings_path
      expect(response.parsed_body.at_css("#security a[href='#{settings_account_deletion_path}']")).to be_present
      expect { get settings_account_deletion_path }.not_to change(User, :count)
      expect(response).to have_http_status(:ok)
      expect(response.headers["Cache-Control"]).to include("no-store")
      html = response.parsed_body
      expect(html.at_css(".rc-delete-warning").text).to include(user.email_address)
      form = html.at_css("form[action='#{settings_account_deletion_path}']")
      expect(form.at_css("input[name='_method']")["value"]).to eq("delete")
      expect(form.at_css("input[name='user[current_password]']")["type"]).to eq("password")
      expect(form.at_css("a[href='#{settings_path(anchor: 'security')}']").text).to eq("Cancel")
    end

    it "rejects an absent or incorrect current password and leaves the session active" do
      [ "", "WrongPassword1!" ].each do |incorrect|
        expect do
          delete settings_account_deletion_path, params: { user: { current_password: incorrect } }
        end.not_to change(User, :count)
        expect(response).to have_http_status(:unprocessable_content)
        expect(response.parsed_body.at_css("[role='alert']").text).to include("Current password is incorrect.")
        expect(response.parsed_body.at_css("input[name='user[current_password]']")["value"]).to be_blank
      end
      get settings_path
      expect(response).to have_http_status(:ok)
    end

    it "limits repeated attempts for one account and allows that account to retry after the window" do
      counter = ActiveSupport::Cache::MemoryStore.new
      allow(AccountDeletionsController.cache_store).to receive(:increment) do |key, amount, **options|
        counter.increment(key, amount, **options)
      end
      other = User.create!(email_address: "other-delete@example.com", password: "OtherPass2!")
      other_browser = ActionDispatch::Integration::Session.new(Rails.application)
      other_browser.post session_path, params: { email_address: other.email_address, password: "OtherPass2!" }

      10.times do
        delete settings_account_deletion_path, params: { user: { current_password: "WrongPassword1!" } }
        expect(response).to have_http_status(:unprocessable_content)
      end
      expect do
        delete settings_account_deletion_path, params: { user: { current_password: password } }
      end.not_to change(User, :count)
      expect(response).to redirect_to(settings_account_deletion_path)
      follow_redirect!
      expect(response.body).to include("Too many deletion attempts.")

      other_browser.delete settings_account_deletion_path, params: { user: { current_password: "OtherPass2!" } }
      expect(other_browser.response).to have_http_status(:see_other)
      expect(URI.parse(other_browser.response.location).path).to eq(new_session_path)
      expect(User.exists?(other.id)).to be(false)

      travel 4.minutes do
        delete settings_account_deletion_path, params: { user: { current_password: password } }
        expect(response).to redirect_to(new_session_path)
        expect(User.exists?(user.id)).to be(false)
      end
    end

    it "requires the confirmation form's CSRF token when protection is enabled" do
      original = AccountDeletionsController.allow_forgery_protection
      AccountDeletionsController.allow_forgery_protection = true
      get settings_account_deletion_path
      token = response.parsed_body.at_css("form[action='#{settings_account_deletion_path}'] input[name='authenticity_token']")["value"]
      expect do
        delete settings_account_deletion_path, params: { user: { current_password: password } }
      end.not_to change(User, :count)
      expect(response).to have_http_status(:unprocessable_content)
      expect do
        delete settings_account_deletion_path, params: { authenticity_token: token, user: { current_password: password } }
      end.to change(User, :count).by(-1)
    ensure
      AccountDeletionsController.allow_forgery_protection = original
    end

    it "removes owned records, revokes all sessions, and leaves the other account intact" do
      other = User.create!(email_address: "keep@example.com", password: "OtherPassword2!")
      other.update!(email_reminders_opted_in: true, reminder_email_verified_address: other.email_address)
      purchase = create_purchase(user)
      delivery = purchase.reminder_deliveries.create!(return_by: purchase.return_by, state: "retryable", retry_at: 1.hour.from_now)
      other_purchase = create_purchase(other)
      other_delivery = other_purchase.reminder_deliveries.create!(return_by: other_purchase.return_by)
      other_browser = ActionDispatch::Integration::Session.new(Rails.application)
      other_browser.post session_path, params: { email_address: other.email_address, password: "OtherPassword2!" }
      second_browser = ActionDispatch::Integration::Session.new(Rails.application)
      second_browser.post session_path, params: credentials
      signed_cookie = cookies[:session_id]
      post from_purchase_store_policies_path, params: { purchase: { item_name: "Draft" } }
      expect(cookies[PurchaseDraftHandoff::PURCHASE_DRAFT_COOKIE]).to be_present

      delete settings_account_deletion_path, params: { user_id: other.id, user: { id: other.id, current_password: password } }
      expect(response).to have_http_status(:see_other)
      expect(response).to redirect_to(new_session_path)
      expect(User.exists?(user.id)).to be(false)
      expect(Purchase.exists?(purchase.id)).to be(false)
      expect(StorePolicy.exists?(purchase.store_policy_id)).to be(false)
      expect(ReminderDelivery.exists?(delivery.id)).to be(false)
      expect(Session.where(user_id: user.id)).to be_empty
      expect(cookies[:session_id]).to be_blank
      expect(cookies[PurchaseDraftHandoff::PURCHASE_DRAFT_COOKIE]).to be_blank
      expect(other.reload).to be_reminder_email_verified
      expect(other).to be_email_reminders_opted_in
      expect(other_purchase.reload.store_policy.user).to eq(other)
      expect(other_delivery.reload.purchase).to eq(other_purchase)
      other_browser.get settings_path
      expect(other_browser.response).to have_http_status(:ok)

      follow_redirect!
      expect(response.body).to include("Your account was deleted.")
      cookies[:session_id] = signed_cookie
      get settings_path
      expect(response).to redirect_to(new_session_path)
      second_browser.get dashboard_path
      expect(second_browser.response).to have_http_status(:found)
      expect(URI.parse(second_browser.response.location).path).to eq(new_session_path)
      post session_path, params: credentials
      expect(response).to redirect_to(new_session_path)
    end

    it "invalidates existing reminder verification links and queued verification work" do
      user.update!(email_reminders_opted_in: true, reminder_confirmation_requested_at: Time.current)
      requested_at = user.reload.reminder_confirmation_requested_at.utc.iso8601(6)
      token = user.generate_token_for(:reminder_email_confirmation)
      expect(User.find_by_token_for(:reminder_email_confirmation, token)).to eq(user)

      delete settings_account_deletion_path, params: { user: { current_password: password } }
      expect(response).to redirect_to(new_session_path)
      expect(User.find_by_token_for(:reminder_email_confirmation, token)).to be_nil
      expect do
        ReminderEmailConfirmationJob.perform_now(user.id, requested_at)
        ReminderJob.perform_now
      end.not_to change(ActionMailer::Base.deliveries, :count)
    end

    it "rolls back removal of purchases, reminders, and sessions if policy removal fails" do
      purchase = create_purchase(user)
      delivery = purchase.reminder_deliveries.create!(return_by: purchase.return_by)
      allow_any_instance_of(StorePolicy).to receive(:destroy!).and_raise(ActiveRecord::RecordNotDestroyed)

      delete settings_account_deletion_path, params: { user: { current_password: password } }
      expect(response).to have_http_status(:unprocessable_content)
      expect(response.body).to include("Your account could not be deleted.")
      expect(user.reload.purchases).to contain_exactly(purchase)
      expect(delivery.reload.purchase).to eq(purchase)
      expect(user.sessions.size).to eq(1)
      get settings_path
      expect(response).to have_http_status(:ok)
    end
  end
end
