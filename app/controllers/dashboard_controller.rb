class DashboardController < ApplicationController
  include DashboardPresentation

  # Modal saves reuse this full-page response, including its header and tracked assets.
  layout "application"

  def index
    load_dashboard
    @start_tour = !Current.user.tour_seen?
    Current.user.update_column(:tour_seen, true) if @start_tour
  end
end
