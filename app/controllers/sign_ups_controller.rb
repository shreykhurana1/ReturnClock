
class SignUpsController < ApplicationController
  allow_unauthenticated_access only: [ :show, :create ]

  def show
    @user = User.new
  end

  def create
    @user = User.new(sign_up_params)
    @user.tour_seen = false

    if save_user
      create_sample_records(@user)
      start_new_session_for(@user)
      redirect_to dashboard_path, notice: "Account created successfully!"
    else
      render :show, status: :unprocessable_entity
    end
  end

  private

  def save_user
    @user.save
  rescue ActiveRecord::RecordNotUnique
    @user.errors.add(:email_address, :taken)
    false
  end

  def create_sample_records(user)
    policy = user.store_policies.create(store_name: "Sample Store", window_days: 30)
    return unless policy.persisted?

    user.purchases.create(item_name: "Sample purchase", price: 49.99, purchase_date: Date.current - 25,
      status: "active", store_policy: policy, onboarding_sample: true)
    user.purchases.create(item_name: "Sample refunded purchase", price: 29.99, purchase_date: Date.current - 20,
      status: "refunded", store_policy: policy, onboarding_sample: true)
    user.purchases.create(item_name: "Sample kept purchase", price: 39.99, purchase_date: Date.current - 12,
      status: "keeping", store_policy: policy, onboarding_sample: true)
  end

  def sign_up_params
    params.expect(user: [ :email_address, :password, :password_confirmation ])
  end
end
