// Keep the highlighted account settings section aligned with the selected anchor.
import { Controller } from "@hotwired/stimulus"

export default class extends Controller {
  static values = { defaultSection: { type: String, default: "#account" } }

  connect() {
    const feedback = document.getElementById("deadline-alerts-feedback")
    if (feedback) {
      this.highlight("#alerts")
      // Turbo can scroll after replacing the form response.
      requestAnimationFrame(() => {
        if (!feedback.isConnected) return
        feedback.closest("section").scrollIntoView({ behavior: "instant" })
        feedback.focus({ preventScroll: true })
      })
    } else {
      this.sync()
    }
  }

  sync() {
    this.highlight(window.location.hash || this.defaultSectionValue)
  }

  activate(event) {
    const link = event.target.closest('a[href^="#"]')
    if (link) this.highlight(link.getAttribute("href"))
  }

  highlight(hash) {
    this.element.querySelectorAll('a[href^="#"]').forEach(link => {
      const selected = link.getAttribute("href") === hash
      link.classList.toggle("active", selected)
      if (selected) {
        link.setAttribute("aria-current", "location")
      } else {
        link.removeAttribute("aria-current")
      }
    })
  }
}
