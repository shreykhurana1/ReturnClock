import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import test from "node:test"

const source = await readFile(new URL("../../app/javascript/controllers/rc_purchase_modal_controller.js", import.meta.url), "utf8")
const { default: Modal, visits, cacheClears } = await import(`data:text/javascript,${encodeURIComponent(source
  .replace('import { Controller } from "@hotwired/stimulus"', 'class Controller {}')
  .replace('import { Turbo } from "@hotwired/turbo-rails"', 'export const visits = []; export const cacheClears = []; const Turbo = { cache: { clear: () => cacheClears.push(true) }, visit: (...args) => visits.push(args) }'))}`)

test("successful purchase, policy, and delete forms render the already-fetched redirect", async () => {
  for (const purchaseForm of [true, false]) {
    const controller = new Modal()
    controller.element = { open: true }
    controller.frameTarget = { contains: () => true }
    let closed = false
    let prevented = false
    controller.close = () => { closed = true }
    const responseHTML = "<main>Saved successfully.</main>"
    const response = { ok: true, redirected: true, status: 200, url: "http://example.test/dashboard" }
    const previousClears = cacheClears.length
    await controller.saved({
      preventDefault: () => { prevented = true },
      target: { matches: () => true, querySelector: () => purchaseForm, dataset: { modalSave: String(!purchaseForm) } },
      detail: { fetchResponse: { response, responseHTML: Promise.resolve(responseHTML) } }
    })
    assert.equal(prevented, true)
    assert.equal(closed, true)
    assert.equal(cacheClears.length, previousClears + 1)
    assert.deepEqual(visits.at(-1), [response.url, { shouldCacheSnapshot: false, response: { statusCode: 200, redirected: true, responseHTML } }])
  }
})

test("validation failures and policy-to-purchase redirects remain in the frame", async () => {
  const controller = new Modal()
  controller.element = { open: true }
  controller.frameTarget = { contains: () => true }
  controller.close = () => assert.fail("the modal must remain open")
  for (const [ok, redirected, modalSave] of [[false, false, "true"], [true, true, "false"]]) {
    const visitCount = visits.length
    await controller.saved({
      preventDefault: () => assert.fail("Turbo must handle this frame response"),
      target: { matches: () => true, querySelector: () => false, dataset: { modalSave } },
      detail: { fetchResponse: { response: { ok, redirected } } }
    })
    assert.equal(visits.length, visitCount)
  }
})

test("frame-missing navigation reuses the Response rather than fetching its URL again", () => {
  const controller = new Modal()
  let closed = false
  controller.close = () => { closed = true }
  const response = { url: "http://example.test/history" }
  controller.navigate({ preventDefault() {}, detail: { response, visit: value => assert.equal(value, response) } })
  assert.equal(closed, true)
})


test("ignores submissions outside the open modal and all submissions while closed", async () => {
  const controller = new Modal()
  controller.close = () => assert.fail("unrelated responses must not close the dialog")
  for (const [open, inside] of [[true, false], [false, true]]) {
    controller.element = { open }
    controller.frameTarget = { contains: () => inside }
    await controller.saved({ target: {}, preventDefault: () => assert.fail("must not intercept") })
  }
})

test("clears modal content and restores scroll synchronously before Turbo caches the page", () => {
  const controller = new Modal()
  globalThis.document = { body: { style: { overflow: "hidden" } } }
  controller.previousOverflow = "auto"
  controller.element = { open: true, close() { this.open = false } }
  let cleared = 0
  controller.frameTarget = { removeAttribute: name => assert.equal(name, "src"), replaceChildren: () => { cleared++ } }
  controller.beforeCache()
  assert.equal(controller.element.open, false)
  assert.equal(document.body.style.overflow, "auto")
  assert.equal(cleared, 1)
  controller.disconnect()
  assert.equal(document.body.style.overflow, "auto")
})

test("a late close event does not clear the content of a reopened modal", () => {
  const controller = new Modal()
  controller.element = { open: true }
  controller.frameTarget = { replaceChildren: () => assert.fail("must keep the open frame") }
  controller.reset()
})


test("modal network errors have one dismissible local notice", () => {
  const controller = new Modal()
  controller.element = { open: true, contains: () => true }
  controller.hasNetworkMessageTarget = controller.hasNetworkTextTarget = true
  controller.networkMessageTarget = { hidden: true }
  controller.networkTextTarget = {}
  controller.networkError({ target: {} })
  assert.equal(controller.networkMessageTarget.hidden, false)
  assert.match(controller.networkTextTarget.textContent, /Network request failed/)
  controller.dismissError()
  assert.equal(controller.networkMessageTarget.hidden, true)
})
