import { Controller } from "@hotwired/stimulus"

export default class extends Controller {
  start() {
    this.pending = true
    this.element.setAttribute("aria-busy", "true")
  }

  finish() {
    this.pending = false
    this.element.removeAttribute("aria-busy")
  }

  block(event) {
    if (!this.pending) return
    if (event.type === "submit" || event.target.closest("a, button, input[type=submit], summary")) event.preventDefault()
  }
}
