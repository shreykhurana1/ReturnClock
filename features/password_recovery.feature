Feature: Requesting a password reset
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
