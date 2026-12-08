Feature: Recovering access to my account
  A signed-out user can request help getting back into their account
  without revealing which email addresses are registered.

  Background:
    Given an account exists for "reader@example.com" with password "Password1!"
    And I visit the landing page
    When I follow "Sign In"
    And I follow "Forgot password?"

  Scenario Outline: The sign-in page confirms a recovery request without identifying accounts
    When I fill in "Email" with "<email>"
    And I press "Email reset instructions"
    Then I should see the "Sign In" heading
    And I should see "Check your email" in the main content
    And I should see "If an account exists for that address, password-reset instructions will be sent when permitted by our security limits." in the main content

    Examples:
      | email              |
      | reader@example.com |
      | visitor@example.com |

  @password-recovery
  Scenario: Use the emailed link to recover access
    When I fill in "Email" with "reader@example.com"
    And I press "Email reset instructions"
    And I open the password reset link sent to "reader@example.com"
    Then I should see the "Choose a new password" heading
    When I reset my password to "Replacement2!"
    Then I should see "Password has been reset. Please sign in." in the main content
    When I sign in with email "reader@example.com" and password "Password1!"
    Then I should see "Try another email address or password." in the main content
    When I sign in with email "reader@example.com" and password "Replacement2!"
    Then I should see the "Dashboard" heading
