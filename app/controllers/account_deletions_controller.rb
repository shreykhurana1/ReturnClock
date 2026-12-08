class AccountDeletionsController < ApplicationController
  before_action :no_store
  rate_limit to: 10, within: 3.minutes, by: -> { Current.user.id }, only: :destroy,
    with: -> { redirect_to settings_account_deletion_path, alert: "Too many deletion attempts. Try again later.", status: :see_other }

  def show
  end

  def destroy
    password = params.expect(user: [ :current_password ])[:current_password]
    user = Current.user
    # Serialize with password changes, password resets, and sign-ins.
    destroyed = user.with_lock do
      return request_authentication unless user.sessions.exists?(Current.session.id)

      user.destroy! if valid_password?(user, password)
    end
    return render_error("Current password is incorrect.", password_error: true) unless destroyed

    reset_session
    cookies.delete(:session_id)
    cookies.delete(PurchaseDraftHandoff::PURCHASE_DRAFT_COOKIE)
    Current.reset
    redirect_to new_session_path, notice: "Your account was deleted.", status: :see_other
  rescue ActiveRecord::RecordNotDestroyed, ActiveRecord::InvalidForeignKey
    render_error("Your account could not be deleted. Please try again.")
  end

  private

  def valid_password?(user, password)
    password.is_a?(String) && password.bytesize <= ActiveModel::SecurePassword::MAX_PASSWORD_LENGTH_ALLOWED &&
      !password.include?("\0") && user.authenticate(password)
  end

  def render_error(message, password_error: false)
    @deletion_error = message
    @password_error = password_error
    render :show, status: :unprocessable_content
  end
end
