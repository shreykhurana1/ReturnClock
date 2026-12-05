// Preserve only transient UI position and requested status; the server decides all mutations.
import { Controller } from "@hotwired/stimulus"

const MAX_AGE_MS = 120000
const NOTICES = {
  keeping: "Marked as kept; view it in History.",
  returning: "Return started; check your return deadline.",
  shipped_back: "Marked as shipped back; awaiting refund.",
  refund_pending: "Awaiting refund.",
  refunded: "Marked as refunded; view it in History."
}

export default class extends Controller {
  static values = { scope: String }
  static targets = ["hiddenNotice", "hiddenMessage", "revealButton"]

  get storageKey() {
    return `returnclock:list-position:${this.scopeValue}`
  }

  connect() {
    let saved
    try {
      saved = JSON.parse(sessionStorage.getItem(this.storageKey))
      sessionStorage.removeItem(this.storageKey)
    } catch (_) {
      return
    }

    if (!saved || !Number.isFinite(saved.savedAt) || Date.now() - saved.savedAt > MAX_AGE_MS || Date.now() < saved.savedAt) return

    const card = document.getElementById(saved.cardId)
    // Only supplement the original success notice if the returned card confirms the requested change.
    const notice = this.element.querySelector(".rc-alert[role=status]")
    const confirmed = notice?.textContent.trim()
    if (!["Purchase updated.", "Purchase deleted."].includes(confirmed)) return
    if (notice?.textContent.trim() === "Purchase updated." && card?.dataset.status === saved.status && saved.status !== saved.previousStatus && NOTICES[saved.status]) {
      notice.textContent = `Purchase updated. ${NOTICES[saved.status]}`
    }
    if (confirmed === "Purchase updated." && card && this.hasHiddenNoticeTarget) {
      requestAnimationFrame(() => {
        if (!card.hidden) return
        this.hiddenMessageTarget.textContent = "The updated purchase is outside your current filter, search, or page."
        this.revealButtonTarget.dataset.purchaseId = card.id
        this.hiddenNoticeTarget.hidden = false
      })
    }
    if (saved.path !== window.location.pathname) return

    this.element.querySelectorAll("details.rc-expand[id]").forEach(details => {
      if (Array.isArray(saved.expanded) && saved.expanded.includes(details.id) && !details.hidden) details.open = true
    })
    const collapsed = card?.closest("details.rc-expand")
    if (collapsed && !card.hidden && !collapsed.hidden) collapsed.open = true
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (card && !card.hidden && Number.isFinite(saved.offset)) window.scrollTo(0, window.scrollY + card.getBoundingClientRect().top - saved.offset)
      else if (Number.isFinite(saved.y)) window.scrollTo(0, saved.y)
    }))
  }

  hideNotice() {
    if (this.hasHiddenNoticeTarget) this.hiddenNoticeTarget.hidden = true
  }

  remember(event) {
    const form = event.target
    if (!form.matches("form")) return
    const destination = new URL(event.detail?.formSubmission?.submitter?.getAttribute("formaction") || form.action, document.baseURI)
    if (destination.origin !== window.location.origin || !/^\/purchases\/\d+$/.test(destination.pathname)) return

    const cardId = `purchase_${destination.pathname.split("/").pop()}`
    const card = document.getElementById(cardId)
    const status = new FormData(form).get("purchase[status]")
    try {
      this.pendingForm = form
      this.pendingKey = this.storageKey
      this.pendingSnapshot = JSON.stringify({
        path: window.location.pathname,
        y: window.scrollY,
        cardId,
        status: Object.hasOwn(NOTICES, status) ? status : null,
        previousStatus: card?.dataset.status,
        offset: card?.getBoundingClientRect().top,
        expanded: Array.from(this.element.querySelectorAll("details.rc-expand[open][id]"), details => details.id),
        savedAt: Date.now()
      })
      sessionStorage.setItem(this.pendingKey, this.pendingSnapshot)
    } catch (_) {
      // No storage is required for purchase operations themselves.
    }
  }

  finish(event) {
    if (event.target !== this.pendingForm) return
    const response = event.detail?.fetchResponse?.response
    if (!event.detail?.success || !response?.redirected) {
      try {
        if (sessionStorage.getItem(this.pendingKey) === this.pendingSnapshot) sessionStorage.removeItem(this.pendingKey)
      } catch (_) { /* Storage is optional. */ }
    }
    this.pendingForm = this.pendingSnapshot = this.pendingKey = null
  }
}
