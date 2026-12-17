// Adds built-in policy templates to the purchase form's Store Policy picker and
// materializes a private policy through the existing create endpoint when needed.
// Frontend-only: no backend changes and no DB records are created until selected/submitted.
import { Controller } from "@hotwired/stimulus"
import { POLICY_TEMPLATES, normalizePolicyStoreText } from "controllers/rc_email_import_controller"

function pluralizeDays(days) {
  return `${days} ${Number(days) === 1 ? "day" : "days"}`
}

export function templateOptionLabel(template) {
  return `${template.store_name} — ${pluralizeDays(template.window_days)}`
}

function optionBaseStore(text) {
  return normalizePolicyStoreText(String(text || "").split(/\s*[—–-]\s+/)[0])
}

function parsePolicyLabel(text) {
  const raw = String(text || "").trim()
  const match = /^(?:(?:Edit|Delete)\s+)?(.+?)\s+[—–-]\s+(\d+)\s+days?$/i.exec(raw)
  if (!match) return null
  const store = normalizePolicyStoreText(match[1])
  const days = Number(match[2])
  if (!store || !Number.isFinite(days)) return null
  return { store, days }
}

function decodeBasicHtml(value) {
  return String(value || "")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, "\"")
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
}

function policyStoreKey(value) {
  return normalizePolicyStoreText(value).replace(/^the\s+/, "")
}

export function savedPolicyKeys(options) {
  const keys = new Set()
  Array.from(options || []).forEach(option => {
    if (!option || !option.value) return
    if (String(option.value).startsWith("template:")) return
    const parsed = parsePolicyLabel(option.textContent)
    const days = Number.isFinite(Number(option.dataset?.windowDays)) ? Number(option.dataset.windowDays) : parsed?.days
    if (!Number.isFinite(days)) return
    const base = policyStoreKey(parsed?.store || optionBaseStore(option.textContent))
    if (base) keys.add(`${base}|${days}`)
  })
  return keys
}

export function availableTemplates(existingOptions) {
  const keys = savedPolicyKeys(existingOptions)
  return POLICY_TEMPLATES.filter(template =>
    !keys.has(`${policyStoreKey(template.store)}|${Number(template.window_days)}`)
  )
}

export default class extends Controller {
  static values = { createUrl: String }

  connect() {
    this.form = this.element.tagName === "FORM" ? this.element : this.element.closest("form")
    if (!this.form) return

    this.resubmitting = false
    this.pendingSubmit = null
    this.pendingCreates = new Map()
    this.ensureSelect()
    this.injectTemplateOptions()

    if (!this.select) return
    this.errorElement = null
    this.changeHandler = event => {
      if (event.target !== this.select) return
      this.clearError()
    }
    this.submitHandler = event => this.blockTemplateSubmit(event)
    this.select.addEventListener("change", this.changeHandler)
    this.form.addEventListener("submit", this.submitHandler, true)
  }

  disconnect() {
    if (this.select) this.select.removeEventListener("change", this.changeHandler)
    if (this.form) this.form.removeEventListener("submit", this.submitHandler, true)
  }

  clearError() {
    const error = this.errorElement
    this.errorElement = null
    if (error?.remove) error.remove()
  }

  showError(message) {
    const text = String(message || "Could not create or find the store policy. Refresh the page and choose it again.")
    const doc = this.select?.ownerDocument || (typeof document !== "undefined" ? document : null)
    if (!doc?.createElement || !this.select?.insertAdjacentElement) return
    if (!this.errorElement) {
      const error = doc.createElement("p")
      error.className = "rc-live-error rc-policy-picker-error"
      error.setAttribute("role", "alert")
      error.setAttribute("aria-live", "polite")
      this.select.insertAdjacentElement("afterend", error)
      this.errorElement = error
    }
    this.errorElement.textContent = text
  }

  createUrl() {
    return this.createUrlValue || "/store_policies"
  }

