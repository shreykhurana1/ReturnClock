# ReturnClock

ReturnClock is a Ruby on Rails website for tracking purchases, return deadlines, and refunds. It was built for Columbia University's Engineering Software-as-a-Service course.

- Live website: [ReturnClock](https://returnclock-a408217a60ef.herokuapp.com/)
- GitHub: [shreykhurana1/ReturnClock](https://github.com/shreykhurana1/ReturnClock)

## Team Members

| Name | UNI |
| --- | --- |
| Shrey Khurana | `sk5662` |
| Ryan Shi | `rs4669` |
| Jordan Wu | `xw2970` |
| Sophia Ling | `sl4909` |

## Features

- Register, sign in, sign out, and change your password. Recover access through Forgot Password using an expiring email link when recovery is enabled.
- Permanently delete your account from **Account Settings → Account security** by confirming with your current password.
- Add, edit, and delete purchases, and update their return and refund statuses from the editor or purchase cards.
- Create reusable store policies from Store Policies or while adding or editing a purchase. The purchase editor keeps your entered details and selects the new policy. Each purchase deadline is calculated from its purchase date and selected policy. Edit saved policies and delete policies that are unused.
- View active purchases, urgent deadlines, and returns and refunds in progress on the Dashboard. History shows kept and refunded purchases and active purchases whose deadlines have passed. Search purchases and policies, and filter History by status.
- Set your time zone and reminder lead time. Verify your registered email address and opt in to deadline reminders.
- Use sample purchases and the guided Dashboard tour to learn the workflow. Replay the tour from Account Settings.

## Tech Stack

Ruby on Rails 8.1.4.1, PostgreSQL, Hotwire (Turbo and Stimulus), Action Mailer, and Solid Queue. The production application runs on Heroku.

## Local Setup

Use Ruby **3.3.14** and Bundler **2.5.22**. Use PostgreSQL **18** to match local testing, and install Git and libvips from your platform's package manager.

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

From the repository root, prepare the separate test database and run RSpec, Cucumber, and Rails Minitest. RSpec writes line and branch coverage to `coverage/index.html`.

The final test run passed 585 RSpec examples, 47 Cucumber scenarios (777 steps), 43 Chrome system tests, 14 Rails tests, and 11 JavaScript tests. RSpec measured 97.21% line coverage and 88.68% branch coverage.

```bash
RAILS_ENV=test bin/rails db:test:prepare
bundle exec rspec
bundle exec cucumber
bin/rails test
```

Install Chrome for the headless system tests and Node.js for the JavaScript tests. Set `CHROME_BIN` if Chrome is installed in a nonstandard location.

```bash
bin/rails test:system
node --test test/javascript/*_test.mjs
```

CI also runs RuboCop and security scans.

```bash
RUBOCOP_CACHE_ROOT=tmp/rubocop bin/rubocop
bin/brakeman --no-pager
bin/bundler-audit check --update
bin/importmap audit
```

## Email Features

Development and test use Action Mailer’s in-memory `:test` delivery method. Production uses Solid Queue for password recovery, reminder verification, and the hourly deadline reminder job. Live delivery depends on the environment’s mail configuration and feature settings. Deadline reminders require both consent and verification and exclude onboarding sample purchases.

## Acknowledgments

AI tools, including [ChatGPT](https://chatgpt.com/), [Codex](https://openai.com/codex/), and [Claude](https://claude.ai/), were used for implementation assistance, debugging, and testing.
