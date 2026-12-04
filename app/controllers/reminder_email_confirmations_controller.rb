class ReminderEmailConfirmationsController < ApplicationController
  allow_unauthenticated_access only: %i[ show confirm ]
  secure_email_link_page :show, :confirm
  before_action :protect_confirmation_response, only: %i[ show confirm ]

  def create
    outcome = ReminderEmailConfirmation.request(Current.user, ip: request.remote_ip)
    feedback = %i[paused unavailable].include?(outcome) ? :deadline_alerts_error : :deadline_alerts_notice
    flash[feedback] = ReminderEmailConfirmation.notice(outcome) || "No confirmation is needed."
    redirect_to settings_path(section: "alerts", anchor: "alerts"), status: :see_other
  end

  def show
  end

  def confirm
    signed_in = authenticated?
    destination = signed_in ? settings_path(section: "alerts", anchor: "alerts") : new_session_path
    if ReminderEmailConfirmation.confirm(request.request_parameters["token"], account: Current.user)
      flash[signed_in ? :deadline_alerts_notice : :notice] = "Your email is confirmed for ReturnClock reminders."
    else
      flash[signed_in ? :deadline_alerts_error : :alert] = "This confirmation link is unavailable. Sign in to request a new one."
    end
    redirect_to destination, status: :see_other
  end

  private
    def protect_confirmation_response
      response.headers["Cache-Control"] = "no-store"
      response.headers["Referrer-Policy"] = "same-origin"
    end
end
