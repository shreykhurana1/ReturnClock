require "rails_helper"

RSpec.describe "Card quick actions and dashboard totals", type: :request do
  let(:user) { User.create!(email_address: "student@example.com", password: "Password1!") }
  let(:policy) { user.store_policies.create!(store_name: "Campus Store", window_days: 30) }

  before { post session_path, params: { email_address: user.email_address, password: "Password1!" } }

  def add_purchase(status: "active", price: 20, **attributes)
    user.purchases.create!({ store_policy: policy, item_name: "Item #{status}", price: price, purchase_date: Date.current - 5, status: status }.merge(attributes))
  end

  def quick_labels(card)
    card.css("form.rc-quick-action button, form.rc-quick-action input[type='submit']").map { |node| node.text.presence || node["value"] }
  end

  { "active" => [ "Keep it", "Return it" ], "returning" => [ "Sent it back" ], "shipped_back" => [ "Refund received" ],
    "refund_pending" => [ "Refund received" ] }.each do |status, labels|
    it "offers #{labels.to_sentence} on a #{status} purchase" do
      add_purchase(status: status)
      get dashboard_path
      expect(quick_labels(response.parsed_body.at_css(".purchase-card"))).to eq(labels)
    end
  end

  it "offers no quick action once a purchase is decided or overdue" do
    kept = add_purchase(status: "keeping")
    overdue = add_purchase(status: "active", item_name: "Overdue", purchase_date: Date.current - 40)
    get history_path
    cards = response.parsed_body.css(".purchase-card")
    expect(cards.map { |card| card["id"] }).to contain_exactly("purchase_#{kept.id}", "purchase_#{overdue.id}")
    expect(cards.map { |card| quick_labels(card) }).to all(be_empty)
  end

  it "explains why an expired card still has Active as its saved status" do
    purchase = add_purchase(purchase_date: Date.current - 40)
    get history_path
    card = response.parsed_body.at_css("#purchase_#{purchase.id}")
    expect(card.at_css(".rc-chip").text).to eq("Expired")
    saved_status = card.at_css(".rc-saved-status")
    expect(saved_status.text.squish).to eq("Saved status Active Expired means the deadline passed. The saved status is still Active.")
    expect(card.at_css("select")["aria-describedby"]).to eq(saved_status["id"])
    expect(card.at_css("select option[selected]")["value"]).to eq("active")
    expect(card.css("select option").map { |option| option["value"] }).to eq(Purchase::STATUSES)
  end

  it "changes the status in one click and records the dates" do
    purchase = add_purchase(status: "returning")
    patch purchase_path(purchase), params: { purchase: { status: "shipped_back" }, quick: 1 }
    expect(response).to redirect_to(dashboard_path)
    expect(purchase.reload).to have_attributes(status: "shipped_back", returned_at: Date.current)

    get dashboard_path
    expect(response.parsed_body.at_css(".rc-outcome").text).to include("Shipped back on")

    patch purchase_path(purchase), params: { purchase: { status: "refunded" }, quick: 1 }
    expect(response).to redirect_to(history_path)
    expect(purchase.reload.refunded_at).to eq(Date.current)
    get history_path
    expect(response.parsed_body.at_css(".rc-outcome").text).to include("Refunded on")
  end

  it "returns to the page with the reason when a quick change is rejected" do
    purchase = add_purchase
    patch purchase_path(purchase), params: { purchase: { status: "bogus" }, quick: 1 }
    expect(response).to redirect_to(dashboard_path)
    expect(purchase.reload.status).to eq("active")
    follow_redirect!
    expect(response.parsed_body.at_css("[role='alert']").text).to include("Status is not included in the list")
  end

  it "replaces the dashboard after a Turbo refund action and shows the purchase in History" do
    purchase = add_purchase(status: "refund_pending", price: 37.25)
    active = add_purchase

    patch purchase_path(purchase), params: { purchase: { status: "refunded" }, quick: 1 },
      headers: { "Accept" => Mime[:turbo_stream].to_s }

    expect(response).to have_http_status(:ok)
    expect(response.media_type).to eq(Mime[:turbo_stream].to_s)
    stream = Nokogiri::HTML.fragment(response.body).at_css("turbo-stream[action='replace'][target='dashboard']")
    dashboard = stream.at_css("template main#dashboard")
    expect(dashboard.css(".purchase-card").map { |card| card["id"] }).to eq([ "purchase_#{active.id}" ])
    expect(dashboard.at_css("#quick-action-status").text).to include("Marked as refunded")
    totals = dashboard.css(".rc-stat").to_h { |stat| [ stat.at_css(".rc-stat-title").text, stat.at_css("strong").text ] }
    expect(totals).to include("Money at risk" => "$20.00", "Value of refunded items" => "$37.25")
    expect(purchase.reload).to have_attributes(status: "refunded", refunded_at: Date.current)

    get history_path
    card = response.parsed_body.at_css("#purchase_#{purchase.id}")
    expect(card.at_css(".rc-chip").text).to eq("Refunded")
  end

  it "shows money at risk for active and returning purchases only" do
    add_purchase(status: "active", price: 20)
    add_purchase(status: "returning", price: 30)
    add_purchase(status: "shipped_back", price: 81)
    get dashboard_path
    totals = response.parsed_body.css(".rc-stat").to_h { |stat| [ stat.at_css(".rc-stat-title").text, stat.at_css("strong").text ] }
    expect(totals).to include("Money at risk" => "$50.00", "Value of refunded items" => "$0.00")
    expect(totals).not_to have_key("Tracked purchase value")
  end

  it "totals the signed-in user's original refunded purchase prices, excluding examples" do
    add_purchase(status: "refunded", price: 23.45)
    add_purchase(status: "refunded", price: 12.55, item_name: "Refunded book")
    add_purchase(status: "refunded", price: 29.99, onboarding_sample: true)
    add_purchase(status: "keeping", price: 30)
    other = User.create!(email_address: "private-refund@example.test", password: "Password1!")
    other_policy = other.store_policies.create!(store_name: "Campus Store", window_days: 30)
    other.purchases.create!(store_policy: other_policy, status: "refunded", price: 90, purchase_date: Date.current, item_name: "Private refund")

    get dashboard_path
    refunded_value = response.parsed_body.css(".rc-stat").find { |stat| stat.at_css(".rc-stat-title").text == "Value of refunded items" }
    expect(refunded_value.at_css("strong").text).to eq("$36.00")
    expect(refunded_value.at_css(".rc-stat-detail").text).to include("Original purchase prices", "excluding examples", "Refund amounts are not verified.")
  end

  it "describes overdue returns included in Money at risk without changing classification" do
    add_purchase(status: "returning", price: 30, purchase_date: Date.current - 40)
    get dashboard_path
    metric = response.parsed_body.css(".rc-stat").find { |stat| stat.text.include?("Money at risk") }
    expect(metric.at_css("strong").text).to eq("$30.00")
    expect(metric.text).to include("including overdue returns")
  end
end
