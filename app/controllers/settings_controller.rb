class SettingsController < ApplicationController
  def show
  end

  def update
    if Current.user.update(params.expect(user: [ :reminder_days_before, :time_zone, :email_reminders_opted_in ]))
      notice = "Settings updated."
      if Current.user.saved_change_to_email_reminders_opted_in? && Current.user.email_reminders_opted_in?
        outcome = ReminderEmailConfirmation.request(Current.user, ip: request.remote_ip)
        notice = "#{notice} #{ReminderEmailConfirmation.notice(outcome)}".strip
      end
      redirect_to settings_path, notice: notice, status: :see_other
    else
      render :show, status: :unprocessable_entity
    end
  end
end
