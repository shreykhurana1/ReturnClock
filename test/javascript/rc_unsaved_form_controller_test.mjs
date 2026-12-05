import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import test from "node:test"

const source = await readFile(new URL("../../app/javascript/controllers/rc_unsaved_form_controller.js", import.meta.url), "utf8")
const { default: UnsavedForm } = await import(`data:text/javascript,${encodeURIComponent(source.replace('import { Controller } from "@hotwired/stimulus"', 'class Controller {}'))}`)

function build(recovered = false) {
  const controller = new UnsavedForm()
  const field = { name: "purchase[item_name]", type: "text", value: "Book" }
  controller.element = { elements: [field, { name: "authenticity_token", type: "hidden", value: "token" }] }
  controller.recoveredValue = recovered
  controller.connect()
  return { controller, field }
}

function event() {
  return { prevented: false, preventDefault() { this.prevented = true } }
}

test("tracks actual edits and treats restoring the original value as clean", () => {
  const { controller, field } = build()
  assert.equal(controller.dirty(), false)
  field.value = "Changed"
  assert.equal(controller.dirty(), true)
  field.value = "Book"
  assert.equal(controller.dirty(), false)
})

test("a rejected discard preserves edits and an accepted discard clears the warning", () => {
  const { controller, field } = build()
  field.value = "Changed"
  globalThis.window = { confirm: () => false }
  const rejected = event()
  controller.discard(rejected)
  assert.equal(rejected.prevented, true)
  assert.equal(controller.dirty(), true)
  window.confirm = () => true
  const accepted = event()
  controller.discard(accepted)
  assert.equal(accepted.prevented, false)
  assert.equal(controller.dirty(), false)
})

test("recovered forms warn on browser unload and failed submissions retain protection", () => {
  const { controller } = build(true)
  const unload = event()
  controller.beforeUnload(unload)
  assert.equal(unload.prevented, true)
  controller.start()
  const inFlight = event()
  controller.discard(inFlight)
  assert.equal(inFlight.prevented, true)
  controller.finish({ detail: { success: false } })
  assert.equal(controller.dirty(), true)
  controller.start()
  controller.finish({ detail: { success: true } })
  assert.equal(controller.dirty(), false)
})

test("a policy handoff return does not prompt or discard the server-managed purchase draft", () => {
  const { controller } = build()
  controller.parentDraftValue = true
  controller.hasReturnUrlValue = true
  controller.returnUrlValue = "/purchases/new?draft=token"
  globalThis.document = { baseURI: "https://example.test/" }
  globalThis.window = { confirm: () => assert.fail("intentional handoff must not prompt") }
  const visit = { ...event(), detail: { url: "https://example.test/purchases/new?draft=token" } }
  controller.beforeVisit(visit)
  assert.equal(visit.prevented, false)
  assert.equal(controller.dirty(), false)
})


test("reminder checkbox changes are detected without storing passwords", () => {
  const { controller } = build()
  const checkbox = { name: "user[email_reminders_opted_in]", type: "checkbox", value: "1", checked: false }
  const password = { name: "user[password]", type: "password", value: "secret" }
  controller.element.elements.push(checkbox, password)
  controller.connect()
  password.value = "different"
  assert.equal(controller.dirty(), false)
  checkbox.checked = true
  assert.equal(controller.dirty(), true)
})

test("cancelled policy edits stay in the child frame while parent draft is preserved", () => {
  const { controller, field } = build()
  controller.parentDraftValue = true
  controller.hasReturnUrlValue = true
  controller.returnUrlValue = "/purchases/new?draft=token"
  globalThis.document = { baseURI: "https://example.test/" }
  globalThis.window = { confirm: () => false }
  field.value = "Changed store"
  const rejected = { ...event(), detail: { url: "https://example.test/purchases/new?draft=token" } }
  controller.beforeLink(rejected)
  assert.equal(rejected.prevented, true)
  assert.equal(controller.parentDraftValue, true)
  assert.equal(controller.dirty(), true)
  window.confirm = () => true
  const accepted = { ...event(), detail: rejected.detail }
  controller.beforeLink(accepted)
  assert.equal(accepted.prevented, false)
  assert.equal(controller.parentDraftValue, false)
  assert.equal(controller.dirty(), false)
})


