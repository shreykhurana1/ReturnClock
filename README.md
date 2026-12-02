# ReturnClock

ReturnClock helps shoppers manage purchases, store-specific return policies, deadlines, return and refund statuses, and purchase history. It was built for Columbia University’s Fall 2026 W4152 Engineering Software-as-a-Service course.

- Live website: [ReturnClock](https://returnclock-a408217a60ef.herokuapp.com/)
- GitHub: [shreykhurana1/ReturnClock](https://github.com/shreykhurana1/ReturnClock)

## Team Members

| Name | Columbia UNI |
| --- | --- |
| Shrey Khurana | `sk5662` |
| Ryan Shi | `rs4669` |
| Jordan Wu | `xw2970` |
| Sophia Ling | `sl4909` |

## Features

- Register, sign in, and manage account settings, including changing your password.
- Recover account access through Forgot Password using a secure, expiring link.
- Add, edit, and delete purchases and update their statuses.
- Save reusable store return policies and calculate deadlines from the purchase date and the selected policy.
- View active purchases, upcoming deadlines, and returns and refunds in progress on the Dashboard.
- Review expired active purchases along with kept and refunded purchases in History.
- Opt into deadline reminder emails, verify the registered email address, and choose how far in advance to be reminded.

## Tech Stack

Ruby on Rails 8.1.4.1, PostgreSQL, Hotwire (Turbo and Stimulus), Action Mailer, and Solid Queue. The production application runs on Heroku.

## Local Setup

Use Ruby **3.3.14** and Bundler **2.5.22**. Use PostgreSQL **18** to match local testing, and install Git and libvips from your platform’s package manager.

**macOS with Homebrew**

```bash
brew install git rbenv ruby-build postgresql@18 vips
brew services start postgresql@18
```

**Windows with WSL Ubuntu**

If `postgresql-18` is unavailable through `apt`, follow the [official PostgreSQL instructions for Ubuntu](https://www.postgresql.org/download/linux/ubuntu/) to enable the PostgreSQL Apt repository.

```bash
sudo apt update
sudo apt install -y postgresql-18 git build-essential pkg-config libssl-dev libreadline-dev zlib1g-dev libyaml-dev libffi-dev libpq-dev libvips-dev
sudo service postgresql start
```

Rails connects using your local username by default. On WSL, create a matching PostgreSQL role with permission to create databases if it is missing.

```bash
sudo -u postgres createuser --createdb "$(whoami)"
```

**Install and run**

If Ruby 3.3.14 is already active, skip the `rbenv install` command below. Otherwise, set up [rbenv](https://github.com/rbenv/rbenv#installation) with [ruby-build](https://github.com/rbenv/ruby-build#installation), run `rbenv init`, and reopen your terminal.

```bash
git clone https://github.com/shreykhurana1/ReturnClock.git
cd ReturnClock
rbenv install -s 3.3.14
gem install bundler -v 2.5.22
bundle install
bin/rails db:prepare
bin/rails server
```

Open [http://localhost:3000](http://localhost:3000).

## Tests

From the repository root, prepare the test database and run RSpec, Minitest, and Cucumber.

```bash
RAILS_ENV=test bin/rails db:prepare
bundle exec rspec
bin/rails test
bundle exec cucumber
```

For the optional browser and JavaScript tests, install Chrome and Node.js, respectively.

```bash
bin/rails test:system
node --test test/javascript/*_test.mjs
```

## Email Features

ReturnClock supports optional return-deadline reminders and password recovery through Action Mailer and Solid Queue. Reminder emails require users to opt in and verify their email addresses. Outbound email requires SMTP configuration, but the core application can be run locally without it.

## References / Acknowledgments

AI tools, including [ChatGPT](https://chatgpt.com/), [Codex](https://openai.com/codex/), and [Claude](https://claude.ai/), were used for implementation assistance, debugging, and testing.
