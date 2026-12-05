import { Controller } from "@hotwired/stimulus"

const PAGE_STEPS = {
  history: {
    selector: ".rc-topnav a[href='/history']",
    title: "Find completed records",
    description: "History shows kept, refunded and expired items. Use its search and filters when records exist."
  },
  store_policies: {
    selector: ".rc-topnav a[href='/store_policies']",
    title: "Store policies",
    description: "Save each store's return window once, then reuse it for every purchase. You can also create a policy inside the purchase editor."
  }
}

const NEXT_PAGE = { history: "store_policies", store_policies: null }
const PREVIOUS_PAGE = { store_policies: "history", history: "dashboard" }

export default class extends Controller {
  static targets = ["panel", "progress", "title", "description", "previous", "next", "status"]

  connect() {
    this.onResize = () => this.position()
    this.onOutsideAction = event => this.blockOutsideAction(event)
    this.onKey = event => this.keepFocus(event)
    window.addEventListener("resize", this.onResize)
    document.addEventListener("click", this.onOutsideAction, true)
    document.addEventListener("submit", this.onOutsideAction, true)
    document.addEventListener("keydown", this.onKey, true)
    document.addEventListener("auxclick", this.onOutsideAction, true)
    document.addEventListener("contextmenu", this.onOutsideAction, true)
    this.onFocus = event => {
      if (this.highlight && !this.panelTarget.contains(event.target)) this.titleTarget.focus({ preventScroll: true })
    }
    document.addEventListener("focusin", this.onFocus, true)
    this.maybeAutoStart()
  }

  maybeAutoStart() {
    if (document.documentElement.hasAttribute("data-turbo-preview")) return
    const url = new URL(window.location.href)
    const pageId = url.searchParams.get("tour")
    if (PAGE_STEPS[pageId]) {
      this.resumePage(url, pageId)
      return
    }
    if (!this.element.closest(".rc-dashboard")) return
    const requested = pageId === "1"
    const newAccount = this.element.dataset.autoStart === "true"
    if (!requested && !newAccount) return
    if (requested) {
      const step = parseInt(url.searchParams.get("step") || "0", 10)
      this.startStep = step > 0 ? step - 1 : 0
      url.searchParams.delete("tour")
      url.searchParams.delete("step")
      window.history.replaceState(window.history.state, "", url)
    }
    requestAnimationFrame(() => {
      if (this.panelTarget.hidden) this.start()
    })
  }

  resumePage(url, pageId) {
    const step = Math.max(1, parseInt(url.searchParams.get("step") || "3", 10))
    const total = Math.max(step, parseInt(url.searchParams.get("total") || "3", 10))
    const next = url.searchParams.get("next")
    const meta = PAGE_STEPS[pageId]
    const element = document.querySelector(meta.selector)
    if (!element) return
    this.steps = Array.from({ length: total }, () => [null, null, "", ""])
    this.steps[step - 1] = [pageId, element, meta.title, meta.description]
    this.index = step - 1
    this.resumed = true
    this.resumedNext = next && PAGE_STEPS[next] ? next : null
    this.currentPage = pageId
    this.panelTarget.hidden = false
    this.isolatePage()
    this.show()
    url.searchParams.delete("tour")
    url.searchParams.delete("step")
    url.searchParams.delete("total")
    url.searchParams.delete("next")
    window.history.replaceState(window.history.state, "", url)
  }

  visible(element) {
    return element && element.isConnected && !element.closest("[hidden]") && element.getClientRects().length > 0
  }

  start() {
    this.stop(false)
    this.statusTarget.textContent = ""
    this.element.dataset.autoStart = "false"
    this.resumed = false
    this.resumedNext = null
    this.currentPage = null
    const dashboard = this.element.closest(".rc-dashboard")
    const card = Array.from(dashboard.querySelectorAll(".purchase-card")).find(element => this.visible(element))
    // Highlight individual controls, not a whole multi-row card or stat grid.
    const candidates = [
      ["add", dashboard.querySelector(".rc-page-heading a.rc-btn"), "Add a purchase", "Record a real purchase and its store policy. You can create a policy inside the editor."],
      ["overview", dashboard.querySelector(".rc-stat-grid .rc-stat"), "Your overview", "This overview shows tracked purchases, active purchases due within seven days, money at risk and the original value of items marked refunded, excluding examples."],
      ["deadline", card?.querySelector("[data-field=return-deadline]")?.nextElementSibling, "Return deadline", "Check the calculated deadline against the actual store policy."],
      ["status", card?.querySelector(".rc-quick-actions button") || card?.querySelector(".rc-status-trigger"), "Update the status", "Use the available status actions when you decide to keep, return or finish a refund. This tour will not activate them."],
      ["manage", card?.querySelector(".rc-card-actions a[href]"), "Manage a purchase", "Use Edit to update details. The purchase card also has a separate Delete action; only change real information."],
      ["history", document.querySelector(".rc-topnav a[href='/history']"), "Find completed records", "History shows kept, refunded and expired items. Use its search and filters when records exist."],
      ["store_policies", document.querySelector(".rc-topnav a[href='/store_policies']"), "Store policies", "Save each store's return window once, then reuse it for every purchase. You can also create a policy inside the purchase editor."]
    ]
    this.steps = candidates.filter(([, element]) => this.visible(element))
    if (!this.steps.length) return
    this.index = Math.min(Math.max(this.startStep || 0, 0), this.steps.length - 1)
    this.startStep = 0
    this.panelTarget.hidden = false
    this.isolatePage()
    this.show()
  }

