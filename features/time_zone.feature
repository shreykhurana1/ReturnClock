Feature: Keep my return deadlines on my own calendar
  As a shopper
  I want to choose my time zone
  So that "today" and the days left on my purchases match where I actually am

  Scenario: Move an active purchase to History when its deadline has passed in my time zone
    Given an account exists for "shopper@example.com" with password "Password1!"
    And the account "shopper@example.com" has these purchases:
      | item | store        | return window | days ago | status |
      | Coat | Campus Store | 30            | 30       | Active |
    And I visit the landing page
    When I follow "Sign In"
    And I sign in with email "shopper@example.com" and password "Password1!"
    Then the "Coat" card should show "Due today"
    When I open the profile menu
    And I follow "Account Settings"
    And I set my time zone to "Auckland"
    Then I should see "Settings updated." in the main content
    When I follow "Dashboard"
    Then I should not see a purchase named "Coat"
    When I follow "History"
    Then purchase "Coat" should show status "Expired"
    When I visit Account Settings directly
    Then my time zone should be set to "Auckland"
