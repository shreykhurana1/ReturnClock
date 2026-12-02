require "rails_helper"

RSpec.describe PasswordsMailer, type: :mailer do
  let(:user) { User.create!(email_address: "recovery-mail@example.com", password: "Password1!") }

  it "renders the same token as a fragment in both formats, without tracking resources" do
    mail = described_class.reset(user).message
    html = Nokogiri::HTML(mail.html_part.body.decoded)
    link = html.css("a").sole
    url = URI.parse(link["href"])

    expect(mail.subject).to eq("Reset your ReturnClock password")
    expect(mail.to).to eq([ user.email_address ])
    expect(mail.delivery_method).to be_a(Mail::TestMailer)
    expect(link.text).to eq("Choose a new password")
    expect(url.host).to eq("example.com")
    expect(url.path).to eq(edit_passwords_path)
    expect(url.query).to be_nil
    expect(html.css("img, script, iframe")).to be_empty
    expect(mail.text_part.body.decoded).to include(url.to_s, "15 minutes", "can only be used once")
    expect(html.text).to include("15 minutes", "can only be used once")
    token = URI.decode_www_form(url.fragment).to_h.fetch("token")
    expect(User.find_by_password_reset_token(token)).to eq(user)
    expect(ActionMailer::Base.logger).to be_nil
  end

  it "blocks delivery from the mailer itself when the pilot excludes the recipient" do
    allow(Rails.configuration.x).to receive(:password_reset_allowed_recipients).and_return([])
    expect { described_class.reset(user).deliver_now }.not_to change(ActionMailer::Base.deliveries, :count)
  end
end
