class DashboardController < ApplicationController
  # Modal saves reuse this full-page response, including its header and tracked assets.
  layout "application"

  def index
    purchases = Current.user.purchases
    @purchases = purchases.where(status: "active", return_by: Date.current..)
      .or(purchases.where(status: %w[returning shipped_back refund_pending]))
      .includes(:store_policy).order(:return_by, :id)
    @start_tour = !Current.user.tour_seen?
    Current.user.update_column(:tour_seen, true) if @start_tour
    @savings = Current.user.purchases.where(status: "refunded").sum(:price)
  end
end
