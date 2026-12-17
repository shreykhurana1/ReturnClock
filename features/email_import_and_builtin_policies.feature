Feature: Import order emails and use built-in store policies
  As a shopper recording purchases
  I want the order email import and built-in policy templates available on the purchase form
  So that I can fill multiple items quickly and still keep my data private

  Scenario: Open the order email import on the new purchase form
    Given an account exists for "shopper@example.com" with password "Password1!"
    And the account "shopper@example.com" has a policy named "Campus Store" with a 30-day return window
    And I visit the landing page
    When I follow "Sign In"
    And I sign in with email "shopper@example.com" and password "Password1!"
    And I follow "Add Purchase"
    Then I should see "Paste order information or order email to fill the form" in the main content
    And the order email import should include "Campus Store" for the signed-in account
    And the order email import should keep parsing local by default

  Scenario: Do not show order email import on edit or sample forms
    Given an account exists for "shopper@example.com" with password "Password1!"
    And the account "shopper@example.com" has a purchase named "Textbook" from "Campus Store" with a 30-day return window
    And I visit the landing page
    When I follow "Sign In"
    And I sign in with email "shopper@example.com" and password "Password1!"
    And I edit purchase "Textbook"
    Then the order email import should not be available
    When I visit the sample purchase form for "Wireless Headphones"
    Then the order email import should not be available

  Scenario: Keep combined multi-item fields through Create Store Policy handoff
    Given an account exists for "shopper@example.com" with password "Password1!"
    And the account "shopper@example.com" has a policy named "Campus Store" with a 30-day return window
    And I visit the landing page
    When I follow "Sign In"
    And I sign in with email "shopper@example.com" and password "Password1!"
    And I follow "Add Purchase"
    And I fill in "Item Name" with "First Item; Second Item"
    And I fill in "Price" with "3.25"
    And I fill in "Purchase Date" with "2026-11-09"
    And I choose store policy "Campus Store — 30 days"
    And I open the store policy form from the purchase form
    Then I should see the "Create Store Policy" heading
    And the policy form should contain a purchase draft token
    When I create a store policy named "Book Shop" with a 14-day return window
    Then I should see the "Add Purchase" heading
    And the "Item Name" field should contain "First Item; Second Item"
    And the "Price" field should contain "3.25"
    And the "Purchase Date" field should contain "2026-11-09"
    And the store policy "Book Shop — 14 days" should be selected
    And no purchases should have been saved

  Scenario: Offer built-in store policy templates and hide saved stores
    Given an account exists for "shopper@example.com" with password "Password1!"
    And the account "shopper@example.com" has a policy named "Amazon" with a 30-day return window
    And the account "shopper@example.com" has a policy named "The Home Depot" with a 90-day return window
    And an account exists for "other@example.com" with password "Password1!"
    And the account "other@example.com" has a policy named "Target" with a 90-day return window
    And I visit the landing page
    When I follow "Sign In"
    And I sign in with email "shopper@example.com" and password "Password1!"
    And I follow "Store Policies"
    Then the built-in template for "Amazon" with a 30-day return window should not be offered
    And the built-in template for "Home Depot" with a 90-day return window should not be offered
    And the built-in template for "Target" with a 90-day return window should be offered
    And the template catalog should not create store policies

  Scenario: Create a private policy from a built-in template suggestion
    Given an account exists for "shopper@example.com" with password "Password1!"
    And I visit the landing page
    When I follow "Sign In"
    And I sign in with email "shopper@example.com" and password "Password1!"
    And I follow "Store Policies"
    And I follow "Create Store Policy"
    And I create a store policy named "Lowe's" with a 90-day return window
    Then I should see the "Store Policies" heading
    And the "Lowe's" card should show "90 days"
    And the built-in template for "Lowe's" with a 90-day return window should not be offered
