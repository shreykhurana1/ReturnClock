class PasswordsController < ApplicationController
  allow_unauthenticated_access
  layout "password_reset", only: %i[ edit update ]
  prepend_before_action :prepare_password_reset_response
  content_security_policy only: %i[ edit update ] do |policy|
    request.content_security_policy_nonce_generator = ->(_) { SecureRandom.base64(16) }
    policy.default_src :self
    policy.script_src :self
    policy.style_src :self
    policy.object_src :none
    policy.base_uri :none
    policy.form_action :self
    policy.frame_ancestors :none
  end
  rate_limit to: 10, within: 3.minutes, name: "request", only: :create,
    with: -> { redirect_to new_password_path, alert: "Please wait before requesting another link.", status: :see_other }
  rate_limit to: 10, within: 3.minutes, name: "reset", only: :update,
    with: -> { redirect_to new_password_path, alert: "Please wait before trying again.", status: :see_other }

  def new
  end

  def create
    email = User.normalize_value_for(:email_address, params[:email_address].to_s)
    if email.bytesize <= 254 && URI::MailTo::EMAIL_REGEXP.match?(email)
      PasswordResetJob.request(email)
    end

    redirect_to new_session_path, notice: "If this address can receive a password reset email, instructions will be sent.",
      status: :see_other
  end

  def edit
  end

  def update
    body = request.request_parameters
    @reset_token = body["token"]
    @user = find_reset_user if @reset_token.is_a?(String) && @reset_token.present?
    return invalid_reset_link unless @user

    changed = @user.with_lock do
      # Read the latest digest after acquiring the lock, bypassing Rails' query cache.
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
    notify_password_changed
    redirect_to new_session_path, notice: "Password has been reset. Please sign in.", status: :see_other
  rescue ActiveRecord::RecordNotFound
    invalid_reset_link
  end

  private

  def prepare_password_reset_response
    response.headers["Cache-Control"] = "no-store"
    response.headers["Referrer-Policy"] = "same-origin"
    head :not_found unless Rails.configuration.x.password_resets_enabled
  end

  def find_reset_user
    user = User.find_by_password_reset_token(@reset_token)
    user if user && PasswordsMailer.allowed_for?(user.email_address)
  end

  def invalid_reset_link
    redirect_to new_password_path, alert: "This password reset link is invalid or has expired.", status: :see_other
  end

  def notify_password_changed
    PasswordResetJob.enqueue(@user.email_address, completed: true)
  rescue StandardError => error
    Rails.logger.warn("Password recovery completion notice could not be queued (#{error.class.name})")
  end

  def save_password(password, confirmation)
    @user.errors.add(:password, "is required") unless password.is_a?(String) && password.present?
    unless confirmation.is_a?(String) && confirmation.present?
      @user.errors.add(:password_confirmation, "is required")
    end
    return false if @user.errors.any?

    if password.bytesize > ActiveModel::SecurePassword::MAX_PASSWORD_LENGTH_ALLOWED
      @user.errors.add(:password, "is too long. Choose a shorter password.")
    elsif password.include?("\0")
      @user.errors.add(:password, "contains an unsupported character.")
    elsif password != confirmation
      @user.errors.add(:password_confirmation, "must match the new password.")
    elsif @user.authenticate(password)
      @user.errors.add(:password, "must be different from your current password.")
    end
    return false if @user.errors.any?

    @user.update(password: password, password_confirmation: confirmation)
  end
end
