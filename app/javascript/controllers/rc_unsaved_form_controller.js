// Guard edited purchase, policy and reminder forms without persisting personal data.
import { Controller } from "@hotwired/stimulus"

const origins = new Map()
const traversalDrafts = new Map()
const ORIGIN_TTL = 120000

// Memory only, never sessionStorage/localStorage. Clear on sign-out or account change.
if (typeof document !== "undefined") {
  document.addEventListener("turbo:load", () => {
    const account = document.body?.dataset.rcUiAccount
    for (const key of traversalDrafts.keys()) {
      if (!account || !key.startsWith(account + ":")) traversalDrafts.delete(key)
    }
    for (const key of origins.keys()) {
      if (!account || !key.startsWith(account + ":")) origins.delete(key)
    }
  })
  window.addEventListener("pagehide", () => {
    traversalDrafts.clear()
    origins.clear()
  })
}

export default class extends Controller {
  static values = { recovered: Boolean, returnUrl: String, parentDraft: Boolean, originScope: String }
  static targets = ["dirtyStatus", "cancelLink"]

  connect() {
    this.baseline = this.snapshot()
    this.submitting = false
    this.updateStatus()
    this.resolveCancelLink()
    this.restoreTraversalDraft()
    this.historyGuard = event => this.guardHistory(event)
    this.historyFallback = () => this.rememberTraversalDraft()
    if (typeof window !== "undefined") {
      this.connectedLocation = window.location?.pathname + (window.location?.search || "")
      this.navigationError = () => { if (this.departure && !this.departureSignal) this.navigationFailed() }
      window.navigation?.addEventListener("navigate", this.historyGuard)
      window.navigation?.addEventListener("navigateerror", this.navigationError)
      window.addEventListener?.("popstate", this.historyFallback, true)
    }
  }

  disconnect() {
    this.clearDeparture()
    if (typeof window !== "undefined") {
      window.navigation?.removeEventListener("navigate", this.historyGuard)
      window.navigation?.removeEventListener("navigateerror", this.navigationError)
      window.removeEventListener?.("popstate", this.historyFallback, true)
    }
  }

  // Cancel only traversals that the browser explicitly allows us to cancel.
  // Noncancelable cross-document traversals retain the existing beforeunload guard.
  guardHistory(event) {
    // Internal history bookkeeping is not a user Back/Forward gesture.
    if (event.navigationType !== "traverse" || !event.cancelable || event.userInitiated === false) return
    if (event.destination?.url && window.location?.href) {
      const destination = new URL(event.destination.url)
      if (destination.origin === window.location.origin && destination.pathname === window.location.pathname && destination.search === window.location.search && destination.hash !== window.location.hash) return
    }
    if (this.responseNavigation(event.destination?.url)) return
    this.discard(event)
  }

  get traversalKey() {
    if (!this.originScopeValue || !this.element.action || this.parentDraftValue) return null
    const action = new URL(this.element.action, window.location.href)
    return action.origin === window.location.origin ? `${this.originScopeValue}:${action.pathname}` : null
  }

  // Browsers may disallow canceling their Back gesture. Offer recovery of editable
  // values if the shopper reopens the same form in this tab; never keep credentials.
  rememberTraversalDraft() {
    if (this.connectedLocation === window.location.pathname + window.location.search ||
        this.submitting || !this.dirty() || !this.element.isConnected) return
    const key = this.traversalKey
    if (!key) return
    const fields = Array.from(this.element.elements)
      .filter(field => field.name && !field.disabled && ["text", "number", "date", "select-one", "checkbox", "radio"].includes(field.type))
      .map(field => ({ name: field.name, type: field.type, value: field.value, checked: field.checked }))
    traversalDrafts.set(key, { fields, savedAt: Date.now() })
  }

  restoreTraversalDraft() {
    if (!this.originScopeValue || typeof window === "undefined") return
    const key = this.traversalKey
    if (!key) return
    const draft = traversalDrafts.get(key)
    traversalDrafts.delete(key)
    if (!draft || this.recoveredValue || Date.now() - draft.savedAt > ORIGIN_TTL) return
    if (!window.confirm("Restore unsaved changes from your previous browser navigation?")) return
    for (const field of Array.from(this.element.elements)) {
      const saved = draft.fields.find(item => item.name === field.name && item.type === field.type)
      if (!saved || field.disabled) continue
      if (["checkbox", "radio"].includes(field.type)) field.checked = saved.checked
      else field.value = saved.value
      field.dispatchEvent(new Event("change", { bubbles: true }))
    }
    this.recoveredValue = true
    this.updateStatus()
  }

