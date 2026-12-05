import { Controller } from "@hotwired/stimulus"

export default class extends Controller {
  static targets = ["trigger", "selection", "confirm"]
  static values = { savedStatus: String }

  connect() {
    this.sync()
  }

  sync() {
    if (this.hasSelectionTarget && this.hasConfirmTarget) this.confirmTarget.disabled = this.selectionTarget.value === this.savedStatusValue
  }

  submit(event) {
    if (this.hasSelectionTarget && this.selectionTarget.value === this.savedStatusValue) event.preventDefault()
  }

  dismiss(event) {
    if (this.element.open && !this.element.contains(event.target)) this.close()
  }

  escape(event) {
    if (!this.element.open) return

    event.preventDefault()
    this.close()
    event.stopPropagation?.()
    const trigger = this.hasTriggerTarget ? this.triggerTarget : this.element.querySelector("summary")
    trigger?.focus()
  }

  closeOnEscape(event) {
    this.escape(event)
  }

  close() {
    this.element.open = false
    this.resetOnClose()
  }

  resetOnClose() {
    if (this.element.open || !this.hasSelectionTarget) return

    this.selectionTarget.value = this.savedStatusValue
    this.sync()
  }
}