test("cancelable history traversal protects dirty or in-flight forms without trapping clean navigation", () => {
  const { controller, field } = build()
  field.value = "Unsaved"
  globalThis.window = { confirm: () => false }
  const rejected = { ...event(), navigationType: "traverse", cancelable: true }
  controller.guardHistory(rejected)
  assert.equal(rejected.prevented, true)
  const unsupported = { ...event(), navigationType: "traverse", cancelable: false }
  controller.guardHistory(unsupported)
  assert.equal(unsupported.prevented, false)
  controller.start()
  const inFlight = { ...event(), navigationType: "traverse", cancelable: true }
  controller.guardHistory(inFlight)
  assert.equal(inFlight.prevented, true)
  controller.finish({ detail: { success: true } })
  const clean = { ...event(), navigationType: "traverse", cancelable: true }
  controller.guardHistory(clean)
  assert.equal(clean.prevented, false)
})

test("cancel link uses same-origin list source instead of interpreting purchase status", () => {
  const { controller } = build()
  controller.hasCancelLinkTarget = true
  controller.cancelLinkTarget = { href: "/dashboard" }
  controller.element.action = "https://example.test/purchases/5"
  controller.originScopeValue = "test-origin"
  globalThis.window = { location: new URL("https://example.test/purchases/5/edit") }
  globalThis.document = { referrer: "https://example.test/history?filter=refunded&page=2" }
  controller.resolveCancelLink()
  assert.equal(controller.cancelLinkTarget.href, "/history?filter=refunded&page=2")
  controller.originScopeValue = "another-account"
  controller.cancelLinkTarget.href = "/dashboard"
  document.referrer = "https://outside.example/history?filter=refunded"
  controller.resolveCancelLink()
  assert.equal(controller.cancelLinkTarget.href, "/dashboard")
})

test("noncancelable same-document back can restore only editable fields from tab memory", () => {
  globalThis.window = { location: new URL("https://example.test/dashboard"), confirm: () => true }
  const { controller, field } = build()
  controller.originScopeValue = "draft-account"
  controller.element.action = "https://example.test/purchases/7"
  controller.element.isConnected = true
  field.value = "Unfinished book"
  window.location = new URL("https://example.test/history")
  controller.rememberTraversalDraft()
  const { controller: reopened, field: newField } = build()
  reopened.originScopeValue = "draft-account"
  reopened.element.action = "https://example.test/purchases/7"
  newField.dispatchEvent = () => {}
  reopened.restoreTraversalDraft()
  assert.equal(newField.value, "Unfinished book")
  assert.equal(reopened.dirty(), true)
  assert.equal(reopened.element.elements[1].value, "token")
})

test("internal history updates and a form's own response do not discard edits", () => {
  const { controller, field } = build()
  globalThis.window = { confirm: () => assert.fail("not a user navigation") }
  globalThis.document = { baseURI: "https://example.test/" }
  field.value = "Unsaved"
  const internal = { ...event(), navigationType: "traverse", cancelable: true, userInitiated: false }
  controller.guardHistory(internal)
  assert.equal(internal.prevented, false)
  controller.beforeResponse({ target: controller.element, detail: { fetchResponse: { response: { url: "https://example.test/store_policies" } } } })
  const response = { ...event(), detail: { url: "https://example.test/store_policies" } }
  controller.beforeVisit(response)
  assert.equal(response.prevented, false)
  assert.equal(controller.dirty(), true)
})

