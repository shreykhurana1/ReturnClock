// Applies built-in store policy templates to the existing policy form.
// No network requests and no database changes: the form still submits through StorePoliciesController.
import { Controller } from "@hotwired/stimulus"

const PREFILL_STORAGE_KEY = "rcPolicyTemplatePrefill"

function pluralizeDays(days) {
  return `${days} ${Number(days) === 1 ? "day" : "days"}`
}

export function normalizePolicyStoreText(value) {
  return String(value ?? "")
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[\u2010-\u2015\u2212]/g, "-")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ")
}

export function normalizePolicyKey(name, days) {
  return `${normalizePolicyStoreText(name)}|${Number(days)}`
}

export default class extends Controller {
  static targets = ["storeName", "windowDays", "variant", "card", "store", "search", "status", "note", "reset", "empty", "count"]
  static values = { existing: String, user: String, createUrl: String, editUrlTemplate: String }

  connect() {
    this.selectedTemplate = null
    this.existingKeys = this.parseExistingPolicies()

    if (this.hasVariantTarget) this.markExistingTemplates(this.variantTargets)
    if (this.hasCardTarget) this.removeHiddenTemplates()

    if (this.hasStoreNameTarget && this.hasWindowDaysTarget) this.applyPrefillFromOrderEmail()

    if (!this.hasStoreNameTarget || !this.hasWindowDaysTarget || !this.hasVariantTarget) return

    this.updateSelectionUi()
  }

  parseExistingPolicies() {
    try {
      const list = JSON.parse(this.existingValue || "[]")
      if (!Array.isArray(list)) return new Set()
      return new Set(list.map(entry => normalizePolicyKey(entry?.[0], entry?.[1])))
    } catch (_) {
      return new Set()
    }
  }

  markExistingTemplates(templates) {
    templates.forEach(template => {
      const exists = this.existingKeys.has(normalizePolicyKey(template.dataset.storeName, template.dataset.windowDays))
      template.dataset.existing = exists ? "true" : "false"
      template.classList.toggle("is-existing", exists)
      const badge = template.querySelector(".rc-template-existing-badge")
      if (badge) badge.hidden = !exists
    })
  }

  hiddenStorageKey() {
    return `rcHiddenPolicyTemplates:${this.userValue ?? ""}`
  }

  readHiddenTemplateIds() {
    try {
      if (typeof localStorage === "undefined") return []
      const list = JSON.parse(localStorage.getItem(this.hiddenStorageKey()) || "[]")
      return Array.isArray(list) ? list : []
    } catch (_) {
      return []
    }
  }

  removeHiddenTemplates() {
    const hidden = new Set(this.readHiddenTemplateIds())
    if (!hidden.size || !this.hasCardTarget) return
    Array.from(this.cardTargets).forEach(card => {
      if (hidden.has(card.dataset.templateId)) card.remove()
    })
  }

