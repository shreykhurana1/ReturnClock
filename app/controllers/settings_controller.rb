class SettingsController < ApplicationController
  def show
  end

  def update
    if Current.user.update(params.expect(user: [ :reminder_days_before, :time_zone, :email_reminders_opted_in ]))
      notices = [ "Settings updated." ]
      if Current.user.saved_change_to_email_reminders_opted_in? && Current.user.email_reminders_opted_in?
        outcome = ReminderEmailConfirmation.request(Current.user, ip: request.remote_ip)
        message = ReminderEmailConfirmation.notice(outcome)
        if %i[paused unavailable].include?(outcome)
          flash[:deadline_alerts_error] = message
        elsif message
          notices << message
        end
      end
      flash[:deadline_alerts_notice] = notices
      redirect_to settings_path(section: "alerts", anchor: "alerts"), status: :see_other
    else
      @deadline_alerts_invalid = true
      render :show, status: :unprocessable_entity
    end
  end
end