test("failed navigation restores the previous dirty baseline and parent draft guard", () => {
  const { controller, field } = build()
  field.value = "Unfinished"
  controller.parentDraftValue = true
  globalThis.window = { confirm: () => true }
  controller.discard(event())
  assert.equal(controller.dirty(), false)
  controller.navigationFailed()
  assert.equal(controller.dirty(), true)
  assert.equal(controller.parentDraftValue, true)
  assert.equal(field.value, "Unfinished")
  window.confirm = () => false
  const retry = event()
  controller.discard(retry)
  assert.equal(retry.prevented, true)
})

test("a new gesture restores protection if an approved navigation never leaves", () => {
  const { controller, field } = build()
  field.value = "Unsaved"
  globalThis.window = { confirm: () => true }
  controller.discard(event())
  controller.resumeProtection()
  assert.equal(controller.dirty(), true)
  controller.start()
  controller.finish({ detail: { success: true } })
  assert.equal(controller.dirty(), false)
  controller.navigationFailed()
  assert.equal(controller.dirty(), false)
})

test("a slow departure GET keeps approval until abort restores the dirty baseline", () => {
  const { controller, field } = build()
  globalThis.document = { documentElement: {}, baseURI: "https://example.test/" }
  globalThis.window = { confirm: () => true }
  field.value = "Not saved"
  const url = "https://example.test/history"
  controller.discard({ ...event(), detail: { url } })
  const abort = new AbortController()
  controller.departureRequest({ target: document.documentElement, detail: { url, fetchOptions: { method: "GET", signal: abort.signal } } })
  assert.equal(controller.dirty(), false)
  assert.ok(controller.departure)
  abort.abort()
  assert.equal(controller.dirty(), true)
  assert.equal(field.value, "Not saved")
  assert.equal(controller.departure, null)
})

test("read-only links in a new tab do not approve departure or discard edits", () => {
  const { controller, field } = build()
  field.value = "Not saved"
  globalThis.window = { confirm: () => assert.fail("new tab must not prompt") }
  globalThis.document = { baseURI: "https://example.test/" }
  const link = { href: "https://example.test/history", target: "_blank", hasAttribute: () => false }
  const click = { ...event(), type: "click", button: 0, target: { closest: () => link } }
  controller.beforeLink(click)
  assert.equal(click.prevented, false)
  assert.equal(controller.dirty(), true)
  assert.ok(!controller.departure)
})

test("only the approved URL and exact request signal can restore a departure", () => {
  const { controller, field } = build()
  globalThis.document = { documentElement: {}, baseURI: "https://example.test/" }
  globalThis.window = { confirm: () => true }
  const url = "https://example.test/history"
  field.value = "Draft"
  controller.discard({ ...event(), detail: { url } })
  const unrelated = new AbortController(), actual = new AbortController()
  const request = (address, signal, headers = {}) => ({
    target: document.documentElement, detail: { url: address, fetchOptions: { method: "GET", signal, headers } }
  })
  controller.departureRequest(request("https://example.test/settings", unrelated.signal))
  controller.departureRequest(request(url, unrelated.signal, { "X-Sec-Purpose": "prefetch" }))
  assert.equal(controller.departureSignal, null)
  controller.departureRequest(request(url, actual.signal))
  assert.equal(controller.departureSignal, actual.signal)
  unrelated.abort()
  controller.navigationFailed({ detail: { request: { fetchOptions: { signal: unrelated.signal } } } })
  assert.equal(controller.dirty(), false)
  actual.abort()
  assert.equal(controller.dirty(), true)
  assert.equal(field.value, "Draft")
})

test("a canceled before-visit restores approval without waiting for a request", async () => {
  const { controller, field } = build()
  globalThis.document = { documentElement: {}, baseURI: "https://example.test/" }
  globalThis.window = { confirm: () => true }
  field.value = "Draft"
  const visit = { ...event(), type: "turbo:before-visit", detail: { url: "https://example.test/history" } }
  controller.beforeVisit(visit)
  assert.equal(controller.dirty(), false)
  visit.defaultPrevented = true
  await Promise.resolve()
  assert.equal(controller.dirty(), true)
})
