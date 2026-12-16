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
