class ReminderDelivery < ApplicationRecord
  MAX_ATTEMPTS = 3

  belongs_to :purchase

  scope :available, ->(now) { where(state: "pending").or(where(state: "retryable", retry_at: ..now)) }

  def self.claim(purchase, now)
    delivery = create_or_find_by!(purchase_id: purchase.id, return_by: purchase.return_by)
    claimed = available(now).where(id: delivery.id).update_all(
      state: "sending", attempts: Arel.sql("attempts + 1"), updated_at: now
    )
    delivery.reload if claimed == 1
  rescue ActiveRecord::InvalidForeignKey, ActiveRecord::RecordNotFound
    # The owner may delete the purchase while it is being selected.
    nil
  end

  def release
    record_outcome("pending", attempts: attempts - 1)
  end

  def retry_or_fail
    if attempts < MAX_ATTEMPTS
      record_outcome("retryable", retry_at: Time.current + (15 * attempts).minutes)
    else
      record_outcome("failed")
    end
  end

  def mark_sent
    now = Time.current
    transaction do
      Purchase.where(id: purchase_id, return_by: return_by).update_all(reminded_at: now)
      record_outcome("sent")
    end
  end

  def record_outcome(state, **attributes)
    self.class.where(id: id, state: "sending").update_all({ state: state, retry_at: nil, updated_at: Time.current }.merge(attributes))
  end
end
