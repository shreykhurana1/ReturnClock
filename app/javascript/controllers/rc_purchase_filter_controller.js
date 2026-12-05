// Search, filter and paginate only the records already rendered by Rails.
import { Controller } from "@hotwired/stimulus"

const FILTERS = ["all", "refunded", "keeping", "expired"]
const MAX_AGE_MS = 120000
const SEARCH_MAX_AGE_MS = 30 * 60 * 1000
const SEARCH_PREFIX = "returnclock:list-search:"
const FILTER_PREFIX = "returnclock:list-filter:"

// Search text stays in the current tab, not in request URLs. Drop other
// accounts' transient list state when signing out or changing accounts.
function clearOtherAccounts() {
  const account = document.body?.dataset.rcUiAccount
  try {
    for (let i = sessionStorage.length - 1; i >= 0; i--) {
      const key = sessionStorage.key(i)
      const prefix = [SEARCH_PREFIX, FILTER_PREFIX].find(value => key?.startsWith(value))
      if (prefix && (!account || !key.startsWith(prefix + account + ":"))) sessionStorage.removeItem(key)
    }
  } catch (_) { /* Storage is optional. */ }
}

if (typeof document !== "undefined") {
  document.addEventListener("turbo:load", clearOtherAccounts)
  clearOtherAccounts()
}

export default class extends Controller {
  static targets = ["controls", "card", "button", "empty", "count", "query", "clear", "pagination", "previous", "next", "pageStatus", "groupHeading", "reset"]
  static values = { pageSize: Number, scope: String }

  connect() {
    this.originalCount = this.hasCountTarget ? (this.countTarget.dataset.originalCount || this.countTarget.textContent) : ""
    if (this.hasCountTarget) this.countTarget.dataset.originalCount = this.originalCount
    this.searchExpanded = new Map()
    this.state = this.readState()
    this.render()
    this.controlsTargets.forEach(control => { control.hidden = false })
  }

  get storageKey() {
    return `${FILTER_PREFIX}${this.scopeValue}:${window.location.pathname}`
  }

  get searchStorageKey() {
    return `${SEARCH_PREFIX}${this.scopeValue}:${window.location.pathname}`
  }

  readSearch() {
    try {
      const saved = JSON.parse(sessionStorage.getItem(this.searchStorageKey))
      if (saved && typeof saved.query === "string" && Number.isFinite(saved.savedAt) && Date.now() - saved.savedAt >= 0 && Date.now() - saved.savedAt <= SEARCH_MAX_AGE_MS) return saved.query
      sessionStorage.removeItem(this.searchStorageKey)
    } catch (_) { /* Search still works without storage. */ }
    return ""
  }

  saveSearch(query) {
    try {
      if (query) sessionStorage.setItem(this.searchStorageKey, JSON.stringify({ query, savedAt: Date.now() }))
      else sessionStorage.removeItem(this.searchStorageKey)
    } catch (_) { /* Search still works without storage. */ }
  }

  readState() {
    const params = new URL(window.location.href).searchParams
    let saved
    try {
      saved = JSON.parse(sessionStorage.getItem(this.storageKey))
      sessionStorage.removeItem(this.storageKey)
    } catch (_) {
      // The URL still restores filters when storage is unavailable.
    }
    const explicit = ["filter", "q", "page"].some(key => params.has(key))
    const confirmed = this.element.querySelector(".rc-alert[role=status]")?.textContent.trim()
    const successful = ["Purchase added.", "Purchase updated.", "Purchase deleted.", "Store return policy created.", "Store policy updated. Existing purchase deadlines are unchanged.", "Store policy deleted."].includes(confirmed)
    const fallback = successful && !explicit && saved && Number.isFinite(saved.savedAt) && Date.now() - saved.savedAt >= 0 && Date.now() - saved.savedAt <= MAX_AGE_MS ? saved : {}
    // A successful create confirms a save, not the identity of a rendered card.
    // Concurrent changes can produce even a single misleading new ID.
    if (confirmed === "Purchase added." && !explicit) {
      return { filter: "all", query: "", page: 1 }
    }
    const filter = params.get("filter") || fallback.filter || "all"
    const query = this.hasQueryTarget ? String(params.get("q") ?? fallback.query ?? this.readSearch()).slice(0, 255) : ""
    const page = Number(params.get("page") || fallback.page || 1)
    return { filter: this.pageSizeValue && FILTERS.includes(filter) ? filter : "all", query, page: Number.isSafeInteger(page) ? Math.max(1, page) : 1 }
  }

  search(event) {
    event.preventDefault()
    this.state.query = this.queryTarget.value.trim().slice(0, 255)
    this.state.page = 1
    this.render()
  }

  clear() {
    this.state.query = ""
    this.state.page = 1
    this.render()
    if (this.hasQueryTarget) this.queryTarget.focus()
  }

  filter(event) {
    this.state.filter = event.currentTarget.dataset.rcPurchaseFilterValue
    this.state.page = 1
    this.render()
  }

  reset() {
    this.state = { filter: "all", query: "", page: 1 }
    this.render()
  }

  revealUpdated(event) {
    const card = this.cardTargets.find(record => record.id === event.currentTarget.dataset.purchaseId)
    if (!card) return
    this.revealCard(card)
    const notice = event.currentTarget.closest(".rc-updated-purchase")
    if (notice) notice.hidden = true
  }

  revealCard(card) {
    const index = this.cardTargets.indexOf(card)
    this.state = { filter: "all", query: "", page: this.pageSizeValue ? Math.floor(index / this.pageSizeValue) + 1 : 1 }
    this.render()
    const details = card.closest("details.rc-expand")
    if (details) details.open = true
    const heading = card.querySelector("h2")
    if (heading) {
      heading.tabIndex = -1
      heading.focus({ preventScroll: true })
    }
    card.scrollIntoView({ block: "nearest" })
  }

