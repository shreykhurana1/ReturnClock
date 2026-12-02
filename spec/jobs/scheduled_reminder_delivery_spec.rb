require "rails_helper"

RSpec.describe "Scheduled reminder delivery", type: :job do
  # Solid Queue must own its enqueue transaction so a duplicate rolls back the job too.
  self.use_transactional_tests = false

  it "registers the configured task and delivers once for the same scheduled time" do
    original_adapter = ReminderJob.queue_adapter
    ReminderJob.queue_adapter = :solid_queue
    ActionMailer::Base.deliveries.clear

    travel_to Time.utc(2026, 12, 28, 12, 1)
    user = User.create!(email_address: "scheduled-reminder@example.test", password: "Password1!",
      email_reminders_opted_in: true, reminder_email_verified_address: "scheduled-reminder@example.test")
    policy = user.store_policies.create!(store_name: "Campus Store", window_days: 30)
    purchase = user.purchases.create!(store_policy: policy, item_name: "Textbook", price: 25, purchase_date: Date.current - 28)

    options = Rails.application.config_for(:recurring, env: "production").fetch(:return_reminders)
    task = SolidQueue::RecurringTask.from_configuration(:return_reminders, **options)
    expect(task).to be_valid
    SolidQueue::RecurringTask.create_or_update_all([ task ])
    registered_task = SolidQueue::RecurringTask.static.find_by!(key: task.key)
    due_at = registered_task.next_time_after(Time.current)
    jobs = SolidQueue::Job.where(class_name: ReminderJob.name, scheduled_at: due_at)

    travel_to due_at
    expect(registered_task.enqueue(at: due_at)).to be_a(ReminderJob)
    expect(registered_task.enqueue(at: due_at)).to be(false)
    job = jobs.sole
    expect(registered_task.recurring_executions.where(run_at: due_at).sole.job_id).to eq(job.id)

    workers = Rails.application.config_for(:queue, env: "production").fetch(:workers)
    queues = workers.flat_map { |worker| Array(worker.fetch(:queues)) }
    process = SolidQueue::Process.register(kind: "Worker", name: "scheduled-reminder-spec", pid: Process.pid)
    SolidQueue::ReadyExecution.where(job_id: job.id).claim(queues, 1, process.id).sole.perform

    message = ActionMailer::Base.deliveries.sole
    expect(message.to).to eq([ user.email_address ])
    expect(message.subject).to eq("Return Textbook to Campus Store by Dec 30, 2026")
    expect(job.reload.finished_at).to be_present
    expect(purchase.reload.reminded_at).to eq(due_at)
    expect(purchase.reminder_deliveries.sole).to have_attributes(state: "sent", attempts: 1, return_by: purchase.return_by)
  ensure
    travel_back
    ReminderJob.queue_adapter = original_adapter
    jobs&.destroy_all
    registered_task&.destroy!
    process&.deregister
    user&.destroy!
    ActionMailer::Base.deliveries.clear
  end
end
