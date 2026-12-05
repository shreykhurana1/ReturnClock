import { Controller } from "@hotwired/stimulus"

export default class extends Controller {
  static targets = ["dialog", "trigger"]
  static values = { open: Boolean }

  connect() {
    this.onBeforeCache = () => {
      if (this.hasDialogTarget && this.dialogTarget.open) this.dialogTarget.close()
    }
    document.addEventListener("turbo:before-cache", this.onBeforeCache)
    if (this.openValue) this.openDialog()
  }

  disconnect() {
    document.removeEventListener("turbo:before-cache", this.onBeforeCache)
  }

  open(event) {
    event?.preventDefault()
    this.openDialog()
  }

  openDialog() {
    if (!this.hasDialogTarget) return
    if (typeof this.dialogTarget.showModal === "function") {
      if (!this.dialogTarget.open) this.dialogTarget.showModal()
    } else {
      this.dialogTarget.setAttribute("open", "")
    }
    const field = this.dialogTarget.querySelector("input")
    if (field) field.focus({ preventScroll: true })
  }

  close() {
    if (this.hasDialogTarget && this.dialogTarget.open) this.dialogTarget.close()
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
