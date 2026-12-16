// Shows, as the shopper types, what the purchase form would save and what it would reject.
// It never submits anything: the purchase is only saved when the form itself is submitted.
import { Controller } from "@hotwired/stimulus"

const DAY = 86400000
const NO_DAYS_LEFT = ["keeping", "shipped_back", "refund_pending", "refunded"]

export default class extends Controller {
  static targets = ["itemName", "price", "purchaseDate", "policy", "status", "store", "savedPrice", "returnBy", "daysLeft", "daysLeftLabel", "error"]
  static values = { today: String, timeZone: String, savedDate: String, savedPolicy: String, savedReturnBy: String }

  connect() {
    this.touched = new Set()
    this.liveInvalid = new WeakMap()
    this.render()
  }

  // A modal can focus Item Name automatically. Leaving it without editing should stay quiet.
  refresh(event) {
    const field = event.target.name?.match(/\[(\w+)\]$/)?.[1]
    if (field && (field !== "item_name" || event.type !== "focusout")) this.touched.add(field)
    this.render()
  }

  render() {
    const price = this.priceResult()
    this.renderErrors(price)
    this.savedPriceTarget.textContent = price.error ? "Fix the price to save" : this.currency(price.amount)
    this.renderStore()
    this.renderDeadline()
  }

  renderErrors(price) {
    const problems = {
      item_name: this.itemNameTarget.value.trim() === "" ? "Item name can't be blank" : null,
      price: price.error || null,
      purchase_date: this.purchaseDateTarget.value === "" ? "Purchase date can't be blank" : null,
      store_policy_id: this.hasPolicyTarget && this.policyTarget.value === "" ? "Store policy must exist" : null
    }

    this.errorTargets.forEach(element => {
      const message = this.touched.has(element.dataset.field) ? problems[element.dataset.field] : null
      element.textContent = message || ""
      this.markInvalid(element, Boolean(message))
    })
  }

  // Flags the field for assistive tech without disturbing errors the server already rendered.
  markInvalid(error, invalid) {
    const input = this.inputFor(error.dataset.field)
    if (!input) return

    const ids = (input.getAttribute("aria-describedby") || "").split(" ").filter(id => id && id !== error.id)
    if (invalid) {
      if (!this.liveInvalid.has(input)) this.liveInvalid.set(input, input.getAttribute("aria-invalid"))
      input.setAttribute("aria-invalid", "true")
      input.setAttribute("aria-describedby", [...ids, error.id].join(" "))
    } else {
      if (this.liveInvalid.has(input)) {
        const previous = this.liveInvalid.get(input)
        previous === null ? input.removeAttribute("aria-invalid") : input.setAttribute("aria-invalid", previous)
        this.liveInvalid.delete(input)
      }
      ids.length ? input.setAttribute("aria-describedby", ids.join(" ")) : input.removeAttribute("aria-describedby")
    }
  }

  inputFor(field) {
    return { item_name: this.itemNameTarget, price: this.priceTarget, purchase_date: this.purchaseDateTarget, store_policy_id: this.hasPolicyTarget ? this.policyTarget : null }[field]
  }

  // A blank price is saved as $0.00.
  priceResult() {
    const input = this.priceTarget
    const value = input.value.trim()
    if (input.validity.badInput) return { error: "Price is not a number" }
    if (value === "") return { amount: 0 }

    const amount = Number(value)
    if (!Number.isFinite(amount)) return { error: "Price is not a number" }
    if (amount < 0) return { error: "Price must be greater than or equal to 0" }
    if (input.validity.rangeOverflow) return { error: "Price must be at most $99,999,999.99" }
    if (input.validity.stepMismatch) return { error: "Price must have at most two decimal places" }
    return { amount }
  }

  renderStore() {
    if (!this.hasPolicyTarget) return

    const option = this.policyTarget.selectedOptions[0]
    this.storeTarget.textContent = this.policyTarget.value ? option.textContent : "Choose a store policy"
  }

  renderDeadline() {
    const returnBy = this.returnByMs()
    this.returnByTarget.textContent = returnBy === null ? "Choose a purchase date and store policy" : this.longDate(returnBy)
    const days = returnBy === null ? null : Math.round((returnBy - this.parseDate(this.currentDate())) / DAY)
    this.daysLeftLabelTarget.textContent = "Deadline status"
    this.daysLeftTarget.textContent = this.deadlineStatus(days)

    // Like the purchase card, decided purchases show no countdown.
    this.daysLeftLabelTarget.hidden = this.daysLeftTarget.hidden = NO_DAYS_LEFT.includes(this.statusTarget.value)
  }

  currentDate() {
    if (!this.timeZoneValue) return this.todayValue
    try {
      const parts = new Intl.DateTimeFormat("en-US", { timeZone: this.timeZoneValue, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts()
      const fields = Object.fromEntries(parts.map(part => [part.type, part.value]))
      return `${fields.year}-${fields.month}-${fields.day}`
    } catch (_) {
      return this.todayValue
    }
  }

  deadlineStatus(days) {
    if (days === null || !Number.isFinite(days)) return "—"
    if (days < 0) {
      const overdue = Math.abs(days)
      const duration = `${overdue} ${overdue === 1 ? "day" : "days"}`
      return this.statusTarget.value === "returning" ? `Overdue by ${duration}` : `Expired ${duration} ago`
    }
    if (days === 0) return "Due today"
    if (days === 1) return "Due tomorrow"
    return `${days} days left`
  }

  // Mirrors Purchase: a saved deadline stands until the date or policy changes, then it is recalculated.
  returnByMs() {
    const date = this.purchaseDateTarget.value
    if (!date) return null

    const policyId = this.hasPolicyTarget ? this.policyTarget.value : ""
    if (this.savedReturnByValue && date === this.savedDateValue && policyId === this.savedPolicyValue) {
      return this.parseDate(this.savedReturnByValue)
    }

    const window = this.hasPolicyTarget ? Number(this.policyTarget.selectedOptions[0]?.dataset.windowDays) : NaN
    const result = policyId && Number.isFinite(window) ? this.parseDate(date) + window * DAY : NaN
    return Number.isFinite(new Date(result).getTime()) ? result : null
  }

  parseDate(value) {
    const [year, month, day] = value.split("-").map(Number)
    const date = new Date(0)
    date.setUTCFullYear(year, month - 1, day)
    return date.getTime()
  }

  longDate(ms) {
    return new Intl.DateTimeFormat(document.documentElement.lang || "en", { dateStyle: "long", timeZone: "UTC" }).format(ms)
  }

  currency(amount) {
    return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(amount)
  }
}
