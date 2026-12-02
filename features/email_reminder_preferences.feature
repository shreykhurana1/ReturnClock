Feature: Control return deadline emails
  A shopper decides whether ReturnClock may email their registered mailbox.

  @reminder-confirmation
  Scenario: Verify my address for reminder emails and turn them off again
    Given an account exists for "shopper@example.com" with password "Password1!"
    And I visit the landing page
    When I follow "Sign In"
    And I sign in with email "shopper@example.com" and password "Password1!"
    And I open the profile menu
    And I follow "Account Settings"
    Then the deadline reminder emails checkbox should be unchecked
    And I should see "Reminders go to your registered email" in the main content
    When I opt in to deadline reminder emails
    And I press "Save settings"
    Then I should see "Settings updated." in the main content
    And I should see "Confirmation email requested." in the main content
    And I should see "Check your inbox for a link to confirm your registered email." in the main content
    When I confirm my reminder email using the message sent to "shopper@example.com"
    Then I should see the "Account Settings" heading
    And I should see "Your registered email is verified for reminders." in the main content
    And the deadline reminder emails checkbox should be checked
    When I opt out of deadline reminder emails
    And I press "Save settings"
    Then the deadline reminder emails checkbox should be unchecked
    And I should see "Your registered email is verified for reminders." in the main content
