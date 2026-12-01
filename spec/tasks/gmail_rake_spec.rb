require "rails_helper"
require "rake"

RSpec.describe "gmail:smtp_test" do
  before(:all) do
    Rails.application.load_tasks unless Rake::Task.task_defined?("gmail:smtp_test")
  end

  let(:task) { Rake::Task["gmail:smtp_test"] }
  let(:confirmation) { "send-one" }
  let(:recipient) { "developer@example.test" }

  before do
    task.reenable
    ActionMailer::Base.deliveries.clear
    allow(ENV).to receive(:[]).and_call_original
    allow(ENV).to receive(:[]).with("CONFIRM_GMAIL_SMTP_TEST").and_return(confirmation)
    allow(ENV).to receive(:fetch).and_call_original
    allow(ENV).to receive(:fetch).with("GMAIL_SMTP_TEST_RECIPIENT", "").and_return(recipient)
    expect(Net::SMTP).not_to receive(:new)
  end

  def expect_refusal(message)
    expect do
      expect { task.invoke }.to raise_error(SystemExit) { |error| expect(error.status).to eq(1) }
    end.to output("#{message}\n").to_stderr
    expect(ActionMailer::Base.deliveries).to be_empty
  end

  it "refuses to run in test or development" do
    expect_refusal("Gmail SMTP smoke test is only available in production.")
  end

  context "with simulated production guards and the real test mailer" do
    let(:configured) { true }

    before do
      allow(Rails).to receive(:env).and_return("production".inquiry)
      allow(Rails.configuration.x).to receive(:gmail_smtp_configured).and_return(configured)
      allow(GmailSmtpTestMailer).to receive(:perform_deliveries).and_return(false)
    end

    it "sends exactly one generic message to the configured address and leaves ordinary delivery off" do
      expect { task.invoke }.to output(/Gmail accepted one ReturnClock SMTP test message/).to_stdout
      expect(ActionMailer::Base.deliveries.size).to eq(1)
      message = ActionMailer::Base.deliveries.fetch(0)
      expect(message.to).to eq([ recipient ])
      expect(message.cc).to be_blank
      expect(message.bcc).to be_blank
      expect(message.subject).to eq("ReturnClock SMTP test")
      expect(message.body.decoded.strip).to eq("This is a one-time email to verify ReturnClock's SMTP configuration.")
      other_message = GmailSmtpTestMailer.smoke_test(recipient).message
      expect(other_message.perform_deliveries).to be(false)
      expect { other_message.deliver }.not_to change(ActionMailer::Base.deliveries, :size)
    end

    context "without the explicit command confirmation" do
      let(:confirmation) { nil }

      it "refuses to send" do
        expect_refusal("Set CONFIRM_GMAIL_SMTP_TEST=send-one for this command.")
      end
    end

    context "when Gmail configuration is incomplete" do
      let(:configured) { false }

      it "refuses to send" do
        expect_refusal("Set GMAIL_SMTP_USERNAME and GMAIL_SMTP_APP_PASSWORD, and set MAIL_FROM_ADDRESS to the same Gmail address.")
      end
    end

    [ "", "one@example.test,two@example.test", "one@example.test\r\nBcc: hidden@example.test" ].each do |invalid_recipient|
      context "with recipient #{invalid_recipient.inspect}" do
        let(:recipient) { invalid_recipient }

        it "refuses to send" do
          expect_refusal("Set GMAIL_SMTP_TEST_RECIPIENT to one email address you control.")
        end
      end
    end

    it "reports an SMTP failure without exposing the provider response" do
      allow(GmailSmtpTestMailer).to receive(:smoke_test).with(recipient)
        .and_raise(Net::SMTPAuthenticationError, "private provider response")

      expect { task.invoke }.to raise_error(RuntimeError, "Gmail SMTP smoke test failed (Net::SMTPAuthenticationError).") { |error|
        expect(error.cause).to be_nil
      }
    end
  end
end
