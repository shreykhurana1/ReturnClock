import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import test from "node:test"

const emailSource = await readFile(new URL("../../app/javascript/controllers/rc_email_import_controller.js", import.meta.url), "utf8")
const emailModule = await import(`data:text/javascript,${encodeURIComponent(emailSource.replace('import { Controller } from "@hotwired/stimulus"', 'class Controller {}'))}`)
globalThis.__rcPolicyData = { POLICY_TEMPLATES: emailModule.POLICY_TEMPLATES, normalizePolicyStoreText: emailModule.normalizePolicyStoreText }

const pickerSource = await readFile(new URL("../../app/javascript/controllers/rc_policy_picker_controller.js", import.meta.url), "utf8")
const pickerModule = await import(`data:text/javascript,${encodeURIComponent(
  pickerSource
    .replace('import { Controller } from "@hotwired/stimulus"', "class Controller {}")
    .replace('import { POLICY_TEMPLATES, normalizePolicyStoreText } from "controllers/rc_email_import_controller"', "const { POLICY_TEMPLATES, normalizePolicyStoreText } = globalThis.__rcPolicyData")
)}`)
const { default: PolicyPicker, availableTemplates, templateOptionLabel } = pickerModule

test("availableTemplates hides templates already covered by saved policies", () => {
  const existing = [
    { value: "1", textContent: "Campus Store — 30 days", dataset: { windowDays: "30" } },
    { value: "2", textContent: "Amazon — 30 days", dataset: { windowDays: "30" } }
  ]
  const ids = availableTemplates(existing).map(template => template.id)
  assert.equal(ids.includes("amazon-standard"), false)
  assert.equal(ids.includes("walmart-standard"), true)
  assert.equal(ids.includes("target-standard"), true)
  assert.equal(ids.length, emailModule.POLICY_TEMPLATES.length - 1)
})

test("availableTemplates returns exactly one Standard template for each built-in store", () => {
  const ids = availableTemplates([]).map(template => template.id)
  assert.deepEqual(ids, [
    "amazon-standard", "walmart-standard", "target-standard", "bestbuy-standard", "costco-standard",
    "homedepot-standard", "lowes-standard", "nike-standard", "apple-standard", "ikea-standard",
    "sephora-standard", "zara-standard", "wayfair-standard"
  ])
})

test("template labels match saved policy label formatting", () => {
  assert.equal(templateOptionLabel({ store_name: "Amazon", window_days: 30 }), "Amazon — 30 days")
  assert.equal(templateOptionLabel({ store_name: "Nike", window_days: 60 }), "Nike — 60 days")
})

test("submitting with a built-in template blocks once, creates the policy, then resubmits", async () => {
  const controller = new PolicyPicker()
  let prevented = false
  let stopped = false
  const submitter = { id: "submitter" }
  let requested = null
  const option = { value: "template:amazon-apple-haul", dataset: { templateId: "amazon-apple-haul", templateStoreName: "Amazon — Apple & Haul", windowDays: "15" }, selected: true, textContent: "Amazon — Apple & Haul — 15 days" }
  controller.select = { selectedOptions: [ option ] }
  controller.form = { requestSubmit: value => { requested = value } }
  controller.resubmitting = false
  controller.pendingSubmit = null
  controller.pendingCreates = new Map()
  controller.ensurePolicyForOption = async () => {
    option.value = "42"
    return "42"
  }

  controller.blockTemplateSubmit({
    preventDefault() { prevented = true },
    stopImmediatePropagation() { stopped = true },
    submitter
  })
  assert.equal(prevented, true)
  assert.equal(stopped, true)
  await controller.pendingSubmit
  assert.equal(requested, submitter)
})

test("findPolicyId matches entity-encoded and normalized policy labels", () => {
  const controller = new PolicyPicker()
  const html = '<a href="/store_policies/5/edit" aria-label="Edit Lowe&#39;s — 90 days">Edit</a>'
  assert.equal(controller.findPolicyId(html, "Lowe's", 90), "5")
  assert.equal(controller.findPolicyId(html, "lowe s", 90), "5")
  assert.equal(controller.findPolicyId(html, "Lowe's", 30), "")
})

