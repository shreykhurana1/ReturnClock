Rails.application.routes.draw do
  resource :session
  resources :passwords, only: %i[ new create ] do
    get :edit, on: :collection
    patch :reset, action: :update, on: :collection
  end

  root "home#index"
  get "dashboard", to: "dashboard#index"
  get "history", to: "history#index"
  get "coming-soon/add-purchase", to: "coming_soon#add_purchase", as: :coming_soon_add_purchase
  get "settings", to: "settings#show"
  patch "settings", to: "settings#update"
  patch "settings/password", to: "account_passwords#update", as: :settings_password
  get "settings/delete-account", to: "account_deletions#show", as: :settings_account_deletion
  delete "settings/delete-account", to: "account_deletions#destroy"
  post "settings/reminder-email", to: "reminder_email_confirmations#create", as: :request_reminder_email_confirmation
  get "reminder-email/confirm", to: "reminder_email_confirmations#show", as: :reminder_email_confirmation
  post "reminder-email/confirm", to: "reminder_email_confirmations#confirm"
  resource :sign_up, only: [ :show, :create ]
  resources :store_policies, only: [ :index, :new, :create, :edit, :update, :destroy ] do
    match :from_purchase, on: :collection, via: [ :post, :patch ]
  end
  resources :purchases, only: [ :new, :create, :edit, :update, :destroy ] do
    get :confirm_delete, on: :member
  end
end
