class ReminderEmailConfirmationsController < ApplicationController
  allow_unauthenticated_access only: %i[ show confirm ]
  secure_email_link_page :show, :confirm
  before_action :protect_confirmation_response, only: %i[ show confirm ]

  def create
    outcome = ReminderEmailConfirmation.request(Current.user, ip: request.remote_ip)
    redirect_to settings_path(anchor: "alerts"),
      notice: ReminderEmailConfirmation.notice(outcome) || "No confirmation is needed.", status: :see_other
  end

  def show
  end

  def confirm
    signed_in = authenticated?
    destination = signed_in ? settings_path(anchor: "alerts") : new_session_path
    if ReminderEmailConfirmation.confirm(request.request_parameters["token"], account: Current.user)
      redirect_to destination, notice: "Your email is confirmed for ReturnClock reminders.", status: :see_other
    else
      redirect_to destination, alert: "This confirmation link is unavailable. Sign in to request a new one.", status: :see_other
    end
  end

  private
    def protect_confirmation_response
      response.headers["Cache-Control"] = "no-store"
      response.headers["Referrer-Policy"] = "same-origin"
    end
end
