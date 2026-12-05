import { Controller } from "@hotwired/stimulus"

export default class extends Controller {
  static targets = ["message", "text"]

  clear() {
    if (this.hasMessageTarget) this.messageTarget.hidden = true
  }

  error(event) {
    // A modal owns its own errors; an unopened editor uses the global notice.
    if (event.target?.closest?.("dialog.rc-purchase-modal[open]")) return
    if (!this.hasMessageTarget || !this.hasTextTarget) return
    this.textTarget.textContent = "Network request failed. Check your connection and verify whether the change was saved before trying again."
    this.messageTarget.hidden = false
  }
}
