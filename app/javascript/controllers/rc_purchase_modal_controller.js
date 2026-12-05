import { Controller } from "@hotwired/stimulus"
import { Turbo } from "@hotwired/turbo-rails"

export default class extends Controller {
  static targets = ["frame", "title", "networkMessage", "networkText"]

  open() {
    if (!this.frameTarget.querySelector("form")) return
    this.titleTarget.textContent = this.frameTarget.querySelector("h1")?.textContent || "Purchase"
    if (!this.element.open) {
      this.previousOverflow = document.body.style.overflow
      this.element.showModal()
      document.body.style.overflow = "hidden"
    }
    const field = this.frameTarget.querySelector("[role='alert'], input:not([type='hidden']):not([disabled]), select")
    if (field) {
      if (field.matches("[role='alert']")) field.tabIndex = -1
      field.focus()
    }
  }

  dismiss(event) {
    if (event.target === this.element || event.target.closest("[data-modal-dismiss]")) {
      event.preventDefault()
      this.requestClose()
    }
  }

  cancel(event) {
    event.preventDefault()
    this.requestClose()
  }

  networkError(event) {
    if (!this.element.open || !this.element.contains(event.target)) return

    if (!this.hasNetworkMessageTarget || !this.hasNetworkTextTarget) return
    this.networkTextTarget.textContent = "Network request failed. Verify whether your changes were saved before trying again."
    this.networkMessageTarget.hidden = false
  }

  dismissError() {
    if (this.hasNetworkMessageTarget) this.networkMessageTarget.hidden = true
  }

  clearError(event) {
    if (this.element.contains(event.target) && this.hasNetworkMessageTarget) this.networkMessageTarget.hidden = true
  }

  requestClose() {
    if (this.frameTarget.querySelector("form[aria-busy=true]")) return

    const form = this.frameTarget.querySelector("form[data-controller~=rc-unsaved-form]")
    if (form && !form.dispatchEvent(new Event("rc:discard", { cancelable: true }))) return

    this.close()
  }

  close() {
    if (this.element.open) this.element.close()
    this.restoreOverflow()
  }

  beforeCache() {
    this.close()
    this.reset()
  }

  disconnect() {
    this.restoreOverflow()
  }

  restoreOverflow() {
    if (this.previousOverflow === undefined) return

    document.body.style.overflow = this.previousOverflow
    this.previousOverflow = undefined
  }

  reset() {
    if (this.element.open) return

    this.restoreOverflow()
    if (this.hasNetworkMessageTarget) this.networkMessageTarget.hidden = true
    this.frameTarget.removeAttribute("src")
    this.frameTarget.replaceChildren()
  }

  navigate(event) {
    event.preventDefault()
    this.close()
    event.detail.visit(event.detail.response)
  }

  async saved(event) {
    if (!this.element.open || !this.frameTarget.contains(event.target)) return

    const response = event.detail.fetchResponse.response
    if (response.ok && response.redirected && event.target.matches("form") && (event.target.querySelector("[name='purchase[item_name]']") || event.target.dataset.modalSave === "true")) {
      event.preventDefault()
      // Reuse the followed redirect's HTML: another GET would consume its flash notice.
      const responseHTML = await event.detail.fetchResponse.responseHTML
      this.close()
      Turbo.cache.clear()
      Turbo.visit(response.url, {
        shouldCacheSnapshot: false,
        response: { statusCode: response.status, redirected: response.redirected, responseHTML }
      })
    }
  }
}
