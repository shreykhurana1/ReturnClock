import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import test from "node:test"

const source = await readFile(new URL("../../app/javascript/controllers/rc_purchase_filter_controller.js", import.meta.url), "utf8")
const { default: Filter } = await import(`data:text/javascript,${encodeURIComponent(source.replace('import { Controller } from "@hotwired/stimulus"', 'class Controller {}'))}`)

function build(url = "https://example.test/history", pageSize = 6, storage = new Map(), notice = null, account = "1") {
  globalThis.sessionStorage = { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key) }
  globalThis.window = {
    location: new URL(url),
    history: { state: { turbo: true }, replaceState(state, title, next) { window.location = new URL(next) } }
  }
  globalThis.document = { baseURI: url }
  globalThis.requestAnimationFrame = fn => fn()
  const controller = new Filter()
  controller.scopeValue = account
  controller.controlsTargets = [{ hidden: true }]
  controller.pageSizeValue = pageSize
  controller.element = { querySelectorAll: () => [], querySelector: () => notice ? { textContent: notice } : null }
  controller.groupHeadingTargets = []
  controller.cardTargets = Array.from({ length: 9 }, (_, i) => ({ id: `purchase_${i + 1}`, dataset: { status: i === 8 ? "keeping" : "refunded", searchText: `Book ${i} Campus Store` } }))
  controller.buttonTargets = ["all", "refunded", "expired", "keeping"].map(value => ({
    dataset: { rcPurchaseFilterValue: value },
    classList: { toggle() {} },
    setAttribute(name, pressed) { this[name] = pressed }
  }))
  for (const target of ["Count", "Empty", "Query", "Clear", "Pagination"]) controller[`has${target}Target`] = true
  controller.countTarget = { dataset: {}, textContent: "9 records" }
  controller.emptyTarget = {}
  controller.queryTarget = { focus() {} }
  controller.clearTarget = {}
  controller.paginationTarget = {}
  controller.previousTarget = {}
  controller.nextTarget = {}
  controller.pageStatusTarget = {}
  controller.hasResetTarget = true
  controller.resetTarget = {}
  controller.connect()
  return controller
}

const visible = controller => controller.cardTargets.filter(card => !card.hidden)

test("filters before paginating, updates counts and clamps both page boundaries", () => {
  const c = build()
  assert.equal(visible(c).length, 6)
  assert.equal(c.previousTarget.disabled, true)
  c.filter({ currentTarget: c.buttonTargets[1] })
  assert.equal(c.countTarget.textContent, "8 records")
  c.next()
  assert.equal(visible(c).length, 2)
  assert.equal(c.pageStatusTarget.textContent, "Page 2 of 2")
  assert.equal(c.nextTarget.disabled, true)
  c.next()
  assert.equal(c.state.page, 2)
  c.filter({ currentTarget: c.buttonTargets[2] })
  assert.equal(visible(c).length, 0)
  assert.equal(c.emptyTarget.hidden, false)
  assert.equal(c.paginationTarget.hidden, true)
  assert.equal(c.buttonTargets[2]["aria-pressed"], "true")
})

test("searches case-insensitively within the selected filter and treats percent literally", () => {
  const c = build("https://example.test/history?filter=refunded&page=2")
  c.queryTarget.value = "BOOK 0"
  c.search({ preventDefault() {} })
  assert.equal(c.state.page, 1)
  assert.equal(visible(c).length, 1)
  assert.equal(c.countTarget.textContent, "1 record")
  assert.equal(window.location.searchParams.has("q"), false)
  assert.equal(c.controlsTargets[0].hidden, false)
  c.queryTarget.value = "%"
  c.search({ preventDefault() {} })
  assert.equal(visible(c).length, 0)
  c.clear()
  assert.equal(visible(c).length, 6)
  assert.equal(c.state.filter, "refunded")
})

test("restores explicit URL state and consumes a same-account same-list mutation snapshot", () => {
  const storage = new Map()
  let c = build("https://example.test/history?filter=refunded&page=2", 6, storage)
  assert.equal(visible(c).length, 2)
  c.remember({ target: { matches: () => true, action: "https://example.test/purchases/7" } })
  c = build("https://example.test/history", 6, storage, "Purchase updated.")
  assert.equal(c.state.filter, "refunded")
  assert.equal(c.state.page, 2)
  assert.equal(storage.size, 0)
  c = build("https://example.test/history?filter=bogus&page=999")
  assert.equal(c.state.filter, "all")
  assert.equal(c.state.page, 2)
})

test("unpaginated lists keep all matching cards and show no pagination", () => {
  const c = build("https://example.test/dashboard?q=campus", 0)
  assert.equal(visible(c).length, 9)
  assert.equal(c.paginationTarget.hidden, true)
  assert.match(c.countTarget.textContent, /Showing 9 of 9 records/)
  assert.equal(window.location.searchParams.has("q"), false)
})


