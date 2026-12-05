import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import test from "node:test"

const source = await readFile(new URL("../../app/javascript/controllers/rc_list_state_controller.js", import.meta.url), "utf8")
const { default: ListState } = await import(`data:text/javascript,${encodeURIComponent(source.replace('import { Controller } from "@hotwired/stimulus"', 'class Controller {}'))}`)

function build() {
  const storage = new Map()
  globalThis.sessionStorage = { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key) }
  let scroll
  globalThis.window = { location: new URL("https://example.test/dashboard"), scrollY: 300, scrollTo: (x, y) => { scroll = y } }
  globalThis.requestAnimationFrame = callback => callback()
  globalThis.FormData = class { constructor(form) { this.form = form } get() { return this.form.status } }
  const details = { id: "return-deadlines-more", open: true }
  const card = { dataset: { status: "active" }, closest: () => details, top: 120, getBoundingClientRect() { return { top: this.top } } }
  const notice = { textContent: "Purchase updated." }
  globalThis.document = { baseURI: "https://example.test/", getElementById: id => id === "purchase_7" ? card : null }
  const controller = new ListState()
  controller.scopeValue = "1"
  controller.element = { querySelectorAll: () => [details], querySelector: () => notice }
  return { controller, card, details, notice, storage, scroll: () => scroll }
}

test("restores expanded groups and the updated card's viewport offset on the same list", () => {
  const { controller, card, details, storage, scroll } = build()
  controller.remember({ target: { matches: () => true, action: "https://example.test/purchases/7" } })
  details.open = false
  card.top = 220
  controller.connect()
  assert.equal(details.open, true)
  assert.equal(scroll(), 400)
  assert.equal(storage.size, 0)
})

test("only supplements a confirmed status change after a server success", () => {
  const { controller, card, notice } = build()
  controller.remember({ target: { matches: () => true, action: "https://example.test/purchases/7", status: "refunded" } })
  window.location = new URL("https://example.test/history")
  card.dataset.status = "refunded"
  controller.connect()
  assert.equal(notice.textContent, "Purchase updated. Marked as refunded; view it in History.")
})

test("does not claim a status change when the returned card still has the old status", () => {
  const { controller, notice } = build()
  controller.remember({ target: { matches: () => true, action: "https://example.test/purchases/7", status: "refunded" } })
  controller.connect()
  assert.equal(notice.textContent, "Purchase updated.")
})


test("failed saves remove the pending position; an unrelated visit cannot restore it", () => {
  const { controller, storage, notice, details } = build()
  const form = { matches: () => true, action: "https://example.test/purchases/7" }
  controller.remember({ target: form })
  controller.finish({ target: form, detail: { success: false } })
  assert.equal(storage.size, 0)
  controller.remember({ target: form })
  notice.textContent = "Different notice"
  details.open = false
  controller.connect()
  assert.equal(details.open, false)
  assert.equal(storage.size, 0)
})

test("offers a view-purchase action when a successfully updated record is hidden", () => {
  const { controller, card } = build()
  controller.hasHiddenNoticeTarget = true
  controller.hiddenNoticeTarget = { hidden: true }
  controller.hiddenMessageTarget = {}
  controller.revealButtonTarget = { dataset: {} }
  card.id = "purchase_7"
  controller.remember({ target: { matches: () => true, action: "https://example.test/purchases/7", status: "refunded" } })
  card.dataset.status = "refunded"
  card.hidden = true
  controller.connect()
  assert.equal(controller.hiddenNoticeTarget.hidden, false)
  assert.equal(controller.revealButtonTarget.dataset.purchaseId, "purchase_7")
})
