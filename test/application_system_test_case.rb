require "test_helper"

# Keep cosmetic transitions and smooth scrolling from moving Selenium's click targets.
Capybara.disable_animation = true

class ApplicationSystemTestCase < ActionDispatch::SystemTestCase
  driven_by :selenium, using: :headless_chrome, screen_size: [ 1400, 1000 ] do |options|
    options.binary = ENV["CHROME_BIN"] if ENV["CHROME_BIN"].present?
    options.add_argument("--no-sandbox")
    options.add_argument("--disable-dev-shm-usage")
  end

  def after_teardown
    # A fresh browser isolates cookies/storage and avoids Capybara's wildcard-origin cleanup,
    # which newer Chrome versions reject. Quit before Rails resets Capybara's sessions.
    Capybara.current_session.driver.quit
  ensure
    super
  end

  private

  def wait_for_builtin_policies(user, total: 14)
    deadline = Process.clock_gettime(Process::CLOCK_MONOTONIC) + 10
    until user.store_policies.count >= total
      if Process.clock_gettime(Process::CLOCK_MONOTONIC) > deadline
        raise "Timed out waiting for #{total} policies (got #{user.store_policies.count})"
      end
      sleep 0.05
    end
  end

  def assert_only_first_party_resources
    external_resources = page.evaluate_script(<<~JS)
      (() => {
        const loaded = performance.getEntriesByType("resource").map(({ name }) => name)
        const linked = Array.from(document.querySelectorAll("link[href], [src]"), (element) => element.href || element.src)
        return [...new Set([...loaded, ...linked])].filter((url) => new URL(url).origin !== window.location.origin)
      })()
    JS
    assert_empty external_resources
  end
end
