import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import test from "node:test"

const source = await readFile(new URL("../../app/javascript/controllers/rc_policy_template_controller.js", import.meta.url), "utf8")
const { default: PolicyTemplate, normalizePolicyKey } = await import(`data:text/javascript,${encodeURIComponent(source.replace('import { Controller } from "@hotwired/stimulus"', 'class Controller {}'))}`)

function field(value = "") {
  const events = []
  return {
    value,
    events,
    ownerDocument: null,
    dispatchEvent(event) { events.push(event.type); return true }
  }
}

function variant(overrides = {}) {
  const badge = { hidden: true }
  const classes = new Set()
  const attributes = {}
  return {
    dataset: {
      templateId: "amazon-apple",
      storeName: "Amazon — Apple",
      windowDays: "15",
      templateNote: "Apple products: 15 days.",
      templateLabel: "Amazon — Apple (15 days)",
      ...overrides
    },
    badge,
    attributes,
    classList: { toggle(name, value) { value ? classes.add(name) : classes.delete(name) } },
    classes,
    setAttribute(name, value) { attributes[name] = String(value) },
    getAttribute(name) { return attributes[name] ?? null },
    querySelector(selector) { return selector === ".rc-template-existing-badge" ? badge : null }
  }
}

function build({ existing = [], variants = null, storeName = "", windowDays = "" } = {}) {
  const controller = new PolicyTemplate()
  const storeInput = field(storeName)
  const windowInput = field(windowDays)
  const status = { textContent: "" }
  const note = { textContent: "", hidden: true }
  const reset = { hidden: true }
  const buttons = variants || [variant()]

  Object.assign(controller, {
    storeNameTarget: storeInput,
    windowDaysTarget: windowInput,
    hasStoreNameTarget: true,
    hasWindowDaysTarget: true,
    hasVariantTarget: true,
    variantTargets: buttons,
    hasStatusTarget: true,
    statusTarget: status,
    hasNoteTarget: true,
    noteTarget: note,
    hasResetTarget: true,
    resetTarget: reset,
    existingValue: JSON.stringify(existing),
    userValue: "7",
    hasSearchTarget: false,
    hasStoreTarget: false,
    hasEmptyTarget: false,
    hasCountTarget: false
  })
  controller.connect()
  return { controller, storeInput, windowInput, status, note, reset, buttons }
}

test("selecting a template fills both fields and dispatches input and change events", () => {
  const { controller, storeInput, windowInput, status, note, reset, buttons } = build()
  const button = buttons[0]
  controller.select({ currentTarget: button })

  assert.equal(storeInput.value, "Amazon — Apple")
  assert.equal(windowInput.value, "15")
  assert.deepEqual(storeInput.events, [ "input", "change" ])
  assert.deepEqual(windowInput.events, [ "input", "change" ])
  assert.equal(button.getAttribute("aria-pressed"), "true")
  assert.equal(note.textContent, "Apple products: 15 days.")
  assert.equal(note.hidden, false)
  assert.equal(reset.hidden, true)
  assert.match(status.textContent, /Selected template: Amazon — Apple \(15 days\)/)
})

test("editing the days after choosing a template shows a private override and reset restores the template", () => {
  const { controller, storeInput, windowInput, status, reset, buttons } = build()
  controller.select({ currentTarget: buttons[0] })

  windowInput.value = "20"
  controller.syncSelection()

  assert.match(status.textContent, /Private override: Amazon — Apple — 20 days \(template default: 15 days\)/)
  assert.equal(reset.hidden, false)

  controller.reset()
  assert.equal(storeInput.value, "Amazon — Apple")
  assert.equal(windowInput.value, "15")
  assert.equal(reset.hidden, true)
  assert.match(status.textContent, /Selected template: Amazon — Apple \(15 days\)/)
})

test("templates matching an existing policy are marked already saved", () => {
  const standard = variant({ templateId: "amazon-standard", storeName: "Amazon — Standard", windowDays: "30", templateLabel: "Amazon — Standard (30 days)" })
  const apple = variant()
  const { buttons } = build({ existing: [ [ "Amazon — Standard", 30 ] ], variants: [ standard, apple ] })

  assert.equal(buttons[0].dataset.existing, "true")
  assert.equal(buttons[0].querySelector(".rc-template-existing-badge").hidden, false)
  assert.equal(buttons[0].classes.has("is-existing"), true)
  assert.equal(buttons[1].dataset.existing, "false")
  assert.equal(buttons[1].querySelector(".rc-template-existing-badge").hidden, true)
})

