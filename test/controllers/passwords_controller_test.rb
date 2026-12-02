require "test_helper"

class PasswordsControllerTest < ActionDispatch::IntegrationTest
  setup do
    @user = User.create!(email_address: "password-test@example.com", password: "Password1!")
  end

  test "new" do
    get new_password_path
    assert_response :success
  end

  test "create" do
    assert_emails 1 do
      perform_enqueued_jobs { post passwords_path, params: { email_address: @user.email_address } }
    end
    assert_equal [ @user.email_address ], ActionMailer::Base.deliveries.last.to
    assert_redirected_to new_session_path

    follow_redirect!
    assert_select "[role=status] h2", "Check your email"
  end

  test "create for an unknown user redirects but sends no mail" do
    assert_no_emails do
      perform_enqueued_jobs { post passwords_path, params: { email_address: "missing-user@example.com" } }
    end
    assert_redirected_to new_session_path

    follow_redirect!
    assert_select "[role=status] h2", "Check your email"
  end

  test "edit" do
    get edit_passwords_path
    assert_response :success
    assert_select "form[action=?] input[name=token]", reset_passwords_path
  end

  test "update with invalid password reset token" do
    patch reset_passwords_path, params: { token: "invalid token" }
    assert_redirected_to new_password_path

    follow_redirect!
    assert_notice "reset link is invalid"
  end

  test "update" do
    assert_changes -> { @user.reload.password_digest } do
      patch reset_passwords_path, params: { token: @user.password_reset_token, password: "NewPassword1!", password_confirmation: "NewPassword1!" }
      assert_redirected_to new_session_path
    end

    follow_redirect!
    assert_notice "Password has been reset"
  end

  test "update with non matching passwords" do
    token = @user.password_reset_token
    assert_no_changes -> { @user.reload.password_digest } do
      patch reset_passwords_path, params: { token: token, password: "NewPassword1!", password_confirmation: "Different1!" }
      assert_response :unprocessable_content
    end

    assert_notice "must match the new password"
  end

  private
    def assert_notice(text)
      assert_select "div", /#{text}/
    end
end
