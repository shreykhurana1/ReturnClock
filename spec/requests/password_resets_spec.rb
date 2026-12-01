require "rails_helper"

RSpec.describe "Password recovery", type: :request do
  let(:user) { User.create!(email_address: "recovery@example.com", password: "Password1!") }
  let(:new_password) { "Different2!" }
  let(:credentials) { { password: new_password, password_confirmation: new_password } }
  let(:token) { user.password_reset_token }

  def submit_reset(attributes = credentials, reset_token: token)
    patch reset_passwords_path, params: attributes.merge(token: reset_token)
  end

  it "gives known and unknown addresses the same response and queues the same work" do
    messages = [ " RECOVERY@example.com ", "unknown@example.com" ].map do |address|
      expect { post passwords_path, params: { email_address: address } }
        .to have_enqueued_job(PasswordResetJob).with(address.strip.downcase)
      expect(response).to have_http_status(:see_other)
      expect(response).to redirect_to(new_session_path)
      follow_redirect!
      response.parsed_body.at_css("main [role='status']").text
    end

    expect(messages).to eq([ "If this address can receive a password reset email, instructions will be sent." ] * 2)
  end

  it "limits reset requests and reset submissions independently" do
    allow(PasswordsController.cache_store).to receive(:increment)
      .with(a_string_including("passwords:request:"), 1, expires_in: 3.minutes).and_return(11)
    allow(PasswordsController.cache_store).to receive(:increment)
      .with(a_string_including("passwords:reset:"), 1, expires_in: 3.minutes).and_return(11)

    expect { post passwords_path, params: { email_address: user.email_address } }
      .not_to have_enqueued_job(PasswordResetJob)
    expect(response).to redirect_to(new_password_path)
    expect { submit_reset }.not_to change { user.reload.password_digest }
    expect(response).to redirect_to(new_password_path)
  end

  it "serves a non-cacheable reset form with a token-free URL" do
    get edit_passwords_path

    expect(response).to have_http_status(:ok)
    expect(response.headers["Cache-Control"]).to include("no-store")
    expect(response.headers["Referrer-Policy"]).to eq("no-referrer")
    expect(response.parsed_body.at_css("meta[name='turbo-cache-control']")["content"]).to eq("no-cache")
    form = response.parsed_body.at_css("form[action='#{reset_passwords_path}']")
    expect(form.at_css("input[name='token']")["value"]).to be_blank
    expect(form).to have_attribute("hidden")
  end

  it "changes only the token holder's credentials, revokes all their sessions, and rejects replay" do
    other_user = User.create!(email_address: "other-recovery@example.com", password: "OtherPass2!")
    other_session = other_user.sessions.create!
    post session_path, params: { email_address: user.email_address, password: "Password1!" }
    user.sessions.create!
    expect(user.sessions.count).to eq(2)

    submit_reset(credentials.merge(user_id: other_user.id))

    expect(response).to redirect_to(new_session_path)
    expect(response.location).not_to include(token)
    expect(user.sessions.reload).to be_empty
    expect(other_session.reload.user).to eq(other_user)
    expect(other_user.reload.authenticate("OtherPass2!")).to eq(other_user)
    get dashboard_path
    expect(response).to redirect_to(new_session_path)

    submit_reset
    expect(response).to redirect_to(new_password_path)
    expect(user.reload.authenticate(new_password)).to eq(user)
    post session_path, params: { email_address: user.email_address, password: "Password1!" }
    expect(response).to redirect_to(new_session_path)
    post session_path, params: { email_address: user.email_address, password: new_password }
    get dashboard_path
    expect(response).to have_http_status(:ok)
  end

  {
    "blank password" => [ { password: "  " }, "Password is required" ],
    "missing confirmation" => [ { password_confirmation: nil }, "Password confirmation is required" ],
    "mismatching confirmation" => [ { password_confirmation: "NotTheSame3!" }, "Password confirmation must match" ],
    "malformed password" => [ { password: [ "Different2!" ] }, "Password is required" ],
    "weak password" => [ { password: "weak", password_confirmation: "weak" }, "Use at least 8 characters." ],
    "password over the BCrypt byte limit" => [
      { password: "Aa1!#{'é' * 35}", password_confirmation: "Aa1!#{'é' * 35}" }, "Choose a shorter password"
    ],
    "unchanged password" => [
      { password: "Password1!", password_confirmation: "Password1!" }, "must be different from your current password"
    ]
  }.each do |reason, (attributes, message)|
    it "preserves the password and sessions after a #{reason}" do
      user.sessions.create!
      expect { submit_reset(credentials.merge(attributes)) }.not_to change { user.reload.password_digest }

      expect(response).to have_http_status(:unprocessable_content)
      expect(response.headers["Cache-Control"]).to include("no-store")
      expect(response.parsed_body.at_css("[role='alert']").text).to include(message)
      expect(response.parsed_body.css("input[type='password']").map { |input| input["value"] }).to all(be_blank)
      expect(response.parsed_body.at_css("input[name='token']")["value"]).to eq(token)
      expect(user.sessions.count).to eq(1)
    end
  end

  it "rejects malformed, tampered, and URL-only tokens without changing credentials" do
    user.sessions.create!
    expect do
      [ nil, [ token ], "tampered-#{token}" ].each do |bad_token|
        submit_reset(reset_token: bad_token)
        expect(response).to redirect_to(new_password_path)
      end
      patch reset_passwords_path(token: token), params: credentials
      expect(response).to redirect_to(new_password_path)
    end.not_to change { user.reload.password_digest }
    expect(user.sessions.count).to eq(1)
  end

  it "rejects an expired token and shows how to request another link" do
    user.sessions.create!
    token
    travel user.password_reset_token_expires_in + 1.second do
      expect { submit_reset }.not_to change { user.reload.password_digest }
      expect(response).to redirect_to(new_password_path)
      follow_redirect!
      expect(response.parsed_body.at_css("[role='alert']").text).to include("invalid or has expired")
      expect(user.sessions.count).to eq(1)
    end
  end

  it "rejects a link if its recipient has been removed from the pilot" do
    allow(Rails.configuration.x).to receive(:password_reset_allowed_recipients).and_return([ "pilot@example.com" ])

    expect { submit_reset }.not_to change { user.reload.password_digest }
    expect(response).to redirect_to(new_password_path)
  end

  it "does not start a session when a reset changes the digest after login verifies credentials" do
    previously_verified_user = User.find(user.id)
    submit_reset

    allow(User).to receive(:authenticate_by).with(email_address: user.email_address, password: "Password1!")
      .and_return(previously_verified_user)
    expect do
      post session_path, params: { email_address: user.email_address, password: "Password1!" }
    end.not_to change(Session, :count)
    expect(response).to redirect_to(new_session_path)
  end

  it "requires a CSRF token when forgery protection is enabled" do
    prior_protection = PasswordsController.allow_forgery_protection
    PasswordsController.allow_forgery_protection = true
    get edit_passwords_path
    csrf = response.parsed_body.at_css("input[name='authenticity_token']")["value"]

    expect { submit_reset }.not_to change { user.reload.password_digest }
    expect(response).to have_http_status(:unprocessable_content)
    submit_reset(credentials.merge(authenticity_token: csrf))
    expect(response).to redirect_to(new_session_path)
    expect(user.reload.authenticate(new_password)).to eq(user)
  ensure
    PasswordsController.allow_forgery_protection = prior_protection
  end
end
