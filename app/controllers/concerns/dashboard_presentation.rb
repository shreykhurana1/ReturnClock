module DashboardPresentation
  private

  def load_dashboard
    purchases = Current.user.purchases
    @purchases = purchases.where(status: "active", return_by: Date.current..)
      .or(purchases.where(status: %w[returning shipped_back refund_pending]))
      .includes(:store_policy).order(:return_by, :id)
    @refunded_purchase_value = purchases.genuine.where(status: "refunded").sum(:price)
  end
end
