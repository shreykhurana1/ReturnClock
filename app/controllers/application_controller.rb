class ApplicationController < ActionController::Base
  include Authentication
  # Only allow modern browsers supporting webp images, web push, badges, import maps, CSS nesting, and CSS :has.
  allow_browser versions: :modern

  # Changes to the importmap will invalidate the etag for HTML responses
  stale_when_importmap_changes

  around_action :use_user_time_zone

  def self.secure_email_link_page(*actions)
    layout "secure_email_link", only: actions
    content_security_policy only: actions do |policy|
      request.content_security_policy_nonce_generator = ->(_) { SecureRandom.base64(16) }
      policy.default_src :self
      policy.script_src :self
      policy.style_src :self
      policy.object_src :none
      policy.base_uri :none
      policy.form_action :self
      policy.frame_ancestors :none
    end
  end

  private
    # Dates such as "today" and "days left" follow the signed-in user's time zone.
    def use_user_time_zone(&block)
      Time.use_zone(Current.user&.time_zone || Time.zone.name, &block)
    end
end
