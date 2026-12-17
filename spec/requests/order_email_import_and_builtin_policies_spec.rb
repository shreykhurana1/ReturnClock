require "rails_helper"

RSpec.describe "Order email import and built-in store policies", type: :request do
  let(:user) { User.create!(email_address: "email-import@example.com", password: "Password1!") }
  let(:other_user) { User.create!(email_address: "other-import@example.com", password: "Password1!") }

  around do |example|
    travel_to(Time.zone.local(2026, 11, 9, 12)) { example.run }
  end

  def sign_in
    post session_path, params: { email_address: user.email_address, password: "Password1!" }
  end

  context "when signed in" do
    before { sign_in }

    it "renders the order email import contract for a new purchase with owned policies only" do
      policy = user.store_policies.create!(store_name: "Campus Store", window_days: 30)
      other_user.store_policies.create!(store_name: "Private Store", window_days: 14)

      get new_purchase_path

      expect(response).to have_http_status(:ok)
      html = response.parsed_body
      section = html.at_css("section.rc-email-import")
      expect(section).to be_present
      expect(section["data-controller"].split).to include("rc-email-import")
      expect(section["data-rc-email-import-user-value"]).to eq(user.id.to_s)
      expect(section["data-rc-email-import-external-model-value"]).to be_nil
      expect(JSON.parse(section["data-rc-email-import-policies-value"])).to eq([
        { "id" => policy.id, "store_name" => "Campus Store", "window_days" => 30, "label" => policy.label }
      ])
      expect(section.at_css("#rc-email-import-text")).to be_present
      expect(section.at_css("button[data-action='rc-email-import#extract']").text).to include("Extract details")
      expect(section.text).to include("Parsing happens only in your browser")

      form = html.at_css("form.rc-purchase-form")
      expect(form["data-controller"].split).to include("rc-policy-picker", "rc-purchase-feedback", "rc-unsaved-form")
      expect(form["data-rc-policy-picker-create-url-value"]).to eq(store_policies_path)
    end

    it "embeds an empty owned policy list when the account has no store policies yet" do
      get new_purchase_path

      section = response.parsed_body.at_css("section.rc-email-import")
      expect(section).to be_present
      expect(JSON.parse(section["data-rc-email-import-policies-value"])).to eq([])
      expect(response.parsed_body.at_css("input[type='submit'][disabled]")).to be_present
    end

    it "does not render the order email import on edit or sample purchase forms" do
      policy = user.store_policies.create!(store_name: "Campus Store", window_days: 30)
      purchase = user.purchases.create!(store_policy: policy, item_name: "Textbook", price: 20, purchase_date: Date.new(2026, 11, 1))

      get edit_purchase_path(purchase)
      expect(response.parsed_body.at_css(".rc-email-import")).to be_nil

      get new_purchase_path(sample: "Wireless Headphones")
      expect(response.parsed_body.at_css(".rc-email-import")).to be_nil
    end

    it "preserves multi-item fields and selects the new policy through Create Store Policy handoff" do
      existing = user.store_policies.create!(store_name: "Campus Store", window_days: 30)

      get new_purchase_path
      button = response.parsed_body.at_css("button[formaction='#{from_purchase_store_policies_path}']")
      expect(button["formnovalidate"]).to be_present
      expect(button["data-turbo-frame"]).to eq("purchase_editor")

      post from_purchase_store_policies_path, params: { purchase: {
        item_name: "First Item; Second Item",
        price: "3.25",
        purchase_date: "2026-11-08",
        status: "active",
        store_policy_id: existing.id
      } }
      expect(response).to have_http_status(:ok)
      draft = response.parsed_body.at_css("form[action='#{store_policies_path}'] input[name='draft']")["value"]
      expect(draft).to be_present

      expect do
        post store_policies_path, params: { origin: "purchase", draft: draft, store_policy: { store_name: "Book Shop", window_days: 14 } }
      end.to change(user.store_policies, :count).by(1)
      new_policy = user.store_policies.find_by!(store_name: "Book Shop")
      expect(response).to redirect_to(new_purchase_path(store_policy_id: new_policy.id, draft: draft))

      follow_redirect!
      html = response.parsed_body
      expect(html.at_css("input[name='purchase[item_name]']")["value"]).to eq("First Item; Second Item")
      expect(html.at_css("input[name='purchase[price]']")["value"]).to eq("3.25")
      expect(html.at_css("input[name='purchase[purchase_date]']")["value"]).to eq("2026-11-08")
      selected = html.at_css("select[name='purchase[store_policy_id]'] option[selected]")
      expect(selected["value"]).to eq(new_policy.id.to_s)
      expect(selected.text).to eq(new_policy.label)
      expect(selected["data-window-days"]).to eq("14")
      expect(html.at_css(".rc-email-import")).to be_present
      expect(user.purchases).to be_empty
    end

    it "lists owned policy labels and return-window data on the new purchase form" do
      existing = user.store_policies.create!(store_name: "Campus Store", window_days: 30)
      user.store_policies.create!(store_name: "Book Shop", window_days: 14)

      get new_purchase_path

      html = response.parsed_body
      policies = JSON.parse(html.at_css(".rc-email-import")["data-rc-email-import-policies-value"])
      expect(policies.map { |policy| [ policy["store_name"], policy["window_days"] ] }).to contain_exactly(
        [ "Campus Store", 30 ],
        [ "Book Shop", 14 ]
      )
      option = html.at_css("select[name='purchase[store_policy_id]'] option[value='#{existing.id}']")
      expect(option["data-window-days"]).to eq("30")
      expect(option.text).to eq(existing.label)
    end

    it "shows built-in templates on Store Policies page and hides saved stores, including 'The Home Depot'" do
      user.store_policies.create!(store_name: "Amazon", window_days: 30)
      user.store_policies.create!(store_name: "The Home Depot", window_days: 90)
      other_user.store_policies.create!(store_name: "Target", window_days: 90)

      expect do
        get store_policies_path
        expect(response).to have_http_status(:ok)
      end.not_to change(StorePolicy, :count)

      html = response.parsed_body
      cards = html.css(".rc-template-card")
      expect(cards.find { |card| card["data-store-name"] == "Amazon" && card["data-window-days"] == "30" }).to be_nil
      expect(cards.find { |card| card["data-store-name"] == "Home Depot" && card["data-window-days"] == "90" }).to be_nil
      target_card = cards.find { |card| card["data-store-name"] == "Target" && card["data-window-days"] == "90" }
      expect(target_card).to be_present
      expect(target_card.at_css("button[data-action='rc-policy-template#editTemplate']")).to be_present
      expect(target_card.at_css("button[data-action='rc-policy-template#deleteTemplate']")).to be_present

      main = html.at_css("main.rc-store-policies")
      expect(main["data-controller"].split).to include("rc-policy-template", "rc-purchase-filter")
      expect(main["data-rc-policy-template-edit-url-template-value"]).to eq(edit_store_policy_path("__ID__"))
      expect(JSON.parse(main["data-rc-policy-template-existing-value"])).to contain_exactly(
        [ "Amazon", 30 ],
        [ "The Home Depot", 90 ]
      )
    end

    it "creates a built-in template policy as a private record through the normal endpoint" do
      expect do
        post store_policies_path, params: { store_policy: { store_name: "Lowe's", window_days: 90 } }
      end.to change(user.store_policies, :count).by(1)
      expect(other_user.store_policies).to be_empty
      expect(response).to redirect_to(store_policies_path)
      policy = user.store_policies.sole
      expect(policy).to have_attributes(store_name: "Lowe's", window_days: 90)

      follow_redirect!
      cards = response.parsed_body.css(".rc-template-card")
      expect(cards.find { |card| card["data-store-name"] == "Lowe's" && card["data-window-days"] == "90" }).to be_nil
    end

    it "rejects a duplicate built-in policy without creating another record" do
      user.store_policies.create!(store_name: "Amazon", window_days: 30)

      expect do
        post store_policies_path, params: { store_policy: { store_name: "amazon", window_days: 30 } }
      end.not_to change(StorePolicy, :count)

      expect(response).to have_http_status(:unprocessable_content)
      expect(response.parsed_body.at_css("[role='alert']").text).to include("Store name already has a policy with that return window")
    end

    it "wires the dashboard built-in policy seeding controller for the signed-in account" do
      get dashboard_path

      main = response.parsed_body.at_css("main#dashboard")
      expect(main["data-controller"].split).to include("rc-signup-builtins")
      expect(main["data-rc-signup-builtins-user-value"]).to eq(user.id.to_s)
      expect(main["data-rc-signup-builtins-create-url-value"]).to eq(store_policies_path)
    end
  end
end