  show() {
    this.highlight?.classList.remove("rc-tour-highlight")
    const [id, element, title, description] = this.steps[this.index]
    if (!this.visible(element)) {
      this.stop()
      this.statusTarget.textContent = "The highlighted control is no longer visible. Reopen the tour to continue."
      return
    }
    this.highlight = element
    element.classList.add("rc-tour-highlight")
    this.panelTarget.dataset.tourStep = id
    this.progressTarget.textContent = `Step ${this.index + 1} of ${this.steps.length}`
    this.titleTarget.textContent = title
    this.descriptionTarget.textContent = description
    this.previousTarget.disabled = this.index === 0
    this.nextTarget.textContent = this.index === this.steps.length - 1 ? "Finish tour" : "Next"
    this.panelTarget.scrollTop = 0
    element.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" })
    this.position()
    this.titleTarget.focus({ preventScroll: true })
  }

  isolatePage() {
    // Inert sibling branches, not the panel or its ancestors. Keep the real
    // target visible for instruction while removing background interactions
    // from keyboard and accessibility navigation. Restore prior values.
    this.isolated = []
    for (let node = this.panelTarget; node && node !== document.body; node = node.parentElement) {
      for (const sibling of node.parentElement.children) {
        if (sibling === node || sibling.inert) continue
        sibling.inert = true
        this.isolated.push(sibling)
      }
    }
  }

  releasePage() {
    for (const element of this.isolated || []) element.inert = false
    this.isolated = []
  }

  position() {
    if (!this.highlight || this.panelTarget.hidden) return
    const panel = this.panelTarget, gap = 16, margin = 16
    const width = document.documentElement.clientWidth, height = window.innerHeight
    const clamp = (value, min, max) => Math.max(min, Math.min(max, value))
    const rect = this.highlight.getBoundingClientRect()
    // The panel lives inside the tour section, so positioning it in section
    // coordinates keeps it glued to the highlighted control while the page
    // scrolls instead of floating over the viewport.
    const anchor = this.element.getBoundingClientRect()
    const space = {
      bottom: height - margin - rect.bottom - gap,
      top: rect.top - margin - gap,
      left: rect.left - margin - gap,
      right: width - margin - rect.right - gap
    }
    const horizontal = Math.min(420, width - 2 * margin)
    const order = panel.dataset.tourStep === "overview" ? ["top", "bottom", "left", "right"] : ["bottom", "top", "left", "right"]

    panel.style.right = "auto"
    panel.style.bottom = "auto"

    for (const side of order) {
      if (side === "bottom" || side === "top") {
        if (space[side] < 96) continue
        panel.dataset.placement = side
        panel.style.width = horizontal + "px"
        panel.style.maxWidth = horizontal + "px"
        panel.style.maxHeight = Math.min(Math.max(96, height * .45), space[side]) + "px"
        const box = panel.getBoundingClientRect()
        const viewportLeft = clamp(rect.left, margin, Math.max(margin, width - margin - box.width))
        const viewportTop = side === "bottom" ? rect.bottom + gap : rect.top - gap - box.height
        panel.style.left = (viewportLeft - anchor.left) + "px"
        panel.style.top = (viewportTop - anchor.top) + "px"
        return
      }

      if (space[side] < 200) continue
      panel.dataset.placement = side
      const panelWidth = Math.min(420, space[side])
      panel.style.width = panelWidth + "px"
      panel.style.maxWidth = panelWidth + "px"
      panel.style.maxHeight = (height - 2 * margin) + "px"
      const box = panel.getBoundingClientRect()
      const viewportTop = clamp(rect.top, margin, Math.max(margin, height - margin - box.height))
      const viewportLeft = side === "right" ? rect.right + gap : rect.left - gap - box.width
      panel.style.top = (viewportTop - anchor.top) + "px"
      panel.style.left = (viewportLeft - anchor.left) + "px"
      return
    }

    panel.dataset.placement = "bottom"
    panel.style.width = horizontal + "px"
    panel.style.maxWidth = horizontal + "px"
    panel.style.maxHeight = Math.max(96, height * .45) + "px"
    const box = panel.getBoundingClientRect()
    panel.style.left = (clamp(rect.left, margin, Math.max(margin, width - margin - box.width)) - anchor.left) + "px"
    panel.style.top = (rect.bottom + gap - anchor.top) + "px"
  }

