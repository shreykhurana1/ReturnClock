require "rails_helper"

RSpec.describe "Concurrent password resets", type: :request do
  # Both requests must see the same committed account on separate connections.
  self.use_transactional_tests = false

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
end