  previous() {
    this.state.page = Math.max(1, this.state.page - 1)
    this.render()
  }

  next() {
    this.state.page += 1
    this.render()
  }

  render() {
    const { filter, query } = this.state
    const term = query.toLowerCase()
    const matches = this.cardTargets.filter(card =>
      (filter === "all" || card.dataset.status === filter) &&
      (card.dataset.searchText || "").toLowerCase().includes(term))
    const size = this.pageSizeValue || Math.max(1, matches.length)
    const pages = Math.max(1, Math.ceil(matches.length / size))
    this.totalPages = pages
    this.state.page = Math.min(this.state.page, pages)
    const start = (this.state.page - 1) * size
    const visible = new Set(matches.slice(start, start + size))

    this.cardTargets.forEach(card => { card.hidden = !visible.has(card) })
    this.buttonTargets.forEach(button => {
      const active = button.dataset.rcPurchaseFilterValue === filter
      button.classList.toggle("active", active)
      button.setAttribute("aria-pressed", String(active))
    })
    if (this.hasEmptyTarget) {
      this.emptyTarget.hidden = matches.length !== 0
      if (this.pageSizeValue) this.emptyTarget.textContent = query
        ? (filter === "all" ? "No purchases match your search." : "No purchases match your search and filter.")
        : "No purchases match this status."
    }
    if (this.hasResetTarget) this.resetTarget.hidden = filter === "all" && !query
    if (this.hasQueryTarget) this.queryTarget.value = query
    if (this.hasClearTarget) this.clearTarget.hidden = !query
    if (this.hasCountTarget) {
      const total = this.cardTargets.length
      if (this.pageSizeValue || this.countTarget.dataset.simpleCount === "true") {
        this.countTarget.textContent = `${matches.length} ${matches.length === 1 ? "record" : "records"}`
      } else {
        this.countTarget.textContent = query
          ? `Showing ${matches.length} of ${total} ${total === 1 ? "record" : "records"}${pages > 1 ? ` · ${start + 1}–${start + visible.size} on this page` : ""}`
          : this.originalCount
      }
    }
    if (this.hasPaginationTarget) {
      this.paginationTarget.hidden = pages <= 1
      this.previousTarget.disabled = this.state.page <= 1
      this.nextTarget.disabled = this.state.page >= pages
      this.pageStatusTarget.textContent = `Page ${this.state.page} of ${pages}`
    }

    // Search results inside the Dashboard's existing expandable groups must be reachable.
    this.element.querySelectorAll("details.rc-expand").forEach(details => {
      const count = Array.from(details.querySelectorAll("[data-rc-purchase-filter-target~=card]")).filter(card => visible.has(card)).length
      const hasMatch = count > 0
      const label = details.querySelector("[data-more-count]")
      if (label) label.textContent = `Show ${count} more ${count === 1 ? "record" : "records"}`
      details.hidden = !hasMatch
      if (query && hasMatch) {
        if (!this.searchExpanded.has(details)) this.searchExpanded.set(details, details.open)
        details.open = true
      } else if (!query && this.searchExpanded.has(details)) {
        details.open = this.searchExpanded.get(details)
        this.searchExpanded.delete(details)
      }
    })
    this.element.querySelectorAll(".rc-refund-group").forEach(group => {
      group.hidden = !Array.from(group.querySelectorAll("[data-rc-purchase-filter-target~=card]")).some(card => visible.has(card))
    })
    this.groupHeadingTargets.forEach(heading => {
      heading.hidden = !matches.some(card => ["active", "returning"].includes(card.dataset.status))
    })
    this.writeUrl()
  }

  writeUrl() {
    const url = new URL(window.location.href)
    const { filter, query, page } = this.state
    if (filter === "all") url.searchParams.delete("filter")
    else url.searchParams.set("filter", filter)
    this.saveSearch(query)
    // Remove legacy query parameters; never write a new search term to a URL.
    url.searchParams.delete("q")
    if (this.pageSizeValue && page > 1) url.searchParams.set("page", String(page))
    else url.searchParams.delete("page")
    if (url.href !== window.location.href) window.history.replaceState(window.history.state, "", url)
  }

  remember(event) {
    const form = event.target
    if (!form.matches("form")) return
    const submitter = event.detail?.formSubmission?.submitter
    const destination = new URL(submitter?.getAttribute("formaction") || form.action, document.baseURI)
    if (destination.origin !== window.location.origin || !/^\/(purchases|store_policies)(\/\d+)?$/.test(destination.pathname)) return
    try {
      this.pendingForm = form
      this.pendingKey = this.storageKey
      this.pendingSnapshot = JSON.stringify({ ...this.state, savedAt: Date.now() })
      sessionStorage.setItem(this.pendingKey, this.pendingSnapshot)
    } catch (_) {
      // No new server requests are needed to preserve the list.
    }
  }

  finish(event) {
    if (event.target !== this.pendingForm) return
    const response = event.detail?.fetchResponse?.response
    const sameList = response?.redirected && new URL(response.url, document.baseURI).pathname === this.pendingKey.split(":").pop()
    if (!event.detail?.success || !sameList) {
      try {
        if (sessionStorage.getItem(this.pendingKey) === this.pendingSnapshot) sessionStorage.removeItem(this.pendingKey)
      } catch (_) { /* Storage is optional. */ }
    }
    this.pendingForm = this.pendingSnapshot = this.pendingKey = null
  }
}
