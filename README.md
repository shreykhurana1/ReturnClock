# ReturnClock

ReturnClock is a Ruby on Rails application for tracking purchases and return deadlines. Users can create store return policies, add and manage purchases, and view upcoming returns and purchase history.

Deployed app: [https://returnclock-a408217a60ef.herokuapp.com/](https://returnclock-a408217a60ef.herokuapp.com/)


## Team Members

Member 1 Name: Ryan Shi\
Member 1 UNI: rs4669\
Member 2 Name: Jordan Wu\
Member 2 UNI: xw2970\
Member 3 Name: Shrey Khurana\
Member 3 UNI: sk5662\
Member 4 Name: Sophia Ling\
Member 4 UNI: sl4909


## Setup

**Requirements:** Ruby 3.3.14, Bundler 2.5.22, PostgreSQL 18, Git, and libvips.

**macOS (Homebrew):**

```bash
brew install git rbenv ruby-build postgresql@18 vips
brew services start postgresql@18
export PATH="$(brew --prefix postgresql@18)/bin:$PATH"
```

**Windows (WSL Ubuntu):**

Install PostgreSQL 18 using the [official instructions](https://www.postgresql.org/download/linux/ubuntu/), then install the required dependencies:

```bash
sudo apt update
sudo apt install -y build-essential git libssl-dev libreadline-dev zlib1g-dev libyaml-dev libffi-dev libpq-dev libvips-dev
sudo service postgresql start
```

On WSL, ensure your Linux username has a PostgreSQL role with `CREATEDB` privileges. If the role is missing:

```bash
sudo -u postgres createuser --createdb "$(whoami)"
```

Install and configure [rbenv](https://github.com/rbenv/rbenv#installation), then install Ruby 3.3.14.

**Run the application:**

```bash
git clone https://github.com/shreykhurana1/ReturnClock.git
cd ReturnClock
gem install bundler -v 2.5.22
bundle install
bin/rails db:prepare
RAILS_ENV=test bin/rails db:prepare
bin/rails server
```

Open http://localhost:3000.

## Return reminders

In **Account Settings → Deadline alerts**, opt into email reminders and confirm
your registered address from the email link within 30 minutes. You can change
the lead time or turn reminders off in the same section. In live mode, Solid
Queue checks eligible purchases hourly using each account's time zone.

`REMINDER_EMAIL_MODE` controls production delivery.

- `off` (default) pauses confirmation and reminder emails.
- `pilot` limits confirmation emails to `REMINDER_EMAIL_PILOT_RECIPIENTS` and pauses scheduled delivery. Use `bin/rails reminders:preview` for a dry run. The one-message `bin/rails reminders:pilot` task requires `REMINDER_PILOT_RECIPIENT`, `REMINDER_PILOT_PURCHASE_ID`, and `CONFIRM_REMINDER_PILOT`.
- `live` allows confirmation emails and scheduled reminders for verified, opted-in accounts.

Heroku also uses `GMAIL_SMTP_USERNAME`, `GMAIL_SMTP_APP_PASSWORD`,
`MAIL_FROM_ADDRESS`, `APP_HOST`, and `SOLID_QUEUE_IN_PUMA`.

## Tests

```bash
bundle exec rspec
bin/rails test
bundle exec cucumber
```

## Contributing

Create a feature branch from the latest `main`, implement your changes, and run the tests before pushing.

```bash
git switch main
git pull origin main
git switch -c your-name/feature-name
```

Commit and push your changes, then open a pull request into `main`. Wait for GitHub Actions checks to pass before merging.

When working with user-specific data, use `Current.user` to scope database queries.


## References

[1] OpenAI, ChatGPT and Codex. https://chatgpt.com/ and https://openai.com/codex/

Used for implementation assistance, debugging purchase status and store-policy workflows, resolving Rails and Heroku deployment issues, and supporting automated testing.