  blockOutsideAction(event) {
    if (!this.highlight || this.panelTarget.hidden || this.panelTarget.contains(event.target)) return
    // No actual navigation, submit or purchase action while in teaching mode.
    // Scrolling and normal text selection remain available.
    if (["submit", "contextmenu", "auxclick"].includes(event.type) || event.target.closest?.("a, button, input, select, textarea, summary, label, [role=button]")) {
      event.preventDefault()
      event.stopImmediatePropagation()
    }
  }

  keepFocus(event) {
    if (!this.highlight || this.panelTarget.hidden || event.key !== "Tab") return
    const controls = Array.from(this.panelTarget.querySelectorAll("button:not([disabled]):not([hidden])"))
    if (!controls.length) return
    const first = controls[0], last = controls[controls.length - 1]
    if (!this.panelTarget.contains(document.activeElement) ||
        (!event.shiftKey && document.activeElement === last) ||
        (event.shiftKey && (document.activeElement === first || document.activeElement === this.titleTarget))) {
      event.preventDefault()
      const destination = event.shiftKey ? last : first
      destination.focus()
    }
  }

  next() {
    const nextStep = this.steps[this.index + 1]
    const pageId = this.resumed ? this.resumedNext : (nextStep && PAGE_STEPS[nextStep[0]] ? nextStep[0] : null)
    if (pageId) {
      this.stop(false)
      this.goToPage(pageId, this.index + 2, this.steps.length, NEXT_PAGE[pageId])
      return
    }
    if (this.index < this.steps.length - 1) {
      this.index++
      this.show()
      return
    }
    if (this.resumed) {
      this.stop()
      window.location.assign(this.element.dataset.tourDashboardPath || "/dashboard")
      return
    }
    this.stop()
    this.statusTarget.textContent = "Dashboard tour completed."
  }

  goToPage(pageId, stepNumber, total, next) {
    const pathKey = pageId === "history" ? "tourHistoryPath" : "tourStorePoliciesPath"
    const url = new URL(this.element.dataset[pathKey] || `/${pageId}`, window.location.origin)
    url.searchParams.set("tour", pageId)
    url.searchParams.set("step", String(stepNumber))
    url.searchParams.set("total", String(total))
    if (next) url.searchParams.set("next", next)
    window.location.assign(url)
  }

  previous() {
    if (this.resumed) {
      const previousPage = PREVIOUS_PAGE[this.currentPage]
      if (previousPage === "history") {
        this.stop(false)
        this.goToPage("history", this.index, this.steps.length, "store_policies")
        return
      }
      if (previousPage === "dashboard") {
        this.stop(false)
        this.goToDashboard(this.index)
        return
      }
    }
    if (this.index > 0) { this.index--; this.show() }
  }

  goToDashboard(stepNumber) {
    const url = new URL(this.element.dataset.tourDashboardPath || "/dashboard", window.location.origin)
    url.searchParams.set("tour", "1")
    url.searchParams.set("step", String(stepNumber))
    window.location.assign(url)
  }

  escape(event) {
    if (!this.panelTarget.hidden && !document.querySelector("dialog[open]")) {
      event.preventDefault()
      this.stop()
    }
  }

  stop(restoreFocus = true) {
    this.highlight?.classList.remove("rc-tour-highlight")
    this.highlight = null
    this.releasePage()
    if (this.hasPanelTarget) this.panelTarget.hidden = true
    if (restoreFocus !== false) {
      const heading = this.element.closest(".rc-dashboard")?.querySelector(".rc-page-heading h1")
      if (heading) {
        if (!heading.hasAttribute("tabindex")) heading.setAttribute("tabindex", "-1")
        heading.focus({ preventScroll: true })
      }
    }
  }

  beforeCache() {
    this.stop(false)
    this.statusTarget.textContent = ""
  }

  disconnect() {
    this.highlight?.classList.remove("rc-tour-highlight")
    this.highlight = null
    this.releasePage()
    window.removeEventListener("resize", this.onResize)
    document.removeEventListener("click", this.onOutsideAction, true)
    document.removeEventListener("submit", this.onOutsideAction, true)
    document.removeEventListener("keydown", this.onKey, true)
    document.removeEventListener("auxclick", this.onOutsideAction, true)
    document.removeEventListener("contextmenu", this.onOutsideAction, true)
    document.removeEventListener("focusin", this.onFocus, true)
  }
}
