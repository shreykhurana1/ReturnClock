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
    [ " #{user.email_address.upcase} ", "unknown@example.com" ].each do |address|
      expect { post passwords_path, params: { email_address: address } }
        .to have_enqueued_job(PasswordResetJob).with(address.strip.downcase, completed: false)
      expect(response).to have_http_status(:see_other)
      expect(response).to redirect_to(new_session_path)
      follow_redirect!
      expect_reset_request_banner
    end
  end

  it "limits reset requests and reset submissions independently" do
    counter = ActiveSupport::Cache::MemoryStore.new
    allow(PasswordsController.cache_store).to receive(:increment) do |key, amount, **options|
      counter.increment(key, amount, **options)
    end

    travel_to Time.utc(2026, 12, 1, 12) do
      10.times do
        submit_reset(credentials.merge(password_confirmation: "Mismatch3!"))
        expect(response).to have_http_status(:unprocessable_content)
      end
      expect { submit_reset }.not_to change { user.reload.password_digest }
      expect(response).to redirect_to(new_password_path)
      follow_redirect!
      expect(response.body).to include("Please wait before trying again.")

      expect { post passwords_path, params: { email_address: user.email_address } }
        .to have_enqueued_job(PasswordResetJob).with(user.email_address, completed: false)
      9.times { post passwords_path, params: { email_address: "" } }
      expect { post passwords_path, params: { email_address: "another@example.com" } }
        .not_to have_enqueued_job(PasswordResetJob)
      expect(response).to have_http_status(:see_other)
      expect(response).to redirect_to(new_session_path)
      follow_redirect!
      expect_reset_request_banner
    end
  end

  it "applies the same cooldown and daily email limit to known and unknown addresses" do
    allow(Rails).to receive(:cache).and_return(ActiveSupport::Cache::MemoryStore.new)
    [ user.email_address, "missing@example.com" ].each do |address|
      expect { post passwords_path, params: { email_address: address } }.to have_enqueued_job(PasswordResetJob)
      expect { post passwords_path, params: { email_address: " #{address.upcase} " } }.not_to have_enqueued_job(PasswordResetJob)
      [ 6, 12, 18 ].each do |minutes|
        travel(minutes.minutes) do
          expectation = expect { post passwords_path, params: { email_address: address } }
          if minutes == 18
            expectation.not_to have_enqueued_job(PasswordResetJob)
          else
            expectation.to have_enqueued_job(PasswordResetJob)
          end
        end
      end
    end
  end

  it "responds identically for known and unknown addresses when shared capacity is exhausted" do
    allow(Rails).to receive(:cache).and_return(SolidCache::Store.new(namespace: "recovery-exhaustion-spec"))
    address = user.email_address

    travel_to Time.utc(2026, 12, 1, 12) do
      5.times { |n| PasswordResetJob.request("reservation-#{n}@example.com") }
      expect(PasswordResetJob).to have_been_enqueued.exactly(5).times

      [ address, "unknown@example.com" ].each do |email|
        expect { post passwords_path, params: { email_address: email } }.not_to have_enqueued_job(PasswordResetJob)
        expect(response).to have_http_status(:see_other)
        expect(response).to redirect_to(new_session_path)
        follow_redirect!
        expect_reset_request_banner
      end
    end
  end

  it "keeps the cooldown after a successful reset and accepts a new request once it expires" do
    allow(Rails).to receive(:cache).and_return(SolidCache::Store.new(namespace: "recovery-after-reset-spec"))
    address = user.email_address

    travel_to Time.utc(2026, 12, 2, 12) do
      expect { post passwords_path, params: { email_address: address } }
        .to have_enqueued_job(PasswordResetJob).with(address, completed: false)

      travel 1.minute
      submit_reset
      expect(response).to redirect_to(new_session_path)
      expect(user.reload.authenticate(new_password)).to eq(user)

      expect { post passwords_path, params: { email_address: address } }.not_to have_enqueued_job(PasswordResetJob)
      follow_redirect!
      expect_reset_request_banner

      travel 4.minutes + 1.second
      expect { post passwords_path, params: { email_address: address } }
        .to have_enqueued_job(PasswordResetJob).with(address, completed: false)
    end
  end

  it "serves a non-cacheable reset form with a token-free URL" do
    get edit_passwords_path

    expect(response).to have_http_status(:ok)
    expect(response.headers["Cache-Control"]).to include("no-store")
    expect(response.headers["Referrer-Policy"]).to eq("same-origin")
    expect(response.parsed_body.at_css("meta[name='turbo-cache-control']")["content"]).to eq("no-cache")
    form = response.parsed_body.at_css("form[action='#{reset_passwords_path}']")
    expect(form.at_css("input[name='token']")["value"]).to be_blank
    expect(form).to have_attribute("hidden")
    expect(response.parsed_body.at_css("a[href='#{new_password_path}']").text).to eq("Request a new reset link")
  end

  it "serves only first-party resources on both reset form responses" do
    get edit_passwords_path
    expect(response).to have_http_status(:ok)
    expect_first_party_reset_page

    submit_reset(credentials.merge(password_confirmation: "Mismatched1!"))
    expect(response).to have_http_status(:unprocessable_content)
    expect(response.parsed_body.at_css("input[name='token']")["value"]).to eq(token)
    expect_first_party_reset_page

    get new_session_path
    expect(response.parsed_body.css("link[rel='stylesheet']").map { |link| link["href"] })
      .to include(a_string_starting_with("https://cdn.jsdelivr.net/"))
  end

  it "changes only the token holder's credentials, revokes all their sessions, and rejects replay" do
    other_user = User.create!(email_address: "other-recovery@example.com", password: "OtherPass2!")
    other_session = other_user.sessions.create!
    post session_path, params: { email_address: user.email_address, password: "Password1!" }
    user.sessions.create!
    expect(user.sessions.count).to eq(2)

    second_token = travel(1.second) { user.password_reset_token }
    expect { submit_reset(credentials.merge(user_id: other_user.id)) }
      .to have_enqueued_job(PasswordResetJob).with(user.email_address, completed: true)

    expect(response).to redirect_to(new_session_path)
    expect(response.location).not_to include(token)
    expect(request.filtered_parameters).to include("token" => "[FILTERED]", "password" => "[FILTERED]")
    expect(user.sessions.reload).to be_empty
    expect(other_session.reload.user).to eq(other_user)
    expect(other_user.reload.authenticate("OtherPass2!")).to eq(other_user)
    get dashboard_path
    expect(response).to redirect_to(new_session_path)

    submit_reset
    expect(response).to redirect_to(new_password_path)
    submit_reset(reset_token: second_token)
    expect(response).to redirect_to(new_password_path)
    expect(user.reload.authenticate(new_password)).to eq(user)
    post session_path, params: { email_address: user.email_address, password: "Password1!" }
    expect(response).to redirect_to(new_session_path)
    post session_path, params: { email_address: user.email_address, password: new_password }
    get dashboard_path
    expect(response).to have_http_status(:ok)
  end

  it "completes the reset and revokes sessions when the completion notice cannot be queued" do
    post session_path, params: { email_address: user.email_address, password: "Password1!" }
    user.sessions.create!
    expect(cookies[:session_id]).to be_present
    expect(PasswordResetJob).to receive(:perform_later).with(user.email_address, completed: true)
      .and_raise(IOError, "sensitive adapter failure text")
    expect(Rails.logger).to receive(:warn).with("Password recovery completion notice could not be queued (IOError)")

    submit_reset
    expect(response).to have_http_status(:see_other)
    expect(response).to redirect_to(new_session_path)
    expect(cookies[:session_id]).to be_blank
    expect(user.sessions.reload).to be_empty
    expect(user.reload.authenticate(new_password)).to eq(user)
    expect(User.find_by_password_reset_token(token)).to be_nil
    follow_redirect!
    expect(response.parsed_body.at_css("main [role='status']").text).to eq("Password has been reset. Please sign in.")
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
      expect(response.parsed_body.at_css("form[action='#{passwords_path}'] input[type='email']")).to be_present
      expect(user.sessions.count).to eq(1)
    end
  end

  it "rejects a link if its recipient has been removed from the pilot" do
    allow(Rails.configuration.x).to receive(:password_reset_allowed_recipients).and_return([ "pilot@example.com" ])

    expect { submit_reset }.not_to change { user.reload.password_digest }
    expect(response).to redirect_to(new_password_path)
  end

  it "requires a CSRF token when forgery protection is enabled" do
    prior_protection = PasswordsController.allow_forgery_protection
    PasswordsController.allow_forgery_protection = true
    get edit_passwords_path
    csrf = response.parsed_body.at_css("main form input[name='authenticity_token']")["value"]

    expect { submit_reset }.not_to change { user.reload.password_digest }
    expect(response).to have_http_status(:unprocessable_content)
    submit_reset(credentials.merge(authenticity_token: csrf))
    expect(response).to redirect_to(new_session_path)
    expect(user.reload.authenticate(new_password)).to eq(user)
  ensure
    PasswordsController.allow_forgery_protection = prior_protection
  end

  def expect_reset_request_banner
    banner = response.parsed_body.at_css("main #password-reset-request-status[role='status']")
    expect(banner.at_css("h2").text).to eq("Check your email")
    expect(banner.css("p").map(&:text)).to eq([
      "If an account exists for that address, password-reset instructions will be sent when permitted by our security limits.",
      "Check your inbox and spam folder."
    ])
  end

  def expect_first_party_reset_page
    html = response.parsed_body
    resources = html.css("link[href], [src], [srcset], [poster]")
    attributes = resources.flat_map { |node| node.attribute_nodes.select { |attr| %w[ href src srcset poster ].include?(attr.name) } }
    expect(attributes.map(&:value)).to all(match(%r{\A/(?!/)}))
    expect(html.css("link[rel='stylesheet']")).not_to be_empty
    importmap = html.at_css("script[type='importmap']")
    expect(JSON.parse(importmap.text).fetch("imports").values).to all(match(%r{\A/(?!/)}))
    csp = response.headers.fetch("Content-Security-Policy")
    expect(csp).to include("default-src 'self'", "style-src 'self'", "script-src 'self' 'nonce-#{importmap['nonce']}'", "form-action 'self'")
    expect(response.headers["Cache-Control"]).to include("no-store")
    expect(response.headers["Referrer-Policy"]).to eq("same-origin")
  end
end