  ensureSelect() {
    this.select = this.form.querySelector('select[name="purchase[store_policy_id]"]')
    if (this.select) return

    // Accounts without saved policies get the same picker built from built-in templates.
    const help = this.form.querySelector(".rc-policy-help")
    if (!help || typeof document === "undefined") return
    const section = help.closest(".rc-form-panel-body, section, details")
    if (!section) return

    const field = document.createElement("div")
    field.className = "rc-form-field"

    const label = document.createElement("label")
    label.className = "form-label"
    label.setAttribute("for", "purchase_store_policy_id")
    label.textContent = "Store Policy"

    const select = document.createElement("select")
    select.name = "purchase[store_policy_id]"
    select.id = "purchase_store_policy_id"
    select.className = "form-select"
    select.required = true
    select.dataset.rcPurchaseFeedbackTarget = "policy"

    const prompt = document.createElement("option")
    prompt.value = ""
    prompt.textContent = "Select a store policy"
    select.appendChild(prompt)

    const helper = document.createElement("p")
    helper.className = "rc-form-helper"
    helper.textContent = "Select the store and the number of days it allows for returns. Built-in policies are saved to your account when used."

    const error = document.createElement("p")
    error.id = "rc-store-policy-id-live"
    error.className = "rc-live-error"
    error.setAttribute("aria-live", "polite")
    error.dataset.rcPurchaseFeedbackTarget = "error"
    error.dataset.field = "store_policy_id"

    field.append(label, select, helper, error)

    const nextHelper = help.nextElementSibling
    help.hidden = true
    if (nextHelper && nextHelper.classList?.contains("rc-form-helper")) nextHelper.hidden = true
    ;(nextHelper || help).insertAdjacentElement("afterend", field)

    this.form.querySelectorAll('button[type="submit"][disabled], input[type="submit"][disabled]').forEach(button => {
      button.disabled = false
    })

    this.select = select
    select.dispatchEvent(new Event("change", { bubbles: true }))
  }

  injectTemplateOptions() {
    if (!this.select || typeof document === "undefined") return
    const templates = availableTemplates(this.select.options)
    if (!templates.length) return

    const group = document.createElement("optgroup")
    group.label = "Built-in policies"
    templates.forEach(template => {
      const option = document.createElement("option")
      option.value = `template:${template.id}`
      option.textContent = templateOptionLabel(template)
      option.dataset.windowDays = String(template.window_days)
      option.dataset.templateId = template.id
      option.dataset.templateStoreName = template.store_name
      group.appendChild(option)
    })
    this.select.appendChild(group)
  }

  ensurePolicyForOption(option) {
    if (!option) return Promise.resolve("")
    if (!String(option.value).startsWith("template:")) return Promise.resolve(String(option.value))
    if (this.pendingCreates.has(option)) return this.pendingCreates.get(option)
    const promise = this.createPolicyForOption(option).finally(() => this.pendingCreates.delete(option))
    this.pendingCreates.set(option, promise)
    return promise
  }