  resolveCancelLink() {
    if (!this.hasCancelLinkTarget) return
    const current = new URL(window.location.href)
    const permitted = value => {
      try {
        const url = new URL(value, current)
        return url.origin === current.origin && ["/dashboard", "/history"].includes(url.pathname) ? url.pathname + url.search : null
      } catch (_) { return null }
    }
    const key = `${this.originScopeValue}:${new URL(this.element.action, current).pathname}`
    const previous = origins.get(key)
    const source = permitted(current.href) || (document.referrer && permitted(document.referrer)) ||
      (previous && Date.now() - previous.savedAt <= ORIGIN_TTL ? previous.path : null)
    // A direct standalone visit has a safe Dashboard fallback; the editor also links to History.
    if (source) {
      this.cancelLinkTarget.href = source
      origins.set(key, { path: source, savedAt: Date.now() })
    }
    for (const [id, value] of origins) {
      if (Date.now() - value.savedAt > ORIGIN_TTL) origins.delete(id)
    }
  }

  snapshot() {
    return JSON.stringify(Array.from(this.element.elements)
      .filter(field => field.name && !field.disabled && ["text", "number", "date", "select-one", "checkbox", "radio"].includes(field.type))
      .map(field => [field.name, field.value, Boolean(field.validity?.badInput),
        ["checkbox", "radio"].includes(field.type) ? field.checked : null]))
  }

  dirty() {
    return this.recoveredValue || this.snapshot() !== this.baseline
  }

  updateStatus(event) {
    if (event && this.departure) this.navigationFailed()
    if (this.hasDirtyStatusTarget) this.dirtyStatusTarget.hidden = !this.dirty()
  }

  markClean() {
    this.clearDeparture()
    if (this.originScopeValue && typeof window !== "undefined") traversalDrafts.delete(this.traversalKey)
    this.recoveredValue = false
    this.baseline = this.snapshot()
    this.updateStatus()
  }

  preventDuplicate(event) {
    if (this.submitting) event.preventDefault()
  }

  start() {
    if (this.departure) this.navigationFailed()
    this.responseUrl = null
    this.submitting = true
  }

  beforeResponse(event) {
    if (event.target !== this.element) return
    const response = event.detail?.fetchResponse?.response
    if (!response?.url) return
    // Turbo may render a validation response or follow an existing handoff redirect.
    // This is not a request to discard the submitted values.
    this.responseUrl = response.url
    this.responseAt = Date.now()
  }

  responseNavigation(url) {
    if (!url || !this.responseUrl || Date.now() - this.responseAt > 2000) return false
    return new URL(url, document.baseURI).href === new URL(this.responseUrl, document.baseURI).href
  }

  finish(event) {
    this.submitting = false
    if (event.detail.success) this.markClean()
    else this.updateStatus()
  }

  discard(event) {
    if (this.submitting) {
      event.preventDefault()
      return
    }

    if (!this.dirty() && !this.parentDraftValue) return

    if (window.confirm("Discard unsaved changes?")) this.approveDeparture(event)
    else event.preventDefault()
  }

  returningToPurchase(url) {
    return this.hasReturnUrlValue && new URL(this.returnUrlValue, document.baseURI).href === new URL(url, document.baseURI).href
  }

  returnToPurchase(event) {
    if (this.submitting || (this.dirty() && !window.confirm("Discard unsaved store policy changes?"))) {
      event.preventDefault()
      return
    }
    // The server restores the parent purchase draft; only policy edits are discarded here.
    this.approveDeparture(event)
  }

  // Approval is for the current departure only, not a successful save.
  // If the form remains on screen after a failed navigation, restore its
  // original baseline and the server-managed parent-draft protection.
  departureUrl(event) {
    const value = event?.detail?.url || event?.destination?.url || event?.target?.closest?.("a[href]")?.href
    if (!value) return null
    try { const url = new URL(value, document.baseURI); url.hash = ""; return url.href } catch (_) { return null }
  }

  approveDeparture(event) {
    if (this.departure) return
    const checkpoint = { baseline: this.baseline, recovered: this.recoveredValue, parentDraft: this.parentDraftValue, url: this.departureUrl(event) }
    this.markClean()
    this.parentDraftValue = false
    this.departure = checkpoint
    this.armDepartureFallback()
    this.checkCanceled(event)
  }

