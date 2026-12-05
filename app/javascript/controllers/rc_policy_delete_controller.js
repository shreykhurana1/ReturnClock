import { Controller } from "@hotwired/stimulus"

export default class extends Controller {
  static targets = ["dialog", "trigger"]

  connect() {
    this.onBeforeCache = () => {
      if (this.dialogTarget.open) this.dialogTarget.close()
    }
    document.addEventListener("turbo:before-cache", this.onBeforeCache)
  }

  disconnect() {
    document.removeEventListener("turbo:before-cache", this.onBeforeCache)
  }

  open(event) {
    event.preventDefault()
    if (!this.dialogTarget.open) this.dialogTarget.showModal()
  }

  close() {
    if (this.dialogTarget.open) this.dialogTarget.close()
    if (this.hasTriggerTarget) this.triggerTarget.focus({ preventScroll: true })
  }

  cancel(event) {
    event.preventDefault()
    this.close()
  }

  backdrop(event) {
    if (event.target === this.dialogTarget) this.close()
  }
}
