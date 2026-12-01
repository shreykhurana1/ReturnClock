import { Controller } from "@hotwired/stimulus"

export default class extends Controller {
  static targets = ["form", "token", "instructions", "errors"]

  connect() {
    const fragment = window.location.hash
    if (fragment) {
      const token = new URLSearchParams(fragment.slice(1)).get("token")
      window.history.replaceState(window.history.state, "", window.location.pathname)
      if (token) this.tokenTarget.value = token
    }

    const hasToken = this.tokenTarget.value !== ""
    this.formTarget.hidden = !hasToken
    this.instructionsTarget.hidden = hasToken
    if (this.hasErrorsTarget) this.errorsTarget.focus()
  }
}