test("createPolicyForOption recovers from a duplicate 422 by refreshing the policy list", async () => {
  const previousFetch = globalThis.fetch
  const previousDocument = globalThis.document
  const calls = []
  try {
    globalThis.fetch = async (url, options) => {
      calls.push({ url, method: options.method })
      if (options.method === "POST") {
        return { ok: false, status: 422, async text() { return "<html>duplicate policy error</html>" } }
      }
      return {
        ok: true,
        status: 200,
        async text() {
          return '<a href="/store_policies/77/edit" aria-label="Edit Amazon — 30 days">Edit</a>'
        }
      }
    }
    globalThis.document = { querySelector: () => ({ content: "token" }) }

    const controller = new PolicyPicker()
    const attrs = {}
    const select = {
      value: "template:amazon-standard",
      setAttribute: (name, value) => { attrs[name] = value },
      removeAttribute: name => { delete attrs[name] },
      setCustomValidity: () => {},
      options: []
    }
    const option = {
      value: "template:amazon-standard",
      dataset: { templateId: "amazon-standard", templateStoreName: "Amazon", windowDays: "30" },
      selected: true,
      textContent: "Amazon — 30 days"
    }
    select.options = [ option ]
    controller.select = select
    controller.createUrlValue = "/store_policies"
    controller.errorElement = null

    const id = await controller.createPolicyForOption(option)

    assert.equal(id, "77")
    assert.equal(option.value, "77")
    assert.equal(option.dataset.templateId, undefined)
    assert.equal(option.textContent, "Amazon — 30 days")
    assert.equal(select.value, "77")
    assert.deepEqual(calls.map(call => call.method), [ "POST", "GET" ])
  } finally {
    globalThis.fetch = previousFetch
    globalThis.document = previousDocument
  }
})

test("a failed built-in policy creation surfaces an error and does not silently drop submission", async () => {
  const controller = new PolicyPicker()
  let prevented = false
  let requested = 0
  const option = { value: "template:amazon-standard", selected: true, dataset: {} }
  const errorElement = {
    className: "",
    textContent: "",
    attrs: {},
    removed: false,
    setAttribute(name, value) { this.attrs[name] = value },
    remove() { this.removed = true }
  }
  const select = {
    selectedOptions: [ option ],
    ownerDocument: { createElement: () => errorElement },
    insertAdjacentElement: () => {}
  }
  controller.select = select
  controller.form = {
    querySelector: () => null,
    requestSubmit: () => { requested += 1 }
  }
  controller.resubmitting = false
  controller.pendingSubmit = null
  controller.pendingCreates = new Map()
  controller.errorElement = null
  controller.ensurePolicyForOption = async () => { throw new Error("Could not create or find the store policy.") }

  controller.blockTemplateSubmit({
    preventDefault() { prevented = true },
    stopImmediatePropagation() {},
    submitter: { id: "submitter" }
  })
  await controller.pendingSubmit

  assert.equal(prevented, true)
  assert.equal(requested, 0)
  assert.match(errorElement.textContent, /Could not create or find the store policy/)
  assert.equal(errorElement.attrs.role, "alert")
})

test("formaction handoff submissions are not blocked or materialized by the picker", () => {
  const controller = new PolicyPicker()
  let prevented = 0
  let stopped = 0
  let ensured = 0
  controller.select = { selectedOptions: [ { value: "template:amazon-standard" } ] }
  controller.form = {}
  controller.resubmitting = false
  controller.pendingSubmit = null
  controller.pendingCreates = new Map()
  controller.ensurePolicyForOption = async () => { ensured += 1 }

  controller.blockTemplateSubmit({
    preventDefault() { prevented += 1 },
    stopImmediatePropagation() { stopped += 1 },
    submitter: { getAttribute: name => name === "formaction" ? "/store_policies/from_purchase" : null }
  })

  assert.equal(prevented, 0)
  assert.equal(stopped, 0)
  assert.equal(ensured, 0)
  assert.equal(controller.pendingSubmit, null)
})

test("availableTemplates treats 'The Home Depot' and 'Home Depot' as the same store", () => {
  const existing = [
    { value: "1", textContent: "The Home Depot — 90 days", dataset: { windowDays: "90" } }
  ]
  const ids = availableTemplates(existing).map(template => template.id)
  assert.equal(ids.includes("homedepot-standard"), false)
  assert.equal(ids.includes("amazon-standard"), true)
})
