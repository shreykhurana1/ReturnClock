import { Controller } from "@hotwired/stimulus"

export default class extends Controller {
  connect() {
    if (!this.element.textContent.trim()) {
      this.element.hidden = true
      return
    }
    this.element.hidden = false
    this.timeout = setTimeout(() => {
      this.element.hidden = true
    }, 2000)
  }

  disconnect() {
    clearTimeout(this.timeout)
  }
}
