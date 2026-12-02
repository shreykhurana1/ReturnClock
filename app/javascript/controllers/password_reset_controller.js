import { Controller } from "@hotwired/stimulus"

export default class extends Controller {
  static targets = ["form", "token", "instructions"]

  connect() {
    const fragment = window.location.hash
    if (!fragment) return

    const token = new URLSearchParams(fragment.slice(1)).get("token")
    window.history.replaceState(window.history.state, "", window.location.pathname)
    if (!token) return

    this.tokenTarget.value = token
    this.formTarget.hidden = false
    this.instructionsTarget.hidden = true
  }
}