  checkCanceled(event) {
    const checkpoint = this.departure
    if (!checkpoint || !event || event.type !== "turbo:before-visit") return
    queueMicrotask(() => {
      if (this.departure === checkpoint && event.defaultPrevented && !this.departureSignal) this.navigationFailed()
    })
  }

  armDepartureFallback() {
    clearTimeout(this.departureTimer)
    const checkpoint = this.departure
    this.departureTimer = setTimeout(() => { if (this.departure === checkpoint) this.navigationFailed() }, 10000)
    this.departureTimer?.unref?.()
  }

  departureRequest(event) {
    const checkpoint = this.departure
    if (!checkpoint || this.departureSignal) return
    const frame = this.element.closest?.("turbo-frame")
    if (event.target !== frame && event.target !== document.documentElement && event.target !== document) return
    const options = event.detail?.fetchOptions
    if ((options?.method || "GET").toUpperCase() !== "GET") return
    const purpose = new Headers(options?.headers).get("X-Sec-Purpose")
    if (purpose === "prefetch") return
    const url = this.departureUrl(event)
    if (!checkpoint.url || url !== checkpoint.url) return
    const signal = options?.signal
    if (!signal) return
    clearTimeout(this.departureTimer)
    this.departureSignal = signal
    this.departureTarget = event.target
    this.departureAbort = () => {
      if (this.departure === checkpoint && this.departureSignal === signal) this.navigationFailed()
    }
    signal.addEventListener("abort", this.departureAbort, { once: true })
    if (signal.aborted) this.departureAbort()
  }

  departureResponse(event) {
    if (!this.departure || !this.departureSignal || event.target !== this.departureTarget) return
    const response = event.detail?.fetchResponse?.response
    if (!response?.url || response.redirected || this.departureUrl({ detail: { url: response.url } }) !== this.departure.url) return
    this.armDepartureFallback()
  }

  departureRendered(event) {
    if (!this.departure || !this.element.isConnected || !this.departureSignal) return
    if (event.type === "turbo:frame-load" && event.target !== this.departureTarget) return
    if (event.type === "turbo:load" && this.departureTarget !== document.documentElement && this.departureTarget !== document) return
    this.navigationFailed()
  }

  clearDeparture() {
    clearTimeout(this.departureTimer)
    this.departureTimer = null
    this.departureSignal?.removeEventListener("abort", this.departureAbort)
    this.departureSignal = this.departureAbort = this.departureTarget = null
    this.departure = null
  }

  navigationFailed(event) {
    if (!this.departure) return
    if (event) {
      const request = event.detail?.request
      const signal = request?.fetchOptions?.signal
      if (!this.departureSignal || signal !== this.departureSignal) return
    }
    const checkpoint = this.departure
    this.clearDeparture()
    this.baseline = checkpoint.baseline
    this.recoveredValue = checkpoint.recovered
    this.parentDraftValue = checkpoint.parentDraft
    this.updateStatus()
  }

  resumeProtection() {
    // A new user gesture while the same form is still mounted is not part
    // of the previously approved departure.
    if (this.departure) this.navigationFailed()
  }

  beforeLink(event) {
    if (event.type === "click" && (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)) return
    const url = event.detail?.url || event.target?.closest?.("a[href]")?.href
    if (!url || event.defaultPrevented) return
    const link = event.target?.closest?.("a[href]")
    if (link && (link.hasAttribute("download") || (link.target && link.target !== "_self"))) return
    this.responseUrl = null
    if (this.returningToPurchase(url)) {
      this.returnToPurchase(event)
      return
    }
    if (!link || (link.hasAttribute("data-modal-dismiss") && link.closest?.("dialog[open]"))) return
    const target = new URL(url, document.baseURI)
    const current = new URL(window.location.href)
    if (target.origin === current.origin && target.pathname === current.pathname && target.search === current.search && target.hash) return
    this.discard(event)
  }

  beforeVisit(event) {
    if (event.defaultPrevented) { this.checkCanceled(event); return }
    if (this.responseNavigation(event.detail.url)) return
    if (this.departure && this.departure.url === this.departureUrl(event)) { this.checkCanceled(event); return }
    if (this.returningToPurchase(event.detail.url)) {
      this.returnToPurchase(event)
      return
    }
    if (!this.submitting) this.discard(event)
  }

  beforeOtherSubmit(event) {
    if (!event.defaultPrevented && event.target !== this.element) this.discard(event)
  }

  beforeUnload(event) {
    if (this.submitting || (!this.dirty() && !this.parentDraftValue)) return

    event.preventDefault()
    event.returnValue = ""
  }
}
