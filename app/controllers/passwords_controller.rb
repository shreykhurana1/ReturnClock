class PasswordsController < ApplicationController
  allow_unauthenticated_access
  prepend_before_action :prepare_password_reset_response
  rate_limit to: 10, within: 3.minutes, name: "request", only: :create,
    with: -> { redirect_to new_password_path, alert: "Try again later.", status: :see_other }
  rate_limit to: 10, within: 3.minutes, name: "reset", only: :update,
    with: -> { redirect_to new_password_path, alert: "Too many reset attempts. Try again later.", status: :see_other }

  def new
  end

  def create
    email = User.normalize_value_for(:email_address, params[:email_address].to_s)
    if email.bytesize <= 254 && URI::MailTo::EMAIL_REGEXP.match?(email)
      PasswordResetJob.perform_later(email)
    end

    redirect_to new_session_path, notice: "If this address can receive a password reset email, instructions will be sent.",
      status: :see_other
  end

  def edit
  end

  def update
    body = request.request_parameters
    @reset_token = body["token"]
    @user = find_reset_user if @reset_token.is_a?(String)
    return invalid_reset_link unless @user

    changed = @user.with_lock do
      # A competing reset may have changed the digest while this request waited for the lock.
      return invalid_reset_link unless User.uncached { find_reset_user }

      if save_password(body["password"], body["password_confirmation"])
        @user.sessions.destroy_all
        true
      end
    end

    unless changed
      @user.errors.add(:base, "Your password could not be reset. Please try again.") if @user.errors.empty?
      return render :edit, status: :unprocessable_content
    end

    reset_session
    cookies.delete(:session_id)
    Current.reset
    redirect_to new_session_path, notice: "Password has been reset. Please sign in.", status: :see_other
  end

  private
    def prepare_password_reset_response
      response.headers["Cache-Control"] = "no-store"
      response.headers["Referrer-Policy"] = "no-referrer"
      head :not_found unless Rails.configuration.x.password_resets_enabled
    end

    def find_reset_user
      user = User.find_by_password_reset_token(@reset_token)
      user if user && PasswordsMailer.recipient_allowed?(user.email_address)
    end

    def invalid_reset_link
      redirect_to new_password_path, alert: "This password reset link is invalid or has expired.", status: :see_other
    end

    def save_password(password, confirmation)
      @user.errors.add(:password, "is required") unless password.is_a?(String) && password.present?
      unless confirmation.is_a?(String) && confirmation.present?
        @user.errors.add(:password_confirmation, "is required")
      end
      return false if @user.errors.any?

      if password.bytesize > ActiveModel::SecurePassword::MAX_PASSWORD_LENGTH_ALLOWED
        @user.errors.add(:password, "is too long. Choose a shorter password.")
      elsif password != confirmation
        @user.errors.add(:password_confirmation, "must match the new password.")
      elsif @user.authenticate(password)
        @user.errors.add(:password, "must be different from your current password.")
      end
      return false if @user.errors.any?

      @user.update(password: password, password_confirmation: confirmation)
    end
end
