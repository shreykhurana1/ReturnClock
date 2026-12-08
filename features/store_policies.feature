Feature: Maintain my store return policies
  As a shopper who buys from several stores
  I want to save their return windows and correct mistakes
  So that I can reuse the right policy when recording a purchase

  Scenario: Create policies from management and correct a duplicate store name
    Given an account exists for "shopper@example.com" with password "Password1!"
    And I visit the landing page
    When I follow "Sign In"
    And I sign in with email "shopper@example.com" and password "Password1!"
    And I follow "Store Policies"
    Then I should see "No store policies yet." in the main content
    When I follow "Create Store Policy"
    And I create a store policy named "Campus Store" with a 30-day return window
    Then I should see the "Store Policies" heading
    And I should see "Campus Store" in the main content
    When I follow "Create Store Policy"
    And I create a store policy named "campus store" with a 30-day return window
    Then I should see the "Create Store Policy" heading
    And I should see "Store name already has a policy with that return window" in the main content
    And the "Store Name" field should contain "campus store"
    When I create a store policy named "Book Shop" with a 14-day return window
    Then I should see the "Store Policies" heading
    And I should see "Campus Store" in the main content
    And I should see "Book Shop" in the main content

  Scenario: Correct a missing store name and a nonpositive return window
    Given an account exists for "shopper@example.com" with password "Password1!"
    And I visit the landing page
    When I follow "Sign In"
    And I sign in with email "shopper@example.com" and password "Password1!"
    And I follow "Store Policies"
    And I follow "Create Store Policy"
    And I create a store policy named "   " with a 0-day return window
    Then I should see the "Create Store Policy" heading
    And I should see "Store name can't be blank" in the main content
    And I should see "Window days must be greater than 0" in the main content
    And the "Return Window (days)" field should contain "0"
    When I create a store policy named "Campus Store" with a 30-day return window
    Then I should see the "Store Policies" heading
    And the "Campus Store" card should show "30 days"

  Scenario: Save my own policy for a store another shopper already uses
    Given an account exists for "shopper@example.com" with password "Password1!"
    And an account exists for "other@example.com" with password "Password1!"
    And the account "other@example.com" has a policy named "Campus Store" with a 14-day return window
    And I visit the landing page
    When I follow "Sign In"
    And I sign in with email "shopper@example.com" and password "Password1!"
    And I follow "Store Policies"
    And I follow "Create Store Policy"
    And I create a store policy named "Campus Store" with a 30-day return window
    Then I should see the "Store Policies" heading
    And the "Campus Store" card should show "30 days"
    When I follow "Dashboard"
    And I follow "Add Purchase"
    And I choose store policy "Campus Store"
    And I add a purchase named "My Textbook" costing "49.99" purchased today
    Then I should see the "Dashboard" heading
    And purchase "My Textbook" should have a deadline 30 days from today

  Scenario: Save a second return window for the same store
    Given an account exists for "shopper@example.com" with password "Password1!"
    And I visit the landing page
    When I follow "Sign In"
    And I sign in with email "shopper@example.com" and password "Password1!"
    And I follow "Store Policies"
    And I follow "Create Store Policy"
    And I create a store policy named "Zara" with a 30-day return window
    And I follow "Create Store Policy"
    And I create a store policy named "Zara" with a 60-day return window
    Then I should see the "Store Policies" heading
    And I should see "30 days" in the main content
    And I should see "60 days" in the main content
    When I follow "Dashboard"
    And I follow "Add Purchase"
    And I choose store policy "Zara — 60 days"
    And I add a purchase named "Coat" costing "80.00" purchased today
    Then purchase "Coat" should have a deadline 60 days from today
    When I edit purchase "Coat"
    Then the store policy "Zara — 60 days" should be selected
    When I save the purchase as "Coat" costing "80.00" bought 0 days ago using "Zara — 30 days"
    Then purchase "Coat" should have a deadline 30 days from today

  Scenario: Cancel or confirm deletion of an unused policy
    Given an account exists for "shopper@example.com" with password "Password1!"
    And the account "shopper@example.com" has a policy named "Book Shop" with a 14-day return window
    And the account "shopper@example.com" has a purchase named "Textbook" from "Campus Store" with a 30-day return window
    And I visit the landing page
    When I follow "Sign In"
    And I sign in with email "shopper@example.com" and password "Password1!"
    And I follow "Store Policies"
    And I ask to delete the policy for "Book Shop"
    Then I should see the "Delete Store Policy" heading
    And I should see "Book Shop — 14 days" in the main content
    When I follow "Cancel"
    Then the "Book Shop" card should show "14 days"
    When I ask to delete the policy for "Book Shop"
    And I press "Delete Store Policy"
    Then I should see "Store policy deleted." in the main content
    And I should not see "Book Shop" in the main content
    And the "Campus Store" policy should explain why deletion is disabled
