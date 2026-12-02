# Return-deadline reminders

## Before the pilot

Deploy the reviewed change with `REMINDER_EMAIL_MODE` unset or set to `off`. The
release migrations add three user columns and a delivery ledger. Existing accounts
start opted out and unverified. There is no backfill of purchases or deadlines.
Off mode blocks reminder and confirmation sends, including already-queued
confirmation jobs. The separately invoked Gmail SMTP smoke test is unchanged.

Keep the working `GMAIL_SMTP_USERNAME`, `GMAIL_SMTP_APP_PASSWORD`,
`MAIL_FROM_ADDRESS`, and HTTPS `APP_HOST`. Keep `SOLID_QUEUE_IN_PUMA=true`.
The existing Puma plugin runs Solid Queue on the web dyno. After live mode is
enabled, its hourly scan uses each owner's time zone and lead days. Keep the
default queue available and recurring jobs enabled. A separate worker dyno or
Heroku Scheduler is unnecessary.

## Pilot one purchase at a time

1. In Heroku **Settings → Config Vars**, set `REMINDER_EMAIL_MODE=pilot` and
   `REMINDER_EMAIL_PILOT_RECIPIENTS` to the exact address of a disposable account
   you control. The allowlist accepts comma-separated addresses. Run separate
   tests for authorized Gmail, Outlook, or Columbia inboxes. Pilot mode leaves
   the recurring scan inactive.
2. Register or sign in with the disposable account. Under **Account Settings →
   Deadline alerts**, check **Email me return deadline reminders** and save.
   Check that inbox and its spam folder for **Confirm your ReturnClock reminder
   email**. Open the link on the deployed HTTPS hostname and press **Confirm
   email** within 30 minutes. If the browser is signed into a different
   ReturnClock account, sign out before reopening the link.
3. Verify that Account Settings shows the address as confirmed. Create a clearly
   labeled purchase with a deadline inside the account's local lead window. Use a
   fresh purchase for each intended test. Open a one-off shell with
   `heroku run --app returnclock -- bash` and run the preview.

   ```bash
   bin/rails reminders:preview
   ```

   Preview lists eligible account and purchase IDs and counts. It sends nothing
   and writes nothing. Confirm that the listed purchase is the disposable one.
4. From the same shell, use that purchase ID for one send.

   ```bash
   read -r -p 'Allowlisted registered mailbox: ' reminder_address
   read -r -p 'Pilot purchase ID: ' reminder_purchase_id
   REMINDER_PILOT_RECIPIENT="$reminder_address" REMINDER_PILOT_PURCHASE_ID="$reminder_purchase_id" CONFIRM_REMINDER_PILOT=send-one bin/rails reminders:pilot
   exit
   ```

5. Check the destination inbox and spam folder. Verify the ReturnClock sender,
   subject, item, store, deadline, and HTTPS Dashboard link. SMTP acceptance is
   separate from inbox delivery. Preview again to verify the sent purchase is
   no longer eligible. An ambiguous or interrupted attempt is held for review.
   Check the inbox and Gmail Sent folder before investigating any resend.

## Enable ordinary opt-in reminders

After the pilot, run preview and then set `REMINDER_EMAIL_MODE=live` and remove
`REMINDER_EMAIL_PILOT_RECIPIENTS`. Users opt in and confirm their registered
email in the same way as the pilot. Anyone who opted in while sending was off can
request a link with **Send confirmation email** in Account Settings. Requests
have a five-minute cooldown, with additional account and IP limits. No support
approval is required. Live reminders go to opted-in accounts whose registered
address still matches the confirmed address.

Set `REMINDER_EMAIL_MODE=off` to pause future sends. A send already in progress
can finish. Connection failures known to precede submission get at most two
retries on subsequent hourly scans. A read timeout, ambiguous SMTP response,
or interrupted worker is held without automatic resend to avoid double mail.
Heroku restarts and downstream spam filtering make SMTP delivery best effort.

To roll back application code, first turn sending off and retain the additive
schema. Rolling back the reminder schema would remove saved consent, verification,
and delivery history. Preserve that data if the feature will be enabled again.