test("prefill saved by the order email importer fills fields once and clears storage", () => {
  const saved = new Map()
  globalThis.sessionStorage = {
    getItem: key => saved.has(key) ? saved.get(key) : null,
    setItem: (key, value) => saved.set(key, String(value)),
    removeItem: key => saved.delete(key)
  }
  try {
    saved.set("rcPolicyTemplatePrefill", JSON.stringify({
      user_id: "7", store_name: "Amazon — Apple", window_days: 15, template_id: "amazon-apple"
    }))
    const { storeInput, windowInput } = build()
    assert.equal(storeInput.value, "Amazon — Apple")
    assert.equal(windowInput.value, "15")
    assert.equal(saved.has("rcPolicyTemplatePrefill"), false)
  } finally {
    delete globalThis.sessionStorage
  }
})

test("normalized policy keys treat dash styles and spacing consistently", () => {
  assert.equal(normalizePolicyKey("Amazon — Standard", "30"), normalizePolicyKey("amazon - standard", 30))
  assert.notEqual(normalizePolicyKey("Amazon — Standard", "30"), normalizePolicyKey("Amazon — Apple", "15"))
})

test("edit on a built-in policy card creates the private copy and opens its edit form directly", async () => {
  const button = { textContent: "Edit", disabled: false }
  const card = { dataset: { storeName: "Amazon — Standard", windowDays: "30", templateId: "amazon-standard" }, closest: () => card }
  button.closest = () => card
  const controller = new PolicyTemplate()
  Object.assign(controller, {
    userValue: "7",
    createUrlValue: "/store_policies",
    editUrlTemplateValue: "/store_policies/__ID__/edit"
  })
  const previousDocument = globalThis.document
  const previousWindow = globalThis.window
  const previousFetch = globalThis.fetch
  globalThis.document = { querySelector: selector => selector === 'meta[name="csrf-token"]' ? { content: "token" } : null }
  globalThis.window = { location: { href: "", reload() {} } }
  let captured
  globalThis.fetch = async (url, options) => {
    captured = { url, options }
    return {
      text: async () => '<a href="/store_policies/42/edit" aria-label="Edit Amazon — Standard">Edit</a>'
    }
  }
  try {
    await controller.editTemplate({ currentTarget: button })
    assert.equal(captured.url, "/store_policies")
    assert.equal(captured.options.method, "POST")
    assert.equal(captured.options.headers["X-CSRF-Token"], "token")
    assert.equal(captured.options.body.get("store_policy[store_name]"), "Amazon — Standard")
    assert.equal(captured.options.body.get("store_policy[window_days]"), "30")
    assert.equal(captured.options.body.get("authenticity_token"), "token")
    assert.equal(globalThis.window.location.href, "/store_policies/42/edit")
  } finally {
    globalThis.document = previousDocument
    globalThis.window = previousWindow
    globalThis.fetch = previousFetch
  }
})

test("delete on a built-in policy card removes it and remembers the hidden template", () => {
  const saved = new Map()
  globalThis.localStorage = {
    getItem: key => saved.has(key) ? saved.get(key) : null,
    setItem: (key, value) => saved.set(key, String(value))
  }
  try {
    let removed = false
    const card = { dataset: { templateId: "amazon-standard" }, remove: () => { removed = true } }
    const button = { closest: selector => selector === '[data-rc-policy-template-target="card"]' ? card : null }
    const controller = new PolicyTemplate()
    controller.userValue = "7"
    controller.deleteTemplate({ currentTarget: button })
    assert.equal(removed, true)
    assert.deepEqual(JSON.parse(saved.get("rcHiddenPolicyTemplates:7")), [ "amazon-standard" ])
  } finally {
    delete globalThis.localStorage
  }
})

test("hidden built-in templates are removed when the page connects", () => {
  const saved = new Map([ [ "rcHiddenPolicyTemplates:7", JSON.stringify([ "amazon-standard" ]) ] ])
  globalThis.localStorage = {
    getItem: key => saved.has(key) ? saved.get(key) : null,
    setItem: (key, value) => saved.set(key, String(value))
  }
  try {
    let removed = false
    const hiddenCard = { dataset: { templateId: "amazon-standard" }, remove: () => { removed = true } }
    const visibleCard = { dataset: { templateId: "nike-standard" }, remove: () => {} }
    const controller = new PolicyTemplate()
    Object.assign(controller, {
      existingValue: "[]",
      userValue: "7",
      hasVariantTarget: false,
      hasCardTarget: true,
      cardTargets: [ hiddenCard, visibleCard ],
      hasStoreNameTarget: false,
      hasWindowDaysTarget: false
    })
    controller.connect()
    assert.equal(removed, true)
  } finally {
    delete globalThis.localStorage
  }
})
