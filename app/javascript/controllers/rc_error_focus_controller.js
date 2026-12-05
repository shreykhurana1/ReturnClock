import { Controller } from "@hotwired/stimulus"

export default class extends Controller {
  connect() {
    this.interrupted = false
    this.frame = this.element.closest("turbo-frame")
    this.cancel = () => { this.interrupted = true }
    this.rendered = event => {
      if (event.type === "turbo:frame-load" && event.target !== this.frame) return
      this.schedule()
    }
    document.addEventListener("pointerdown", this.cancel, true)
    document.addEventListener("keydown", this.cancel, true)
    document.addEventListener("turbo:render", this.rendered)
    document.addEventListener("turbo:frame-load", this.rendered)
    this.focusError()
    this.schedule()
  }

  focusError() {
    if (this.interrupted || !this.element.isConnected ||
        document.documentElement.hasAttribute("data-turbo-preview") ||
        !this.element.getClientRects().length) return
    if (document.activeElement !== this.element) this.element.focus()
  }

  schedule() {
    if (this.interrupted) return
    cancelAnimationFrame(this.pending)
    // Turbo and browser autofocus can run after the Stimulus connect callback.
    // Recheck once after paint, but never steal focus after a user gesture.
    this.pending = requestAnimationFrame(() => {
      this.focusError()
      this.pending = requestAnimationFrame(() => this.focusError())
    })
  }

  disconnect() {
    cancelAnimationFrame(this.pending)
    document.removeEventListener("pointerdown", this.cancel, true)
    document.removeEventListener("keydown", this.cancel, true)
    document.removeEventListener("turbo:render", this.rendered)
    document.removeEventListener("turbo:frame-load", this.rendered)
  }
}