test("previous and next update the controls and clamp page values", () => {
  const c = build()
  c.next()
  assert.equal(c.state.page, 2)
  assert.equal(c.pageStatusTarget.textContent, "Page 2 of 2")
  assert.equal(c.nextTarget.disabled, true)
  c.next()
  assert.equal(c.state.page, 2)
  c.previous()
  assert.equal(c.state.page, 1)
  assert.equal(c.previousTarget.disabled, true)
  c.previous()
  assert.equal(c.state.page, 1)
})

test("distinguishes empty search, status and combined results; reset restores records", () => {
  const c = build()
  c.queryTarget.value = "missing"
  c.search({ preventDefault() {} })
  assert.equal(c.emptyTarget.textContent, "No purchases match your search.")
  c.filter({ currentTarget: c.buttonTargets[2] })
  assert.equal(c.emptyTarget.textContent, "No purchases match your search and filter.")
  c.clear()
  assert.equal(c.emptyTarget.textContent, "No purchases match this status.")
  c.reset()
  assert.equal(c.resetTarget.hidden, true)
  assert.equal(visible(c).length, 6)
})

test("failed or cross-list submissions cannot leave stale filter snapshots", () => {
  const storage = new Map()
  const c = build("https://example.test/history?filter=refunded", 6, storage)
  const form = { matches: () => true, action: "https://example.test/purchases/7" }
  c.remember({ target: form })
  assert.equal(storage.size, 1)
  c.finish({ target: form, detail: { success: false } })
  assert.equal(storage.size, 0)
  c.remember({ target: form })
  c.finish({ target: form, detail: { success: true, fetchResponse: { response: { redirected: true, url: "https://example.test/dashboard" } } } })
  assert.equal(storage.size, 0)
  c.remember({ target: form })
  const fresh = build("https://example.test/history", 6, storage)
  assert.equal(fresh.state.filter, "all")
  assert.equal(storage.size, 0)
})

test("dashboard expansion label counts only matching cards", () => {
  const c = build("https://example.test/dashboard", 0)
  const label = {}
  const details = { open: false, querySelectorAll: () => c.cardTargets.slice(6), querySelector: () => label }
  c.element.querySelectorAll = selector => selector === "details.rc-expand" ? [details] : []
  c.queryTarget.value = "Book 7"
  c.search({ preventDefault() {} })
  assert.equal(label.textContent, "Show 1 more record")
  assert.equal(details.open, true)
  c.clear()
  assert.equal(label.textContent, "Show 3 more records")
  assert.equal(details.open, false)
})

test("confirmed creation resets filters without guessing even a unique new ID", () => {
  const storage = new Map()
  let c = build("https://example.test/history?filter=expired&q=missing", 6, storage)
  c.cardTargets.pop()
  c.remember({ target: { matches: () => true, action: "https://example.test/purchases" } })
  c = build("https://example.test/history", 6, storage, "Purchase added.")
  assert.equal(c.state.filter, "all")
  assert.equal(c.state.query, "")
  assert.equal(c.state.page, 1)
  assert.equal(c.newCard, undefined)
  assert.equal(visible(c).length, 6)
  assert.equal(storage.size, 0)
})

test("confirmed cross-list creation resets filters without a source snapshot", () => {
  const c = build("https://example.test/history", 6, new Map(), "Purchase added.")
  assert.equal(c.state.filter, "all")
  assert.equal(c.state.page, 1)
  assert.equal(c.newCard, undefined)
})

test("search text remains tab-local, expires, and is scoped by account and list", () => {
  const storage = new Map()
  let c = build("https://example.test/history", 6, storage)
  c.queryTarget.value = "Book 0"
  c.search({ preventDefault() {} })
  assert.equal(window.location.searchParams.has("q"), false)
  assert.equal(visible(c).length, 1)
  c = build("https://example.test/history", 6, storage)
  assert.equal(c.state.query, "Book 0")
  assert.equal(visible(c).length, 1)
  assert.equal(build("https://example.test/dashboard", 0, storage).state.query, "")
  assert.equal(build("https://example.test/history", 6, storage, null, "2").state.query, "")
  storage.set("returnclock:list-search:1:/history", JSON.stringify({ query: "Book 0", savedAt: Date.now() - 31 * 60 * 1000 }))
  c = build("https://example.test/history", 6, storage)
  assert.equal(c.state.query, "")
  assert.equal(storage.has("returnclock:list-search:1:/history"), false)
})

test("clearing a search removes its stored text", () => {
  const storage = new Map()
  const c = build("https://example.test/history", 6, storage)
  c.queryTarget.value = "Book 0"
  c.search({ preventDefault() {} })
  assert.equal(storage.has("returnclock:list-search:1:/history"), true)
  c.clear()
  assert.equal(storage.has("returnclock:list-search:1:/history"), false)
  assert.equal(visible(c).length, 6)
})
