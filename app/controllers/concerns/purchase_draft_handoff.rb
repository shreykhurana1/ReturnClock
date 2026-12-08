module PurchaseDraftHandoff
  extend ActiveSupport::Concern

  PURCHASE_DRAFT_FIELDS = %w[item_name price purchase_date status store_policy_id].freeze
  PURCHASE_DRAFT_COOKIE = :returnclock_purchase_draft

  private

  def save_purchase_draft(purchase: nil)
    attributes = params.expect(purchase: PURCHASE_DRAFT_FIELDS).to_h
    # Keep the encrypted draft cookie comfortably below its size limit.
    raise ActionController::BadRequest, "Purchase draft is too large" if attributes.to_json.bytesize > 1800

    token = SecureRandom.hex(16)
    expires_at = 30.minutes.from_now
    draft = {
      "token" => token, "session_id" => Current.session.id,
      "expires_at" => expires_at.to_i, "attributes" => attributes,
      "purchase_id" => purchase&.id
    }
    # Concurrent requests can rewrite the Rails session cookie with an older snapshot.
    cookies.encrypted[PURCHASE_DRAFT_COOKIE] = { value: draft, expires: expires_at, httponly: true, same_site: :lax }
    session.delete(:purchase_draft)
    token
  end

  def current_purchase_draft
    return unless params[:draft].is_a?(String)

    # Existing drafts can finish during the transition from the Rails session cookie.
    draft = cookies.encrypted[PURCHASE_DRAFT_COOKIE] || session[:purchase_draft]
    return unless draft && draft["session_id"] == Current.session.id && draft["expires_at"] > Time.current.to_i
    return unless ActiveSupport::SecurityUtils.secure_compare(draft["token"], params[:draft])

    draft
  end

  def consume_purchase_draft(purchase: nil)
    draft = current_purchase_draft
    return {} unless draft

    # A valid token must never populate a different purchase (or a new purchase).
    raise ActiveRecord::RecordNotFound unless draft["purchase_id"] == purchase&.id

    clear_purchase_draft
    draft["attributes"].slice(*PURCHASE_DRAFT_FIELDS)
  end

  def clear_purchase_draft
    cookies.delete(PURCHASE_DRAFT_COOKIE)
    session.delete(:purchase_draft)
  end
end
