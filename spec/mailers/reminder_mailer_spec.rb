require "rails_helper"

RSpec.describe ReminderMailer, type: :mailer do
  let(:user) { User.create!(email_address: "someone@example.com", password: "Password1!") }
  let(:policy) { user.store_policies.create!(store_name: "Target", window_days: 30) }
  let(:purchase) do
    user.purchases.create!(store_policy: policy, item_name: "Jacket", price: 20, purchase_date: Date.new(2026, 11, 30))
  end
  let(:mail) { described_class.return_deadline(purchase) }

  it "is addressed to the owner with the item, store and deadline in the subject" do
    expect(mail.to).to eq([ "someone@example.com" ])
    expect(mail.subject).to eq("Return Jacket to Target by Dec 30, 2026")
  end

  it "includes the exact deadline, status guidance and reminder settings in both formats" do
    text = mail.text_part.body.decoded
    html = Nokogiri::HTML(mail.html_part.body.decoded)
    settings_link = settings_url(anchor: "alerts")
    [ text, html.text ].each do |body|
      expect(body).to include("Return Jacket to Target by Dec 30, 2026.", "View your purchases", "Account Settings",
        "After you return the item or decide to keep it, you can update its status", "you opted into return reminders")
    end
    expect(text).to include(dashboard_url, settings_link)
    expect(html.css("a").to_h { |link| [ link.text, link["href"] ] }).to eq(
      "View your purchases" => dashboard_url, "Account Settings" => settings_link
    )
  end

  it "escapes markup in the item name" do
    purchase.update!(item_name: "<script>alert(1)</script>")
    html = described_class.return_deadline(purchase).html_part.body.to_s
    expect(html).not_to include("<script>")
    expect(html).to include("&lt;script&gt;")
  end
end
