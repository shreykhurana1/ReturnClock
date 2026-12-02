require "rails_helper"

RSpec.describe "Concurrent password resets", type: :request do
  # Both requests must see the same committed account on separate connections.
  self.use_transactional_tests = false

  it "enforces the shared budget across simultaneous cache clients on a fresh window" do
    namespace = "recovery-concurrency-#{SecureRandom.hex(8)}"
    allow(Rails).to receive(:cache) { SolidCache::Store.new(namespace: namespace) }
    allow(PasswordResetJob).to receive(:enqueue).and_return(true)
    ready = Queue.new
    start = Queue.new
    threads = []

    travel_to Time.utc(2026, 12, 1, 12) do
      threads = Array.new(7) do |index|
        Thread.new do
          ready << true
          start.pop
          PasswordResetJob.request("concurrent-#{index}@example.com")
        end
      end

      Timeout.timeout(10) { threads.size.times { ready.pop } }
      threads.size.times { start << true }
      expect(Timeout.timeout(10) { threads.map(&:value) }).to contain_exactly(true, true, true, true, true, nil, nil)
      expect(PasswordResetJob).to have_received(:enqueue).exactly(5).times
    end
  ensure
    threads&.each do |thread|
      start << true
      thread.join(10)
    end
    prefix = "#{namespace}:"
    SolidCache::Entry.where("substring(key from 1 for ?) = convert_to(?, 'UTF8')", prefix.bytesize, prefix).delete_all
  end

  it "allows only one request to use a token when both arrive before the update" do
    user = User.create!(email_address: "concurrent-reset@example.com", password: "Password1!")
    user.sessions.create!
    token = user.password_reset_token
    ready = Queue.new
    threads = []
    route = reset_passwords_path

    allow(User).to receive(:find_by_password_reset_token).and_wrap_original do |lookup, value|
      result = lookup.call(value)
      if result && !Thread.current[:password_reset_checked]
        Thread.current[:password_reset_checked] = true
        ready << true
      end
      result
    end

    user.with_lock do
      threads = [ "FirstReset1!", "SecondReset2!" ].map do |password|
        Thread.new do
          client = ActionDispatch::Integration::Session.new(Rails.application)
          client.patch(route, params: { token: token, password: password, password_confirmation: password })
          [ password, URI.parse(client.response.location).path ]
        end
      end
      Timeout.timeout(10) { 2.times { ready.pop } }
    end

    outcomes = Timeout.timeout(10) { threads.map(&:value) }
    expect(outcomes.map(&:last)).to contain_exactly(new_session_path, new_password_path)
    winning_password = outcomes.find { |_, path| path == new_session_path }.first
    expect(user.reload.authenticate(winning_password)).to eq(user)
    expect(user.sessions).to be_empty
  ensure
    threads&.each { |thread| thread.join(10) }
    user&.destroy!
  end

  it "rejects a concurrent login whose old credentials were verified before the reset" do
    user = User.create!(email_address: "concurrent-login@example.com", password: "Password1!")
    token = user.password_reset_token
    verified = Queue.new
    resume_login = Queue.new
    login_route = session_path
    allow(User).to receive(:authenticate_by).and_wrap_original do |authenticate, **credentials|
      result = authenticate.call(**credentials)
      verified << result&.id
      Timeout.timeout(10) { resume_login.pop }
      result
    end

    attempt = Thread.new do
      client = ActionDispatch::Integration::Session.new(Rails.application)
      client.post(login_route, params: { email_address: user.email_address, password: "Password1!" })
      URI.parse(client.response.location).path
    end
    expect(Timeout.timeout(10) { verified.pop }).to eq(user.id)
    patch reset_passwords_path, params: { token: token, password: "Different2!", password_confirmation: "Different2!" }
    expect(response).to redirect_to(new_session_path)

    resume_login << true
    expect(Timeout.timeout(10) { attempt.value }).to eq(new_session_path)
    expect(user.sessions).to be_empty
    expect(user.reload.authenticate("Different2!")).to eq(user)
  ensure
    resume_login&.push(true)
    attempt&.join(10)
    user&.destroy!
  end
end
