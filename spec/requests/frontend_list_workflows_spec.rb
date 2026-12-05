require "rails_helper"

RSpec.describe "Frontend list presentation", type: :request do
  let(:user) { User.create!(email_address: "list@example.com", password: "Password1!") }
  let(:policy) { user.store_policies.create!(store_name: "Campus Store", window_days: 30) }

  before { post session_path, params: { email_address: user.email_address, password: "Password1!" } }

  def purchase(name, status:, days: 1)
    user.purchases.create!(item_name: name, status: status, price: 20, store_policy: policy,
      purchase_date: Date.current - policy.window_days + days)
  end

  it "prioritizes actual deadlines over older refunds while retaining the original dashboard totals" do
    7.times { |i| purchase("Refund #{i}", status: "refund_pending", days: -40 - i) }
    purchase("Due today", status: "active", days: 0)
    purchase("Returning tomorrow", status: "returning")
    get dashboard_path

    html = response.parsed_body
    expect(html.css("#deadline-purchase-list .purchase-card h2").map(&:text)).to eq([ "Due today", "Returning tomorrow" ])
    expect(html.css(".rc-refund-group .purchase-grid .purchase-card").size).to eq(7)
    metric = html.css(".rc-stat").find { |card| card.at_css(".rc-stat-title").text == "Due within 7 days" }
    expect(metric.at_css("strong").text).to eq("1")
    refunded_value = html.css(".rc-stat").find { |card| card.at_css(".rc-stat-title").text == "Value of refunded items" }
    expect(refunded_value.at_css("strong").text).to eq("$0.00")
  end

  it "renders all existing history records and the client pager without changing server filtering" do
    8.times { |i| purchase("Book #{i}", status: "refunded") }
    purchase("Other", status: "keeping")
    get history_path, params: { filter: "refunded", page: 2, q: "book" }
    html = response.parsed_body
    expect(html.css(".purchase-card").size).to eq(9)
    expect(html.at_css("main")["data-rc-purchase-filter-page-size-value"]).to eq("6")
    expect(html.at_css(".rc-pagination button[data-action='rc-purchase-filter#next']")).to be_present
    expect(html.css(".rc-stat strong").map(&:text)).to eq(%w[9 8 1 0])
  end

  it "renders search metadata only for the signed-in user's records" do
    purchase("Notebook", status: "active")
    other = User.create!(email_address: "private-list@example.com", password: "Password1!")
    other_policy = other.store_policies.create!(store_name: "Private Store", window_days: 30)
    other.purchases.create!(item_name: "Private notebook", status: "active", price: 20, store_policy: other_policy, purchase_date: Date.current)

    get dashboard_path
    expect(response.parsed_body.css(".purchase-card").map { |card| card["data-search-text"] }).to eq([ "Notebook Campus Store" ])
    get store_policies_path
    expect(response.parsed_body.css(".rc-policy-card").map { |card| card["data-search-text"] }).to eq([ "Campus Store" ])
  end

  it "keeps the original backend redirect contract even when a return_to parameter is supplied" do
    item = purchase("Refunded book", status: "refunded")
    patch purchase_path(item), params: { purchase: { price: 21 }, return_to: history_path(filter: "refunded", page: 2) }
    expect(response).to redirect_to(history_path)
    patch purchase_path(item), params: { purchase: { price: 22 }, return_to: "https://outside.example/history" }
    expect(response).to redirect_to(history_path)
  end
end