  async createPolicyForOption(option) {
    const templateId = option.dataset.templateId || String(option.value).replace(/^template:/, "")
    const template = POLICY_TEMPLATES.find(candidate => candidate.id === templateId)
    const storeName = option.dataset.templateStoreName || template?.store_name
    const windowDays = Number(option.dataset.windowDays || template?.window_days)
    if (!storeName || !Number.isFinite(windowDays)) throw new Error("Unknown built-in policy template")

    if (this.select) this.select.setAttribute("aria-busy", "true")
    try {
      const token = (typeof document !== "undefined" && document.querySelector('meta[name="csrf-token"]')?.content) || ""
      const response = await fetch(this.createUrl(), {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Accept": "text/html",
          "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
          "X-CSRF-Token": token
        },
        body: new URLSearchParams({
          authenticity_token: token,
          "store_policy[store_name]": storeName,
          "store_policy[window_days]": String(windowDays)
        })
      })
      const html = await response.text()
      let policyId = this.findPolicyId(html, storeName, windowDays)
      if (!policyId) policyId = this.findExistingOptionId(storeName, windowDays)
      if (!policyId) {
        // The policy may already exist from a background seeding request or another
        // tab even though this page rendered before it existed. Refresh and re-check.
        policyId = await this.findPolicyIdFromIndex(storeName, windowDays)
      }
      if (!policyId) throw new Error("Could not create or find the store policy. Refresh the page and choose it again.")

      option.value = policyId
      delete option.dataset.templateId
      delete option.dataset.templateStoreName
      option.textContent = templateOptionLabel({ store_name: storeName, window_days: windowDays })
      if (option.selected && this.select) this.select.value = policyId
      this.clearError()
      return policyId
    } finally {
      if (this.select) this.select.removeAttribute("aria-busy")
    }
  }

  async findPolicyIdFromIndex(storeName, windowDays) {
    try {
      const response = await fetch(this.createUrl(), {
        method: "GET",
        credentials: "same-origin",
        headers: { "Accept": "text/html" }
      })
      if (!response.ok) return ""
      const html = await response.text()
      return this.findPolicyId(html, storeName, windowDays)
    } catch (_) {
      return ""
    }
  }

  matchesPolicyLabel(value, storeName, windowDays) {
    const parsed = parsePolicyLabel(value)
    return Boolean(parsed &&
      parsed.store === normalizePolicyStoreText(storeName) &&
      parsed.days === Number(windowDays))
  }

  findPolicyId(html, storeName, windowDays) {
    try {
      if (typeof DOMParser !== "undefined") {
        const doc = new DOMParser().parseFromString(html, "text/html")
        const links = Array.from(doc.querySelectorAll('a[href*="/edit"]'))
          .filter(anchor => /\/store_policies\/\d+\/edit/.test(anchor.getAttribute("href") || ""))
        const link = links.find(anchor => this.matchesPolicyLabel(anchor.getAttribute("aria-label") || "", storeName, windowDays))
        const href = link?.getAttribute("href") || ""
        const match = /\/store_policies\/(\d+)\/edit/.exec(href)
        if (match) return match[1]
      }
      const tags = String(html || "").match(/<a\b[^>]*>/gi) || []
      for (const tag of tags) {
        const href = /href="([^"]+)"/i.exec(tag)?.[1] || ""
        const pathMatch = /\/store_policies\/(\d+)\/edit/.exec(decodeBasicHtml(href))
        if (!pathMatch) continue
        const label = decodeBasicHtml(/aria-label="([^"]*)"/i.exec(tag)?.[1] || "")
        if (this.matchesPolicyLabel(label, storeName, windowDays)) return pathMatch[1]
      }
    } catch (_) {
      // fall through to existing-option lookup
    }
    return ""
  }

  findExistingOptionId(storeName, windowDays) {
    const targetStore = normalizePolicyStoreText(storeName)
    const targetDays = Number(windowDays)
    const match = Array.from(this.select?.options || []).find(option => {
      if (option.dataset?.templateId) return false
      const value = String(option.value || "")
      if (!/^\d+$/.test(value)) return false
      const parsed = parsePolicyLabel(option.textContent)
      if (parsed) return parsed.store === targetStore && parsed.days === targetDays
      const days = Number(option.dataset?.windowDays)
      return normalizePolicyStoreText(optionBaseStore(option.textContent)) === targetStore && days === targetDays
    })
    return match ? String(match.value) : ""
  }

  blockTemplateSubmit(event) {
    if (this.resubmitting || !this.select) return
    const option = this.select.selectedOptions?.[0]
    if (!option || !String(option.value).startsWith("template:")) return
    const requestedSubmitter = event.submitter
    if (requestedSubmitter && typeof requestedSubmitter.getAttribute === "function" && requestedSubmitter.getAttribute("formaction")) return

    event.preventDefault()
    event.stopImmediatePropagation()
    if (this.pendingSubmit) return

    const submitter = requestedSubmitter || this.form.querySelector('button[type="submit"]:not([formaction]), input[type="submit"]:not([formaction])')
    this.pendingSubmit = this.ensurePolicyForOption(option).then(() => {
      this.clearError()
      this.resubmitting = true
      try {
        if (typeof this.form.requestSubmit === "function") this.form.requestSubmit(submitter || undefined)
        else this.form.submit()
      } finally {
        this.resubmitting = false
      }
    }).catch(error => {
      this.showError(error?.message)
    }).finally(() => {
      this.pendingSubmit = null
    })
  }
}
