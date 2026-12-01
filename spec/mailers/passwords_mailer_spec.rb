require "rails_helper"

RSpec.describe PasswordsMailer, type: :mailer do
  let(:user) { User.create!(email_address: "pilot@example.com", password: "Password1!") }

  it "sends matching plain-text and HTML links without Mailgun tracking" do
    message = described_class.reset(user).message
    html = Nokogiri::HTML(message.html_part.body.decoded)
    href = html.at_css("a")["href"]
    url = URI.parse(href)

    expect(message.to).to eq([ user.email_address ])
    expect(message.from).to eq([ "from@example.com" ])
    expect(message.subject).to eq("Reset your ReturnClock password")
    expect(message.delivery_method).to be_a(Mail::TestMailer)
    expect(url.host).to eq("example.com")
    expect(url.path).to eq(edit_passwords_path)
    expect(url.query).to be_nil
    token = URI.decode_www_form(url.fragment).to_h.fetch("token")
    expect(User.find_by_password_reset_token(token)).to eq(user)
    expect(message.text_part.body.decoded).to include(href, "15 minutes", "If you did not request this")
    expect(html.text).to include("15 minutes", "If you did not request this")
    %w[X-Mailgun-Track X-Mailgun-Track-Clicks X-Mailgun-Track-Opens].each do |header|
      expect(message[header].value).to eq("no")
    end
    expect(message["X-Mailgun-Require-TLS"].value).to eq("yes")
    expect(described_class.logger).to be_nil
  end

  it "blocks direct delivery to recipients outside the pilot" do
    allow(Rails.configuration.x).to receive(:password_reset_allowed_recipients).and_return([])

    expect { described_class.reset(user).deliver_now }.not_to change(ActionMailer::Base.deliveries, :count)
  end
end
