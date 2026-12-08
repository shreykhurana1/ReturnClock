Feature: Delete my ReturnClock account
  As a shopper who no longer needs ReturnClock
  I want to confirm permanent account deletion with my current password
  So that I can remove my records without affecting another shopper

  Scenario: Cancel deletion, reject the wrong password, and delete only my account
    Given an account exists for "shopper@example.com" with password "Password1!"
    And an account exists for "other@example.com" with password "OtherPass2!"
    And the account "shopper@example.com" has a purchase named "Textbook" from "Campus Store" with a 30-day return window
    And the account "other@example.com" has a purchase named "Notebook" from "Book Shop" with a 14-day return window
    And I visit the landing page
    When I follow "Sign In"
    And I sign in with email "shopper@example.com" and password "Password1!"
    And I open the profile menu
    And I follow "Account Settings"
    And I follow "Delete account"
    Then I should see the "Delete account" heading
    And I should see "shopper@example.com" in the main content
    When I follow "Cancel"
    And I follow "Back to Dashboard"
    Then the "Textbook" card should show "Campus Store"

    When I visit Account Settings directly
    And I follow "Delete account"
    And I fill in "Current password" with "WrongPassword1!"
    And I press "Permanently delete account"
    Then I should see the "Delete account" heading
    And I should see "Current password is incorrect." in the main content
    When I fill in "Current password" with "Password1!"
    And I press "Permanently delete account"
    Then I should see the "Sign In" heading
    And I should see "Your account was deleted." in the main content
    When I visit the Dashboard directly
    Then I should see the "Sign In" heading
    When I sign in with email "shopper@example.com" and password "Password1!"
    Then I should see "Try another email address or password." in the main content

    When I sign in with email "other@example.com" and password "OtherPass2!"
    Then I should see the "Dashboard" heading
    And the "Notebook" card should show "Book Shop"
    And I should not see a purchase named "Textbook"
