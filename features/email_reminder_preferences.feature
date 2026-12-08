Feature: Control return deadline emails
  A shopper decides whether ReturnClock may email their registered mailbox.

  @reminder-confirmation
  Scenario: Receive deadline reminders only after consent and verification
    Given an account exists for "shopper@example.com" with password "Password1!"
    And the account "shopper@example.com" has these purchases:
      | item     | store        | return window | days ago | status |
      | Textbook | Campus Store | 30            | 29       | Active |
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
    And I should see "Your registered email is awaiting verification." in the main content
    When deadline reminders are processed
    Then no deadline reminders should be sent
    When I open the profile menu
    And I sign out
    And I confirm my reminder email using message 1 sent to "shopper@example.com"
    Then I should see the "Sign In" heading
    And I should see "Your email is confirmed for ReturnClock reminders." in the main content
    When I sign in with email "shopper@example.com" and password "Password1!"
    And I visit Account Settings directly
    Then the deadline reminder emails checkbox should be checked
    And I should see "Your registered email is verified for reminders." in the main content
    When deadline reminders are processed
    Then a deadline reminder about "Textbook" should be sent to "shopper@example.com"
    When I opt out of deadline reminder emails
    And I press "Save settings"
    Then the deadline reminder emails checkbox should be unchecked
    Given the account "shopper@example.com" has these purchases:
      | item     | store     | return window | days ago | status |
      | Notebook | Book Shop | 14            | 13       | Active |
    When deadline reminders are processed
    Then no deadline reminders should be sent

  @reminder-confirmation
  Scenario: Request a new confirmation email after my verification link expires
    Given an account exists for "shopper@example.com" with password "Password1!"
    And I visit the landing page
    When I follow "Sign In"
    And I sign in with email "shopper@example.com" and password "Password1!"
    And I visit Account Settings directly
    And I opt in to deadline reminder emails
    And I press "Save settings"
    And 31 minutes pass
    And I confirm my reminder email using message 1 sent to "shopper@example.com"
    Then I should see "This confirmation link is unavailable. Sign in to request a new one." in the main content
    And I should see "Your registered email is awaiting verification." in the main content
    And the deadline reminder emails checkbox should be checked
    When I press "Request another confirmation email"
    Then I should see "Confirmation email requested." in the main content
    When I confirm my reminder email using message 2 sent to "shopper@example.com"
    Then I should see "Your registered email is verified for reminders." in the main content
    And the deadline reminder emails checkbox should be checked
