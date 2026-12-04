import { Controller } from "@hotwired/stimulus"

export default class extends Controller {
  static targets = ["trigger", "selection", "confirm"]
  static values = { savedStatus: String }

  connect() {
    this.sync()
  }

  sync() {
    this.confirmTarget.disabled = this.selectionTarget.value === this.savedStatusValue
  }

  submit(event) {
    if (this.selectionTarget.value === this.savedStatusValue) event.preventDefault()
  }

  dismiss(event) {
    if (this.element.open && !this.element.contains(event.target)) this.close()
  }

  escape(event) {
    if (!this.element.open) return

    event.preventDefault()
    this.close()
    this.triggerTarget.focus()
  }

  close() {
    this.element.open = false
    this.resetOnClose()
  }

  resetOnClose() {
    if (this.element.open) return

    this.selectionTarget.value = this.savedStatusValue
    this.sync()
  }
}
