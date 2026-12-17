// After a new account is created, provision the built-in store policies as normal
// private StorePolicy records through the existing create endpoint. Frontend-only:
// no backend files or database schema are changed. The dashboard renders first and
// requests are sent in the background; progress is kept per account so a shopper who
// navigates away resumes on the next dashboard visit until every policy is written.
import { Controller } from "@hotwired/stimulus"
import { POLICY_TEMPLATES } from "controllers/rc_email_import_controller"

const activeSeeds = new Map()

export default class extends Controller {
  static values = { user: String, createUrl: String }

  connect() {
    if (this.hasCompletedSeed()) return
    if (!this.isSignupDashboard() && !this.hasPendingProgress()) return
    const key = this.storageKey()

    // Record the pending seed before yielding so navigating away mid-seed still resumes.
    this.ensureProgressMarker()

    if (activeSeeds.has(key)) return
    const task = this.seed()
    activeSeeds.set(key, task)
    task.finally(() => {
      if (activeSeeds.get(key) === task) activeSeeds.delete(key)
    })
  }

  disconnect() {
    if (this.startTimer) clearTimeout(this.startTimer)
    this.startTimer = null
  }

  isSignupDashboard() {
    const alert = this.element.querySelector(".rc-alert[role='status']")
    return Boolean(alert && alert.textContent.trim().includes("Account created successfully!"))
  }

  accountKey() {
    return this.userValue || (typeof document !== "undefined" ? document.body?.dataset.rcUiAccount : "") || "unknown"
  }

  storageKey() {
    return `rcBuiltinPoliciesSeeded:${this.accountKey()}`
  }

  progressKey() {
    return `rcBuiltinPoliciesSeeding:${this.accountKey()}`
  }

  hasCompletedSeed() {
    try {
      return typeof localStorage !== "undefined" && localStorage.getItem(this.storageKey()) === "1"
    } catch (_) {
      return false
    }
  }

  hasPendingProgress() {
    try {
      return typeof localStorage !== "undefined" && localStorage.getItem(this.progressKey()) !== null
    } catch (_) {
      return false
    }
  }

  readProgress() {
    const completed = new Set()
    try {
      if (typeof localStorage === "undefined") return completed
      const raw = localStorage.getItem(this.progressKey())
      if (raw === null) return completed
      const list = JSON.parse(raw || "[]")
      if (Array.isArray(list)) list.forEach(id => { if (typeof id === "string") completed.add(id) })
    } catch (_) {
      // Malformed or unavailable storage: start over with any templates missing below.
    }
    return completed
  }

  writeProgress(completed) {
    try {
      if (typeof localStorage !== "undefined") {
        localStorage.setItem(this.progressKey(), JSON.stringify(Array.from(completed)))
      }
    } catch (_) {
      // Storage is optional; policies already written stay saved for this session.
    }
  }

  ensureProgressMarker() {
    try {
      if (typeof localStorage === "undefined") return
      if (localStorage.getItem(this.progressKey()) === null) localStorage.setItem(this.progressKey(), "[]")
    } catch (_) {
      // Storage is optional; the signup dashboard can still seed in this page load.
    }
  }

  markComplete() {
    try {
      if (typeof localStorage !== "undefined") {
        localStorage.setItem(this.storageKey(), "1")
        localStorage.removeItem?.(this.progressKey())
      }
    } catch (_) {
      // Storage is optional; policies were still created.
    }
  }

  async seed() {
    const completed = this.readProgress()
    const token = typeof document !== "undefined" ? (document.querySelector('meta[name="csrf-token"]')?.content || "") : ""
    const url = this.createUrlValue || "/store_policies"

    for (const template of POLICY_TEMPLATES) {
      if (completed.has(template.id)) continue
      // Let the dashboard paint and handle input before each background request.
      await new Promise(resolve => setTimeout(resolve, 0))
      try {
        const response = await fetch(url, {
          method: "POST",
          credentials: "same-origin",
          redirect: "follow",
          keepalive: true,
          headers: {
            "Accept": "text/html",
            "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
            ...(token ? { "X-CSRF-Token": token } : {})
          },
          body: new URLSearchParams({
            authenticity_token: token,
            "store_policy[store_name]": template.store_name,
            "store_policy[window_days]": String(template.window_days)
          })
        })
        let ok = false
        if (response.ok && response.url) {
          try {
            const base = (typeof window !== "undefined" && window.location?.href) || "http://localhost/"
            const path = new URL(response.url, base).pathname
            ok = path === "/store_policies" || path === "/store_policies/new"
          } catch (_) {
            ok = false
          }
        }
        if (!ok && response.status === 422) {
          // A duplicate policy is already seeded; other 422s (for example a CSRF
          // error) must stay pending so the next dashboard visit can retry.
          const body = typeof response.text === "function" ? await response.text().catch(() => "") : ""
          ok = /already has a policy with that return window/i.test(body)
        }
        if (ok) {
          completed.add(template.id)
          this.writeProgress(completed)
        }
      } catch (_) {
        // Leave this template pending; the next dashboard visit resumes it.
      }
    }

    const complete = POLICY_TEMPLATES.every(template => completed.has(template.id))
    if (complete) this.markComplete()
    return complete
  }
}
