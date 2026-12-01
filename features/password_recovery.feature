Feature: Requesting a password reset
  A signed-out user can request help getting back into their account
  without revealing which email addresses are registered.

  Background:
    Given an account exists for "reader@example.com" with password "Password1!"
    And I visit the landing page
    When I follow "Sign In"
    And I follow "Forgot your password?"

  Scenario Outline: The sign-in page confirms a recovery request without identifying accounts
    When I fill in "Email" with "<email>"
    And I press "Email reset instructions"
    Then I should see the "Sign In" heading
    And I should see "If this address can receive a password reset email, instructions will be sent." in the main content

    Examples:
      | email              |
      | reader@example.com |
      | visitor@example.com |
