require "rails_helper"

RSpec.describe "Purchase page empty states", type: :request do
  it "shows the first-purchase prompt and zero totals on both pages after signup" do
    post sign_up_path, params: { user: { email_address: "new-shopper@example.com",
      password: "Password1!", password_confirmation: "Password1!" } }
    expect(response).to redirect_to(dashboard_path)
    new_shopper = User.find_by!(email_address: "new-shopper@example.com")
    new_shopper.purchases.destroy_all
    new_shopper.store_policies.destroy_all

    pages = {
      dashboard_path => [ "No purchases yet.", "Add your first purchase to start tracking return deadlines.", [ "0", "0", "$0.00", "$0.00" ] ],
      history_path => [ "No history yet.", "Completed returns and refunds will appear here.", %w[0 0 0 0] ]
    }
    expect do
      pages.each do |path, (heading, detail, totals)|
        get path
        html = response.parsed_body
        expect(html.css(".purchase-card")).to be_empty
        expect(html.at_css(".rc-empty h3").text).to eq(heading)
        expect(html.at_css(".rc-empty p").text).to eq(detail)
        expect(html.css(".rc-stat strong").map(&:text)).to eq(totals)
        if path == dashboard_path
          expect(html.at_css("main a[href='#{new_purchase_path}']").text).to eq("Add Purchase")
          expect(html.at_css(".rc-empty a").text).to eq("Add your first purchase")
        end
      end
    end.not_to change { [ Purchase.count, StorePolicy.count ] }
  end

  it "counts only the real purchase and keeps the other page empty" do
    user = User.create!(email_address: "shopper@example.com", password: "Password1!")
    policy = user.store_policies.create!(store_name: "My Store", window_days: 30)
    purchase = user.purchases.create!(store_policy: policy, item_name: "My purchase", price: 10, purchase_date: Date.current)
    post session_path, params: { email_address: user.email_address, password: "Password1!" }

    get dashboard_path
    expect(response.parsed_body.css(".purchase-card h2").map(&:text)).to eq([ purchase.item_name ])
    expect(response.parsed_body.css(".rc-stat strong").map(&:text)).to eq([ "1", "0", "$10.00", "$0.00" ])
    get history_path
    expect(response.parsed_body.css(".purchase-card")).to be_empty
    expect(response.parsed_body.css(".rc-stat strong").map(&:text)).to eq(%w[0 0 0 0])

    purchase.update!(status: "refunded")
    get dashboard_path
    expect(response.parsed_body.at_css(".rc-empty h3").text).to eq("No actionable purchases yet.")
    get history_path
    expect(response.parsed_body.css(".purchase-card h2").map(&:text)).to eq([ purchase.item_name ])
    expect(response.parsed_body.css(".rc-stat strong").map(&:text)).to eq(%w[1 1 0 0])
  end

  it "keeps the empty states in English with a former language parameter" do
    user = User.create!(email_address: "shopper@example.com", password: "Password1!")
    post session_path, params: { email_address: user.email_address, password: "Password1!" }

    { dashboard_path => "No purchases yet.", history_path => "No history yet." }.each do |path, heading|
      get path, params: { lang: "zh" }
      html = response.parsed_body
      expect(html.at_css(".rc-empty h3").text).to eq(heading)
      expect(html.css(".rc-language-switch")).to be_empty
      expect(html.at_css("main").text).not_to match(/\p{Han}/)
    end
  end
end