  // Built-in template cards behave like saved policy cards: Edit creates the user's
  // private copy through the existing create endpoint and opens it directly in the
  // normal edit form, so there is no separate "create first" modal step.
  async editTemplate(event) {
    const button = event.currentTarget
    const card = button.closest('[data-rc-policy-template-target="card"]')
    if (!card) return
    const storeName = card.dataset.storeName
    const windowDays = Number(card.dataset.windowDays)
    if (!storeName || !Number.isFinite(windowDays)) return

    const originalText = button.textContent
    button.disabled = true
    button.textContent = "Opening…"

    try {
      const token = document.querySelector('meta[name="csrf-token"]')?.content || ""
      const createUrl = this.createUrlValue || "/store_policies"
      const response = await fetch(createUrl, {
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
      const editPath = this.findEditPath(html, storeName, windowDays)
      if (editPath) {
        window.location.href = editPath
        return
      }
      window.location.reload()
    } catch (_) {
      button.disabled = false
      button.textContent = originalText
    }
  }

  findEditPath(html, storeName, windowDays) {
    try {
      if (typeof DOMParser !== "undefined") {
        const doc = new DOMParser().parseFromString(html, "text/html")
        const links = Array.from(doc.querySelectorAll('a[href]')).filter(anchor => /\/store_policies\/\d+\/edit(?:\?|$)/.test(anchor.getAttribute("href") || ""))
        const targetLabel = `Edit ${storeName} — ${pluralizeDays(windowDays)}`
        const exact = links.find(anchor => (anchor.getAttribute("aria-label") || "") === targetLabel)
        if (exact) return exact.getAttribute("href")
        const fallback = links.find(anchor => (anchor.getAttribute("aria-label") || "").includes(storeName))
        if (fallback) return fallback.getAttribute("href")
      }
      const escaped = String(storeName).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
      const idMatch = new RegExp(`href="/store_policies/(\\d+)/edit"[^>]*aria-label="Edit ${escaped}`).exec(html)
      if (idMatch) return (this.editUrlTemplateValue || "/store_policies/__ID__/edit").replace("__ID__", idMatch[1])
    } catch (_) {
      // fall through to reload
    }
    return ""
  }

  deleteTemplate(event) {
    const card = event.currentTarget.closest('[data-rc-policy-template-target="card"]')
    if (!card) return
    const templateId = card.dataset.templateId
    if (!templateId) return
    try {
      if (typeof localStorage !== "undefined") {
        const hidden = new Set(this.readHiddenTemplateIds())
        hidden.add(templateId)
        localStorage.setItem(this.hiddenStorageKey(), JSON.stringify(Array.from(hidden)))
      }
    } catch (_) {
      // Even if storage is unavailable, remove the card for this view.
    }
    card.remove()
  }

  applyPrefillFromOrderEmail() {
    try {
      if (typeof sessionStorage === "undefined") return
      const raw = sessionStorage.getItem(PREFILL_STORAGE_KEY)
      if (!raw) return

      const prefill = JSON.parse(raw)
      if (!prefill || String(prefill.user_id) !== String(this.userValue ?? "") || !prefill.store_name || !prefill.window_days) return

      sessionStorage.removeItem(PREFILL_STORAGE_KEY)
      this.fillFields(prefill.store_name, prefill.window_days)

      const matchingButton = (this.hasVariantTarget ? this.variantTargets : []).find(button =>
        normalizePolicyStoreText(button.dataset.storeName) === normalizePolicyStoreText(prefill.store_name) &&
        Number(button.dataset.windowDays) === Number(prefill.window_days)
      )
      if (matchingButton) {
        this.selectedTemplate = this.templateFromButton(matchingButton)
      } else if (this.hasStatusTarget) {
        this.statusTarget.textContent = `Prefilled ${prefill.store_name} — ${pluralizeDays(prefill.window_days)} from your order email. Review and create the policy.`
      }
    } catch (_) {
      // Ignore unavailable or malformed storage; the user can still pick a template manually.
    }
  }

  templateFromButton(button) {
    return {
      id: button.dataset.templateId,
      storeName: button.dataset.storeName,
      windowDays: button.dataset.windowDays,
      note: button.dataset.templateNote,
      label: button.dataset.templateLabel
    }
  }

  select(event) {
    const button = event.currentTarget
    this.selectedTemplate = this.templateFromButton(button)
    this.fillFields(this.selectedTemplate.storeName, Number(this.selectedTemplate.windowDays))
    this.updateSelectionUi()
  }

  fillFields(storeName, days) {
    if (this.hasStoreNameTarget) {
      this.storeNameTarget.value = storeName
      this.dispatchFieldChange(this.storeNameTarget)
    }
    if (this.hasWindowDaysTarget) {
      this.windowDaysTarget.value = String(days)
      this.dispatchFieldChange(this.windowDaysTarget)
    }
  }

  // Notify the existing unsaved-form guard and purchase feedback controllers.
  dispatchFieldChange(input) {
    const win = input.ownerDocument?.defaultView || (typeof window !== "undefined" ? window : null)
    const EventClass = win?.Event || Event
    input.dispatchEvent(new EventClass("input", { bubbles: true }))
    input.dispatchEvent(new EventClass("change", { bubbles: true }))
  }

  syncSelection() {
    if (!this.selectedTemplate) return
    this.updateSelectionUi()
  }

  updateSelectionUi() {
    if (!this.hasVariantTarget) return

    const storeName = this.hasStoreNameTarget ? this.storeNameTarget.value.trim() : ""
    const daysRaw = this.hasWindowDaysTarget ? this.windowDaysTarget.value.trim() : ""
    const days = Number(daysRaw)
    const selected = this.selectedTemplate

    this.variantTargets.forEach(button => {
      const isSelected = Boolean(selected && button.dataset.templateId === selected.id)
      button.setAttribute("aria-pressed", String(isSelected))
    })

    if (!selected) {
      if (this.hasResetTarget) this.resetTarget.hidden = true
      if (this.hasNoteTarget) {
        this.noteTarget.textContent = ""
        this.noteTarget.hidden = true
      }
      return
    }

    const note = selected.note || ""
    if (this.hasNoteTarget) {
      this.noteTarget.textContent = note
      this.noteTarget.hidden = !note
    }

    const storeMatches = normalizePolicyStoreText(storeName) === normalizePolicyStoreText(selected.storeName)
    const templateDays = Number(selected.windowDays)
    const daysMatch = Number.isFinite(days) && days === templateDays
    const alreadyExists = this.existingKeys.has(normalizePolicyKey(selected.storeName, templateDays))

    let message
    if (storeMatches && daysMatch) {
      message = alreadyExists
        ? `${selected.label} is already in your policies. Change the days to create a private override.`
        : `Selected template: ${selected.label}. You can change the days to make a private override.`
    } else if (storeMatches && daysRaw !== "" && !daysMatch) {
      const currentDays = Number.isFinite(days) ? pluralizeDays(days) : "a custom window"
      message = `Private override: ${storeName || selected.storeName} — ${currentDays} (template default: ${templateDays} days).`
    } else if (storeName === "" && daysRaw === "") {
      message = `Selected template: ${selected.label}.`
    } else {
      const currentDays = daysRaw === "" ? "—" : (Number.isFinite(days) ? pluralizeDays(days) : daysRaw)
      message = `Selected template: ${selected.label}. Current values: ${storeName || "—"} · ${currentDays}.`
    }

    if (this.hasStatusTarget) this.statusTarget.textContent = message
    if (this.hasResetTarget) this.resetTarget.hidden = storeMatches && daysMatch
  }

  reset() {
    if (!this.selectedTemplate) return
    this.fillFields(this.selectedTemplate.storeName, Number(this.selectedTemplate.windowDays))
    this.updateSelectionUi()
  }

  filter() {
    if (!this.hasSearchTarget) return

    const query = this.searchTarget.value.trim().toLowerCase()

    if (this.hasCardTarget) {
      let visibleCards = 0
      this.cardTargets.forEach(card => {
        const matches = query === "" || (card.dataset.searchText || "").includes(query)
        card.hidden = !matches
        if (matches) visibleCards += 1
      })
      if (this.hasEmptyTarget) this.emptyTarget.hidden = visibleCards > 0
      if (this.hasCountTarget) {
        this.countTarget.textContent = query === ""
          ? `${this.cardTargets.length} ${this.cardTargets.length === 1 ? "template" : "templates"}`
          : `${visibleCards} ${visibleCards === 1 ? "template" : "templates"}`
      }
      return
    }

    if (!this.hasStoreTarget) return

    let visibleStores = 0
    let visibleTemplates = 0

    this.storeTargets.forEach(store => {
      const matches = query === "" || (store.dataset.searchText || "").includes(query)
      store.hidden = !matches
      if (matches) {
        visibleStores += 1
        visibleTemplates += store.querySelectorAll('[data-rc-policy-template-target="variant"]').length
      }
    })

    if (this.hasEmptyTarget) this.emptyTarget.hidden = visibleStores > 0
    if (this.hasCountTarget) {
      this.countTarget.textContent = query === ""
        ? `${this.storeTargets.length} stores · ${this.variantTargets.length} templates`
        : `${visibleStores} ${visibleStores === 1 ? "store" : "stores"} · ${visibleTemplates} ${visibleTemplates === 1 ? "template" : "templates"}`
    }
  }

  handleSearchKeydown(event) {
    if (event.key === "Enter") event.preventDefault()
  }
}
