import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import test from "node:test"

const source = await readFile(new URL("../../app/javascript/controllers/rc_email_import_controller.js", import.meta.url), "utf8")
const {
  default: EmailImport,
  SAMPLE_EMAILS,
  htmlToText,
  normalizeEmailText,
  parseOrderEmail,
  extractPurchaseDate,
  suggestPolicyTemplate,
  matchPolicies,
  needsGlinerFallback,
  applyGlinerFallback,
  applyGlinerFirst,
  GLINER_FALLBACK_LABELS,
  GLINER_FALLBACK_THRESHOLD
} = await import(`data:text/javascript,${encodeURIComponent(source.replace('import { Controller } from "@hotwired/stimulus"', 'class Controller {}'))}`)

test("parses the Amazon plain-text sample with both items, date, order number, and order total", () => {
  const parsed = parseOrderEmail(SAMPLE_EMAILS[0])
  assert.equal(parsed.store, "Amazon")
  assert.equal(parsed.purchaseDate, "2026-12-14")
  assert.equal(parsed.orderNumber, "113-1234567-1234567")
  assert.equal(parsed.orderTotal, 30.97)
  assert.deepEqual(parsed.items.map(item => item.name), [
    "Anker USB-C Charging Cable 6ft (2-Pack)",
    "Amazon Basics Microfiber Cloth, 6-Pack"
  ])
  assert.equal(parsed.items[0].price, 12.99)
  assert.equal(parsed.items[0].quantity, 1)
  assert.equal(parsed.items[1].price, 8.99)
  assert.equal(parsed.items[1].quantity, 2)
})

test("parses Target and Best Buy samples and suggests matching templates", () => {
  const target = parseOrderEmail(SAMPLE_EMAILS[1])
  assert.equal(target.store, "Target")
  assert.equal(target.purchaseDate, "2026-12-14")
  assert.equal(target.orderTotal, 439.98)
  assert.equal(target.items.length, 2)
  assert.equal(target.items[0].name, "Apple AirPods Pro (2nd Generation)")
  assert.equal(target.items[0].price, 189.99)
  assert.equal(suggestPolicyTemplate(target).id, "target-standard")

  const bestBuy = parseOrderEmail(SAMPLE_EMAILS[2])
  assert.equal(bestBuy.store, "Best Buy")
  assert.equal(bestBuy.purchaseDate, "2026-12-10")
  assert.equal(bestBuy.orderTotal, 1099.99)
  assert.deepEqual(bestBuy.items.map(item => item.price), [ 499.99, 499.99 ])
  assert.equal(suggestPolicyTemplate(bestBuy).id, "bestbuy-standard")
})

test("parses a forwarded unknown-store email using its display name and line-item pattern", () => {
  const parsed = parseOrderEmail(SAMPLE_EMAILS[3])
  assert.equal(parsed.store, "Acme Coffee Roasters")
  assert.equal(parsed.purchaseDate, "2026-12-12")
  assert.equal(parsed.orderNumber, "1042")
  assert.equal(parsed.orderTotal, 66.5)
  assert.deepEqual(parsed.items.map(item => [ item.name, item.price, item.quantity, item.priceSource ]), [
    [ "Ethiopia Yirgacheffe Coffee 12oz", 18.5, 1, "line" ],
    [ "Ceramic Pour-Over Dripper", 24, 2, "each" ]
  ])
})

test("purchase date prefers explicit order labels over delivery, preorder, revised, and reminder dates", () => {
  assert.equal(extractPurchaseDate("Ships Sep 1, 2026. Order placed on Aug 20, 2026.").date, "2026-08-20")
  assert.equal(extractPurchaseDate("Order #AB1234\nDelivery: October 10, 2026\nOrder date: October 3, 2026").date, "2026-10-03")

  for (const text of [
    "Order #AB1234\nDelivery: October 10, 2026\nPreorder date: October 3, 2026",
    "Order #AB1234\nDelivery: October 10, 2026\nOrder date revised to October 3, 2026",
    "Order #AB1234\nDelivery October 10, 2026; reminder October 3, 2026"
  ]) {
    const result = extractPurchaseDate(text)
    assert.equal(result.date, "")
    assert.match(result.warning, /purchase|order date/i)
  }
})

test("ambiguous slash dates and impossible calendar dates stay blank with a warning", () => {
  const ambiguous = extractPurchaseDate("Order date: 03/04/2026\nDelivery: April 10, 2026")
  assert.equal(ambiguous.date, "")
  assert.match(ambiguous.warning, /ambiguous/)

  const invalid = extractPurchaseDate("Order date: February 30, 2026\nReminder: October 3, 2026")
  assert.equal(invalid.date, "")
  assert.match(invalid.warning, /Could not read the purchase date/)

  const unambiguous = extractPurchaseDate("Order date: 12/14/2026")
  assert.equal(unambiguous.date, "2026-12-14")
  assert.equal(unambiguous.warning, "")
})

test("order total ignores subtotals and shipping, and uses the order/grand total", () => {
  const parsed = parseOrderEmail("From: Amazon.com <auto-confirm@amazon.com>\nOrder date: December 1, 2026\n* Widget\nQuantity: 1\n$9.99\nSubtotal: $9.99\nShipping: $4.00\nTotal: $13.99")
  assert.equal(parsed.orderTotal, 13.99)

  const subtotalOnly = parseOrderEmail("From: Amazon.com <auto-confirm@amazon.com>\nOrder date: December 1, 2026\nSubtotal: $50.00\nShipping: $5.00")
  assert.equal(subtotalOnly.orderTotal, null)
})

test("single item without an item price falls back to order total with a visible warning", () => {
  const parsed = parseOrderEmail("From: Target <orders@target.com>\nOrder date: December 1, 2026\nWireless Mouse\nOrder total: $25.00")
  assert.equal(parsed.items.length, 1)
  assert.equal(parsed.items[0].price, 25)
  assert.equal(parsed.items[0].priceSource, "order_total")
  assert.match(parsed.warnings.join(" "), /Price taken from the order total/)
})

test("non-USD amounts are not guessed or converted", () => {
  const parsed = parseOrderEmail("From: Amazon.com <auto-confirm@amazon.com>\nOrder date: December 1, 2026\n* Widget\nQuantity: 1\n€19.99\nTotal: €24.99")
  assert.equal(parsed.items[0].price, null)
  assert.equal(parsed.orderTotal, null)
  assert.match(parsed.warnings.join(" "), /Non-USD currency/)
})

test("unknown emails leave missing store, date, and items blank with warnings instead of inventing values", () => {
  const parsed = parseOrderEmail("Hello,\nHere is a message with no order details.")
  assert.equal(parsed.store, "")
  assert.equal(parsed.purchaseDate, "")
  assert.deepEqual(parsed.items, [])
  assert.equal(parsed.orderTotal, null)
  assert.match(parsed.warnings.join(" "), /could not identify the store/i)
  assert.match(parsed.warnings.join(" "), /No clearly labeled purchase or order date/i)
  assert.match(parsed.warnings.join(" "), /No items were found/i)
})

test("htmlToText keeps block and table structure and strips scripts", () => {
  const html = `<html><body><script>evil()</script><table><tr><td>Order date:</td><td>December 5, 2026</td></tr><tr><td>Wireless Headphones</td><td>Qty: 1</td><td>$15.00</td></tr></table></body></html>`
  const text = htmlToText(html)
  assert.doesNotMatch(text, /evil/)
  const parsed = parseOrderEmail(text)
  assert.equal(parsed.purchaseDate, "2026-12-05")
  assert.equal(parsed.items[0].name, "Wireless Headphones")
  assert.equal(parsed.items[0].price, 15)
})

test("marketplace seller detection warns without losing the platform store", () => {
  const amazon = parseOrderEmail("From: Amazon.com <marketplace-noreply@amazon.com>\nOrder date: December 1, 2026\nSold by: Cool Gadgets LLC\n* Widget\nQuantity: 1\n$9.99\nGrand Total: $9.99")
  assert.equal(amazon.store, "Amazon")
  assert.equal(amazon.marketplace, true)
  assert.equal(amazon.seller, "Cool Gadgets LLC")
  assert.match(amazon.warnings.join(" "), /third-party seller|sold by/i)

  const targetPlus = parseOrderEmail("From: Target <orders@target.com>\nOrder date: December 1, 2026\nSold by: Target Plus Partner\n* Lamp\n$20.00\nOrder total: $20.00")
  assert.equal(targetPlus.store, "Target")
  assert.equal(targetPlus.marketplace, true)
  assert.equal(suggestPolicyTemplate(targetPlus).id, "target-standard")
})

test("suggests one Standard template per built-in store", () => {
  const expected = {
    "Amazon": "amazon-standard",
    "Walmart": "walmart-standard",
    "Target": "target-standard",
    "Best Buy": "bestbuy-standard",
    "Costco": "costco-standard",
    "Home Depot": "homedepot-standard",
    "Lowe's": "lowes-standard",
    "Nike": "nike-standard",
    "Apple": "apple-standard",
    "IKEA": "ikea-standard",
    "Sephora": "sephora-standard",
    "Zara": "zara-standard",
    "Wayfair": "wayfair-standard"
  }
  for (const [ store, id ] of Object.entries(expected)) {
    assert.equal(suggestPolicyTemplate({ store, items: [ { name: "Anything" } ] }).id, id)
  }
  assert.equal(suggestPolicyTemplate({ store: "Amazon", items: [ { name: "Apple AirPods Pro" } ] }).id, "amazon-standard")
  assert.equal(suggestPolicyTemplate({ store: "Costco", items: [ { name: "Paper Towels" } ] }).id, "costco-standard")
  assert.equal(suggestPolicyTemplate({ store: "Unknown Store" }), null)
})

test("matchPolicies preselects exact Standard matches and preserves private overrides for the same store", () => {
  const parsed = { store: "Amazon", subject: "", seller: "", marketplace: false, items: [ { name: "USB Cable" } ] }
  const policies = [
    { id: 1, store_name: "Amazon", window_days: 30, label: "Amazon — 30 days" },
    { id: 2, store_name: "Amazon — Apple", window_days: 15, label: "Amazon — Apple — 15 days" }
  ]
  assert.equal(matchPolicies(parsed, policies).selected.id, 1)

  const override = [ { id: 3, store_name: "Amazon", window_days: 20, label: "Amazon — 20 days" } ]
  assert.equal(matchPolicies(parsed, override).selected.id, 3)
})

test("matchPolicies requires a user choice when candidate policies tie", () => {
  const parsed = { store: "Costco", subject: "", seller: "", marketplace: false, items: [ { name: "Paper Towels" } ] }
  const policies = [
    { id: 1, store_name: "Costco", window_days: 30, label: "Costco — 30 days" },
    { id: 2, store_name: "Costco", window_days: 60, label: "Costco — 60 days" }
  ]
  const result = matchPolicies(parsed, policies)
  assert.equal(result.selected, null)
  assert.equal(result.candidates.length, 2)
})

test("matchPolicies suggests creating a template when no policy matches", () => {
  const parsed = { store: "Amazon", subject: "", seller: "", marketplace: false, items: [ { name: "Queen Mattress" } ] }
  const result = matchPolicies(parsed, [])
  assert.equal(result.selected, null)
  assert.deepEqual(result.candidates, [])
  assert.equal(result.suggestedTemplate.store_name, "Amazon")
  assert.equal(result.suggestedTemplate.window_days, 30)
})

function fakeClassList() {
  const classes = new Set()
  return {
    add: (...names) => names.forEach(name => classes.add(name)),
    remove: (...names) => names.forEach(name => classes.delete(name)),
    contains: name => classes.has(name)
  }
}

function fakeField(name) {
  return {
    name,
    value: "",
    events: [],
    focused: 0,
    scrolled: 0,
    classList: fakeClassList(),
    focus() { this.focused += 1 },
    scrollIntoView() { this.scrolled += 1 },
    ownerDocument: { defaultView: { Event: class FakeEvent { constructor(type) { this.type = type } } } },
    dispatchEvent(event) { this.events.push(event.type); return true }
  }
}

function fakeSubmitButton(label = "Add Purchase") {
  return {
    type: "submit",
    disabled: false,
    hidden: false,
    textContent: label,
    classList: fakeClassList(),
    focused: false,
    scrolled: false,
    hasAttribute: () => false,
    focus() { this.focused = true },
    scrollIntoView() { this.scrolled = true }
  }
}

function fakeSaveSummary() {
  return {
    classList: fakeClassList(),
    focused: false,
    scrolled: false,
    focus() { this.focused = true },
    scrollIntoView() { this.scrolled = true }
  }
}

test("apply fills only extracted fields, selects the matched policy, and highlights Add Purchase without submitting", () => {
  const controller = new EmailImport()
  const itemName = fakeField("purchase[item_name]")
  const price = fakeField("purchase[price]")
  const purchaseDate = fakeField("purchase[purchase_date]")
  const policy = fakeField("purchase[store_policy_id]")
  policy.options = [ { value: "" }, { value: "2" } ]
  const submitButton = fakeSubmitButton()
  const summary = fakeSaveSummary()
  const fields = {
    'purchase[item_name]': itemName,
    'purchase[price]': price,
    'purchase[purchase_date]': purchaseDate,
    'purchase[store_policy_id]': policy
  }
  let requestSubmitted = false
  controller.form = {
    querySelector: selector => {
      if (selector === ".rc-save-summary") return summary
      const match = /\[name="([^"]+)"\]/.exec(selector)
      return match ? fields[match[1]] || null : null
    },
    querySelectorAll: () => [ submitButton ],
    checkValidity: () => true,
    requestSubmit: () => { requestSubmitted = true }
  }
  controller.element = { ownerDocument: { defaultView: { Event: class FakeEvent { constructor(type) { this.type = type } } } } }
  controller.hasStatusTarget = true
  controller.statusTarget = { textContent: "" }
  controller.parsed = {
    store: "Amazon", marketplace: false, seller: "", purchaseDate: "2026-12-14", orderNumber: "123",
    orderTotal: 30.97, items: [
      { name: "First Item", price: 12.99, quantity: 1, priceSource: "line" },
      { name: "Second Item", price: 8.99, quantity: 1, priceSource: "line" }
    ], warnings: []
  }
  controller.selectedItemIndices = [ 0 ]
  controller.selectedPolicyId = "2"

  controller.apply()

  assert.equal(itemName.value, "First Item")
  assert.equal(price.value, "12.99")
  assert.equal(purchaseDate.value, "2026-12-14")
  assert.equal(policy.value, "2")
  assert.deepEqual(itemName.events, [ "input", "change" ])
  assert.deepEqual(policy.events, [ "input", "change" ])
  assert.equal(requestSubmitted, false)
  assert.match(controller.statusTarget.textContent, /All details filled\. Click Add Purchase to save\./)
  assert.equal(summary.scrolled, true)
  assert.equal(summary.classList.contains("rc-email-import-highlight"), true)
  assert.equal(summary.classList.contains("rc-email-import-highlight-summary"), true)
  assert.equal(submitButton.focused, false)
  assert.equal(submitButton.scrolled, false)
  assert.equal(submitButton.classList.contains("rc-email-import-highlight"), false)
  controller.disconnect()
})

test("apply jumps to and highlights the first missing field without submitting", () => {
  const controller = new EmailImport()
  const itemName = fakeField("purchase[item_name]")
  const purchaseDate = fakeField("purchase[purchase_date]")
  const policy = fakeField("purchase[store_policy_id]")
  const fields = {
    'purchase[item_name]': itemName,
    'purchase[price]': fakeField("purchase[price]"),
    'purchase[purchase_date]': purchaseDate,
    'purchase[store_policy_id]': policy
  }
  policy.options = [ { value: "" } ]
  let submitted = false
  controller.form = {
    querySelector: selector => {
      const match = /\[name="([^"]+)"\]/.exec(selector)
      return match ? fields[match[1]] || null : null
    },
    querySelectorAll: () => [],
    checkValidity: () => true,
    requestSubmit: () => { submitted = true }
  }
  controller.element = { ownerDocument: { defaultView: { Event: class FakeEvent { constructor(type) { this.type = type } } } } }
  controller.hasStatusTarget = true
  controller.statusTarget = { textContent: "" }
  controller.parsed = {
    store: "", marketplace: false, seller: "", purchaseDate: "", orderNumber: "", orderTotal: null,
    items: [], warnings: []
  }
  controller.selectedItemIndices = []
  controller.selectedPolicyId = null
  controller.match = null

  controller.apply()

  assert.equal(submitted, false)
  assert.equal(itemName.focused > 0, true)
  assert.equal(itemName.scrolled > 0, true)
  assert.equal(itemName.classList.contains("rc-email-import-highlight"), true)
  assert.equal(itemName.classList.contains("rc-email-import-highlight-summary"), false)
  assert.equal(purchaseDate.focused, 0)
  assert.match(controller.statusTarget.textContent, /Please complete: item name, purchase date, store policy/)
  controller.disconnect()
})

test("extract fills the form immediately and highlights Add Purchase when every required field is present", () => {
  const controller = new EmailImport()
  const itemName = fakeField("purchase[item_name]")
  const price = fakeField("purchase[price]")
  const purchaseDate = fakeField("purchase[purchase_date]")
  purchaseDate.value = "2026-12-16"
  const policy = fakeField("purchase[store_policy_id]")
  policy.options = [ { value: "" }, { value: "2" } ]
  const submitButton = fakeSubmitButton()
  const summary = fakeSaveSummary()
  const fields = {
    'purchase[item_name]': itemName,
    'purchase[price]': price,
    'purchase[purchase_date]': purchaseDate,
    'purchase[store_policy_id]': policy
  }
  controller.form = {
    querySelector: selector => {
      if (selector === ".rc-save-summary") return summary
      const match = /\[name="([^"]+)"\]/.exec(selector)
      return match ? fields[match[1]] || null : null
    },
    querySelectorAll: () => [ submitButton ],
    checkValidity: () => true
  }
  controller.element = { ownerDocument: { defaultView: { Event: class FakeEvent { constructor(type) { this.type = type } } } } }
  controller.inputTarget = { value: SAMPLE_EMAILS[0] }
  controller.policiesValue = [ { id: 2, store_name: "Amazon", window_days: 30, label: "Amazon �� 30 days" } ]
  controller.hasStatusTarget = true
  controller.statusTarget = { textContent: "" }

  controller.extract()

  assert.equal(itemName.value, "Anker USB-C Charging Cable 6ft (2-Pack); Amazon Basics Microfiber Cloth, 6-Pack")
  assert.equal(price.value, "21.98")
  assert.equal(purchaseDate.value, "2026-12-14")
  assert.equal(policy.value, "2")
  assert.match(controller.statusTarget.textContent, /All details filled\. Click Add Purchase to save\./)
  assert.equal(summary.classList.contains("rc-email-import-highlight"), true)
  assert.equal(summary.classList.contains("rc-email-import-highlight-summary"), true)
  assert.equal(submitButton.classList.contains("rc-email-import-highlight"), false)
  controller.disconnect()
})

test("items found supports toggling multiple selections and updates the form with combined names and summed prices", () => {
  const controller = new EmailImport()
  const itemName = fakeField("purchase[item_name]")
  const price = fakeField("purchase[price]")
  const fields = {
    'purchase[item_name]': itemName,
    'purchase[price]': price
  }
  controller.form = {
    dataset: {},
    querySelector: selector => {
      const match = /\[name="([^"]+)"\]/.exec(selector)
      return match ? fields[match[1]] || null : null
    },
    querySelectorAll: () => []
  }
  controller.element = { ownerDocument: { defaultView: { Event: class FakeEvent { constructor(type) { this.type = type } } } } }
  controller.parsed = {
    store: "Amazon", items: [
      { name: "First Item", price: 12.99 },
      { name: "Second Item", price: 8.99 },
      { name: "Third Item", price: null }
    ]
  }
  controller.selectedItemIndices = [ 0 ]

  controller.selectItem(1)
  assert.deepEqual(controller.selectedItemIndices, [ 0, 1 ])
  assert.equal(controller.form.dataset.rcSelectedItems, JSON.stringify([ "First Item", "Second Item" ]))
  assert.equal(itemName.value, "First Item; Second Item")
  assert.equal(price.value, "21.98")
  assert.deepEqual(itemName.events, [ "input", "change" ])

  controller.selectItem(2)
  assert.deepEqual(controller.selectedItemIndices, [ 0, 1, 2 ])
  assert.equal(controller.form.dataset.rcSelectedItems, JSON.stringify([ "First Item", "Second Item", "Third Item" ]))
  assert.equal(itemName.value, "First Item; Second Item; Third Item")
  assert.equal(price.value, "21.98")

  controller.selectItem(0)
  assert.deepEqual(controller.selectedItemIndices, [ 1, 2 ])
  assert.equal(controller.form.dataset.rcSelectedItems, JSON.stringify([ "Second Item", "Third Item" ]))
  assert.equal(itemName.value, "Second Item; Third Item")
  assert.equal(price.value, "8.99")

  controller.selectItem(1)
  controller.selectItem(2)
  assert.deepEqual(controller.selectedItemIndices, [])
  assert.equal("rcSelectedItems" in controller.form.dataset, false)
  assert.equal(itemName.value, "")
  assert.equal(price.value, "")
})

test("extract uses the preloaded model first and falls back to rules when model extraction fails", async () => {
  const controller = new EmailImport()
  const itemName = fakeField("purchase[item_name]")
  const price = fakeField("purchase[price]")
  const purchaseDate = fakeField("purchase[purchase_date]")
  purchaseDate.value = "2026-12-16"
  const policy = fakeField("purchase[store_policy_id]")
  policy.options = [ { value: "" }, { value: "2" } ]
  const status = fakeField("purchase[status]")
  status.options = [ { value: "" }, { value: "active" } ]
  const fields = {
    'purchase[item_name]': itemName,
    'purchase[price]': price,
    'purchase[purchase_date]': purchaseDate,
    'purchase[store_policy_id]': policy,
    'purchase[status]': status
  }
  controller.form = {
    querySelector: selector => {
      if (selector === ":invalid") return null
      const match = /\[name="([^"]+)"\]/.exec(selector)
      return match ? fields[match[1]] || null : null
    },
    querySelectorAll: () => [],
    checkValidity: () => true
  }
  controller.element = { ownerDocument: { defaultView: { Event: class FakeEvent { constructor(type) { this.type = type } } } } }
  controller.inputTarget = { value: SAMPLE_EMAILS[0] }
  controller.policiesValue = [ { id: 2, store_name: "Amazon", window_days: 30, label: "Amazon — 30 days" } ]
  controller.hasStatusTarget = true
  controller.statusTarget = { textContent: "" }
  controller.initialPurchaseDate = "2026-12-16"
  controller.hasExtractTarget = true
  controller.extractTarget = {
    disabled: false,
    attrs: {},
    setAttribute(name, value) { this.attrs[name] = value }
  }
  controller.hasExtractLabelTarget = true
  controller.extractLabelTarget = { textContent: "Extract details" }
  let modelCalls = 0
  controller.glinerClient = {
    ready: true,
    extract: async () => {
      modelCalls += 1
      throw new Error("model unavailable")
    }
  }

  controller.extract()
  assert.equal(controller.extractTarget.disabled, true)
  assert.equal(controller.extractTarget.attrs["aria-busy"], "true")
  assert.equal(controller.extractLabelTarget.textContent, "Extracting details...")
  await new Promise(resolve => setImmediate(resolve))
  await new Promise(resolve => setImmediate(resolve))

  assert.equal(modelCalls, 1)
  assert.equal(controller.extractTarget.disabled, false)
  assert.equal(controller.extractTarget.attrs["aria-busy"], "false")
  assert.equal(controller.extractLabelTarget.textContent, "Extract details")
  assert.equal(itemName.value, "Anker USB-C Charging Cable 6ft (2-Pack); Amazon Basics Microfiber Cloth, 6-Pack")
  assert.equal(price.value, "21.98")
  assert.equal(purchaseDate.value, "2026-12-14")
  assert.equal(policy.value, "2")
  assert.match(controller.statusTarget.textContent, /All details filled\. Click Add Purchase to save\./)
})

test("multi-card save reports unsaved items on partial failure and retries only the remaining items", async () => {
  const previousFormData = globalThis.FormData
  const previousFetch = globalThis.fetch
  const previousDocument = globalThis.document
  const previousWindow = globalThis.window
  const postedNames = []
  const postedPrices = []
  let failSecond = true
  let assignedUrl = ""
  try {
    globalThis.FormData = class FakeFormData {
      constructor() {
        this.values = new Map([
          [ "authenticity_token", "token" ],
          [ "purchase[purchase_date]", "2026-12-14" ],
          [ "purchase[store_policy_id]", "111" ],
          [ "purchase[status]", "active" ]
        ])
      }
      set(key, value) { this.values.set(key, value) }
      entries() { return this.values.entries() }
    }
    globalThis.fetch = async (url, options) => {
      postedNames.push(options.body.get("purchase[item_name]"))
      postedPrices.push(options.body.get("purchase[price]"))
      if (failSecond && postedNames.length === 2) return { type: "basic", status: 422, ok: false, url: "/purchases" }
      return { type: "basic", status: 200, ok: true, url: "/dashboard" }
    }
    globalThis.document = { querySelector: () => ({ content: "token" }) }
    globalThis.window = { location: { assign: url => { assignedUrl = url } } }

    const guard = { submitting: false, starts: 0, marks: 0, start() { this.starts += 1; this.submitting = true }, markClean() { this.marks += 1; this.submitting = false } }
    const submitter = { tagName: "INPUT", value: "Add Purchase", disabled: false }
    const form = {
      action: "/purchases",
      querySelector: selector => {
        if (selector === '[name="purchase_id"]') return null
        if (selector === '[name="purchase[store_policy_id]"]') return { value: "111" }
        if (selector === '[name="purchase[item_name]"]') return { value: "First; Second; Third" }
        if (selector === '[name="purchase[price]"]') return { value: "6.00" }
        if (selector.startsWith("input[type=")) return submitter
        return null
      }
    }
    const controller = new EmailImport()
    controller.form = form
    controller.application = { getControllerForElementAndIdentifier: () => guard }
    controller.element = { ownerDocument: {} }
    controller.hasStatusTarget = true
    controller.statusTarget = { textContent: "" }
    controller.parsed = { items: [ { name: "First", price: 1 }, { name: "Second", price: 2 }, { name: "Third", price: 3 } ] }
    controller.selectedItemIndices = [ 0, 1, 2 ]

    const firstEvent = { target: form, defaultPrevented: false, preventDefault() { this.defaultPrevented = true } }
    controller.handleFormSubmit(firstEvent)
    await new Promise(resolve => setTimeout(resolve, 0))
    await new Promise(resolve => setTimeout(resolve, 0))

    assert.equal(firstEvent.defaultPrevented, true)
    assert.deepEqual(postedNames, [ "First", "Second" ])
    assert.equal(submitter.disabled, false)
    assert.equal(submitter.value, "Add Purchase")
    assert.equal(guard.submitting, false)
    assert.equal(assignedUrl, "")
    assert.match(controller.statusTarget.textContent, /Saved 1 of 3 cards\. Not saved: Second; Third\. Please retry\./)
    assert.equal(controller.multiSavedItemIndices.has(0), true)

    failSecond = false
    postedNames.length = 0
    postedPrices.length = 0
    const retryEvent = { target: form, defaultPrevented: false, preventDefault() { this.defaultPrevented = true } }
    controller.handleFormSubmit(retryEvent)
    await new Promise(resolve => setTimeout(resolve, 0))
    await new Promise(resolve => setTimeout(resolve, 0))

    assert.deepEqual(postedNames, [ "Second", "Third" ])
    assert.deepEqual(postedPrices, [ "2.00", "3.00" ])
    assert.equal(assignedUrl, "/dashboard")
    assert.equal(guard.marks > 0, true)
    assert.equal(guard.submitting, true)
  } finally {
    globalThis.FormData = previousFormData
    globalThis.fetch = previousFetch
    globalThis.document = previousDocument
    globalThis.window = previousWindow
  }
})

test("multi-card save uses only selected items and applies manual edits to combined name and total price", async () => {
  const previousFormData = globalThis.FormData
  const previousFetch = globalThis.fetch
  const previousDocument = globalThis.document
  const previousWindow = globalThis.window
  const postedNames = []
  const postedPrices = []
  let assignedUrl = ""
  try {
    globalThis.FormData = class FakeFormData {
      constructor() { this.values = new Map([ [ "authenticity_token", "token" ] ]) }
      set(key, value) { this.values.set(key, value) }
      entries() { return this.values.entries() }
    }
    globalThis.fetch = async (url, options) => {
      postedNames.push(options.body.get("purchase[item_name]"))
      postedPrices.push(options.body.get("purchase[price]"))
      return { type: "basic", status: 200, ok: true, url: "/dashboard" }
    }
    globalThis.document = { querySelector: () => ({ content: "token" }) }
    globalThis.window = { location: { assign: url => { assignedUrl = url } } }

    const guard = { submitting: false, start() { this.submitting = true }, markClean() { this.submitting = false } }
    const submitter = { tagName: "INPUT", value: "Add Purchase", disabled: false }
    const fields = {
      'purchase[item_name]': { value: "Renamed First; Renamed Third" },
      'purchase[price]': { value: "60.00" },
      'purchase[store_policy_id]': { value: "111" }
    }
    const form = {
      action: "/purchases",
      querySelector: selector => {
        if (selector === '[name="purchase_id"]') return null
        if (selector.startsWith("input[type=")) return submitter
        const match = /\[name="([^"]+)"\]/.exec(selector)
        return match ? fields[match[1]] || null : null
      }
    }
    const controller = new EmailImport()
    controller.form = form
    controller.application = { getControllerForElementAndIdentifier: () => guard }
    controller.element = { ownerDocument: {} }
    controller.hasStatusTarget = true
    controller.statusTarget = { textContent: "" }
    controller.parsed = {
      items: [
        { name: "First", price: 10 },
        { name: "Second", price: 20 },
        { name: "Third", price: 30 }
      ]
    }
    controller.selectedItemIndices = [ 0, 2 ]

    const event = { target: form, defaultPrevented: false, preventDefault() { this.defaultPrevented = true } }
    controller.handleFormSubmit(event)
    await new Promise(resolve => setTimeout(resolve, 0))
    await new Promise(resolve => setTimeout(resolve, 0))

    assert.equal(event.defaultPrevented, true)
    assert.deepEqual(postedNames, [ "Renamed First", "Renamed Third" ])
    assert.deepEqual(postedPrices, [ "15.00", "45.00" ])
    assert.equal(assignedUrl, "/dashboard")
  } finally {
    globalThis.FormData = previousFormData
    globalThis.fetch = previousFetch
    globalThis.document = previousDocument
    globalThis.window = previousWindow
  }
})

test("multi-selected items intercept form submission and compute the post-save destination", async () => {
  function fakeMultiForm({ status = "active", date = "2026-12-16", days = 30 } = {}) {
    const fields = {
      'purchase[store_policy_id]': { value: "111" },
      'purchase[status]': { value: status },
      'purchase[purchase_date]': { value: date }
    }
    return {
      querySelector: selector => {
        if (selector === '[name="purchase_id"]') return null
        const match = /\[name="([^"]+)"\]/.exec(selector)
        const field = match ? fields[match[1]] || null : null
        if (field && match[1] === "purchase[store_policy_id]") {
          field.selectedOptions = [ { dataset: { windowDays: String(days) } } ]
        }
        return field
      }
    }
  }

  const controller = new EmailImport()
  controller.parsed = { items: [ { name: "First", price: 1 }, { name: "Second", price: 2 } ] }
  controller.selectedItemIndices = [ 0, 1 ]
  controller.form = fakeMultiForm()
  let submitted = null
  controller.submitSelectedItems = async (form, entries) => { submitted = { form, entries } }
  const event = { target: controller.form, defaultPrevented: false, preventDefault() { this.defaultPrevented = true } }
  controller.handleFormSubmit(event)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(event.defaultPrevented, true)
  assert.deepEqual(submitted.entries.map(entry => entry.item.name), [ "First", "Second" ])
  assert.deepEqual(submitted.entries.map(entry => entry.index), [ 0, 1 ])
  controller.multiSaving = false

  const singleEvent = { target: controller.form, defaultPrevented: false, preventDefault() { this.defaultPrevented = true } }
  controller.selectedItemIndices = [ 0 ]
  controller.handleFormSubmit(singleEvent)
  assert.equal(singleEvent.defaultPrevented, false)

  const templateForm = fakeMultiForm()
  templateForm.querySelector = selector => {
    if (selector === '[name="purchase_id"]') return null
    if (selector === '[name="purchase[store_policy_id]"]') return { value: "template:amazon-standard" }
    return null
  }
  const templateEvent = { target: templateForm, defaultPrevented: false, preventDefault() { this.defaultPrevented = true } }
  controller.selectedItemIndices = [ 0, 1 ]
  controller.form = templateForm
  controller.handleFormSubmit(templateEvent)
  assert.equal(templateEvent.defaultPrevented, false)

  assert.equal(controller.multiSaveDestination(fakeMultiForm({ status: "active", date: "2026-12-16", days: 30 })), "/dashboard")
  assert.equal(controller.multiSaveDestination(fakeMultiForm({ status: "keeping", date: "2026-12-16", days: 30 })), "/history")
  assert.equal(controller.multiSaveDestination(fakeMultiForm({ status: "active", date: "2020-01-01", days: 30 })), "/history")
})

test("collapsible purchase sections collapse after extraction and reopen for a missing field", () => {
  const controller = new EmailImport()
  const sections = [ { open: true }, { open: true }, { open: true } ]
  controller.form = {
    querySelectorAll: selector => selector === "details.rc-purchase-section" ? sections : []
  }
  controller.setFormSectionsOpen(false)
  assert.deepEqual(sections.map(section => section.open), [ false, false, false ])
  controller.setFormSectionsOpen(true)
  assert.deepEqual(sections.map(section => section.open), [ true, true, true ])

  const section = { open: false }
  let focused = 0
  let scrolled = 0
  const field = {
    closest: selector => selector === "details.rc-purchase-section" ? section : null,
    focus: () => { focused += 1 },
    scrollIntoView: () => { scrolled += 1 },
    classList: fakeClassList(),
    offsetWidth: 0
  }
  controller.revealField(field)
  assert.equal(section.open, true)
  assert.equal(focused > 0, true)
  assert.equal(scrolled > 0, true)
  controller.disconnect()
})

test("what will be saved highlight stays for five seconds while field highlights stay shorter", () => {
  const delays = []
  const previousSetTimeout = globalThis.setTimeout
  const previousClearTimeout = globalThis.clearTimeout
  globalThis.setTimeout = (callback, delay) => { delays.push(delay); return delays.length }
  globalThis.clearTimeout = () => {}
  try {
    const controller = new EmailImport()
    const summary = fakeSaveSummary()
    controller.highlightElement(summary, { summary: true })
    assert.equal(summary.classList.contains("rc-email-import-highlight"), true)
    assert.equal(summary.classList.contains("rc-email-import-highlight-summary"), true)
    assert.deepEqual(delays, [ 5000 ])

    delays.length = 0
    const field = fakeField("purchase[item_name]")
    controller.highlightElement(field)
    assert.equal(field.classList.contains("rc-email-import-highlight"), true)
    assert.equal(field.classList.contains("rc-email-import-highlight-summary"), false)
    assert.deepEqual(delays, [ 1600 ])
  } finally {
    globalThis.setTimeout = previousSetTimeout
    globalThis.clearTimeout = previousClearTimeout
  }
})

test("notify renders a temporary toast and disconnect removes it", () => {
  const controller = new EmailImport()
  const appended = []
  const toast = {
    className: "",
    textContent: "",
    attrs: {},
    classList: fakeClassList(),
    removed: false,
    setAttribute(name, value) { this.attrs[name] = value },
    remove() { this.removed = true }
  }
  const doc = {
    body: { appendChild(element) { appended.push(element) } },
    createElement: () => toast
  }
  controller.element = { ownerDocument: doc }

  controller.notify("Please complete: item name")

  assert.equal(appended[0], toast)
  assert.equal(toast.className, "rc-email-import-toast")
  assert.equal(toast.textContent, "Please complete: item name")
  assert.equal(toast.attrs.role, "status")
  controller.disconnect()
  assert.equal(toast.removed, true)
})

test("email import view no longer contains the Apply and save step or sample email button", async () => {
  const view = await readFile(new URL("../../app/views/purchases/_email_import.html.erb", import.meta.url), "utf8")
  assert.doesNotMatch(view, /Apply and save/)
  assert.doesNotMatch(view, /rc-email-import#apply/)
  assert.doesNotMatch(view, /Try sample email/)
  assert.doesNotMatch(view, /rc-email-import#loadSample/)
})

test("GLiNER fallback only runs when a core parsed field is missing", () => {
  const complete = parseOrderEmail(SAMPLE_EMAILS[0])
  assert.equal(needsGlinerFallback(complete), false)
  assert.equal(needsGlinerFallback({ ...complete, store: "" }), true)
  assert.equal(needsGlinerFallback({ ...complete, purchaseDate: "" }), true)
  assert.equal(needsGlinerFallback({ ...complete, items: [] }), true)
  assert.equal(needsGlinerFallback({ ...complete, orderTotal: null }), true)
  assert.equal(GLINER_FALLBACK_THRESHOLD > 0 && GLINER_FALLBACK_THRESHOLD < 1, true)
  assert.equal(GLINER_FALLBACK_LABELS.includes("store"), true)
  assert.equal(GLINER_FALLBACK_LABELS.includes("product"), true)
})

test("GLiNER fallback fills only missing fields from source-locatable spans and rejects fabricated offsets", () => {
  const source = normalizeEmailText([
    "Barnes & Noble",
    "Order date: December 14, 2026",
    "The Let Them Theory Hardcover — $17.99",
    "You paid $17.99 today."
  ].join("\n"))
  const parsed = parseOrderEmail(source, { policies: [] })
  assert.equal(parsed.store, "")
  assert.equal(parsed.purchaseDate, "2026-12-14")
  assert.equal(parsed.orderTotal, null)
  assert.equal(needsGlinerFallback(parsed), true)

  const storeStart = source.indexOf("Barnes & Noble")
  const paidPriceStart = source.lastIndexOf("$17.99")
  const spans = [
    { label: "store", text: "Barnes & Noble", start: storeStart, end: storeStart + "Barnes & Noble".length, score: 0.78 },
    { label: "retailer", text: "Barnes & Noble", start: storeStart, end: storeStart + "Barnes & Noble".length, score: 0.7 },
    { label: "date", text: "December 14, 2026", start: source.indexOf("December 14, 2026"), end: source.indexOf("December 14, 2026") + "December 14, 2026".length, score: 0.99 },
    { label: "order total", text: "$99.99", start: 999, end: 1005, score: 0.99 },
    { label: "order total", text: "December 14, 2026", start: source.indexOf("December 14, 2026"), end: source.indexOf("December 14, 2026") + "December 14, 2026".length, score: 0.9 },
    { label: "price", text: "$17.99", start: paidPriceStart, end: paidPriceStart + "$17.99".length, score: 0.64 }
  ]
  const result = applyGlinerFallback(parsed, spans, source)
  assert.deepEqual(result.filledFields, [ "store", "order total" ])
  assert.equal(result.parsed.store, "Barnes & Noble")
  assert.equal(result.parsed.purchaseDate, "2026-12-14")
  assert.equal(result.parsed.orderTotal, 17.99)
  assert.equal(result.parsed.warnings.some(warning => /could not identify the store/i.test(warning)), false)
  assert.deepEqual(result.parsed.warnings, [])

  // Existing values are never overwritten by model spans.
  const complete = parseOrderEmail(SAMPLE_EMAILS[0])
  const untouched = applyGlinerFallback(complete, [
    { label: "store", text: "Wrong Store", start: 0, end: 11, score: 0.99 }
  ], "Wrong Store order")
  assert.deepEqual(untouched.filledFields, [])
  assert.equal(untouched.parsed.store, "Amazon")
})

test("GLiNER fallback refuses delivery/return dates, product-line store guesses, and untrusted prices", () => {
  const source = normalizeEmailText([
    "Estimated delivery: December 20, 2026",
    "Return by: January 10, 2027",
    "Order date: December 14, 2026",
    "Our Specialty Treat Shop Cheesecake Parfait · $2.99",
    "Seasonal savings and store news"
  ].join("\n"))
  const deliveryStart = source.indexOf("December 20, 2026")
  const returnStart = source.indexOf("January 10, 2027")
  const orderStart = source.indexOf("December 14, 2026")
  const shopStart = source.indexOf("Our Specialty Treat Shop")
  const newsStart = source.indexOf("Seasonal savings and store news")
  const parsed = parseOrderEmail("Hello", { policies: [] })
  parsed.store = ""
  parsed.purchaseDate = ""
  parsed.orderTotal = null
  parsed.items = []
  const spans = [
    { label: "date", text: "December 20, 2026", start: deliveryStart, end: deliveryStart + "December 20, 2026".length, score: 0.9 },
    { label: "order date", text: "January 10, 2027", start: returnStart, end: returnStart + "January 10, 2027".length, score: 0.9 },
    { label: "date", text: "December 14, 2026", start: orderStart, end: orderStart + "December 14, 2026".length, score: 0.6 },
    { label: "price", text: "$2.99", start: source.indexOf("$2.99"), end: source.indexOf("$2.99") + "$2.99".length, score: 0.9 },
    { label: "store", text: "Our Specialty Treat Shop", start: shopStart, end: shopStart + "Our Specialty Treat Shop".length, score: 0.8 },
    { label: "store", text: "Seasonal savings and store news", start: newsStart, end: newsStart + "Seasonal savings and store news".length, score: 0.41 }
  ]
  const result = applyGlinerFallback(parsed, spans, source)
  assert.equal(result.parsed.store, "")
  assert.equal(result.parsed.purchaseDate, "2026-12-14")
  assert.equal(result.parsed.orderTotal, null)
  assert.deepEqual(result.filledFields, [ "purchase date" ])
  assert.equal(result.parsed.warnings.some(warning => /could not identify the store/i.test(warning)), true)
  assert.equal(result.parsed.warnings.some(warning => /date was found/i.test(warning)), false)
})

test("GLiNER fallback fills missing items with paired item prices and prefers the widest product span", () => {
  const source = normalizeEmailText([
    "From: Target <orders@target.com>",
    "Order date: December 1, 2026",
    "Blue Mug $12.00",
    "Order total: $12.00"
  ].join("\n"))
  const parsed = parseOrderEmail("No recognizable order fields here.", { policies: [] })
  parsed.store = ""
  parsed.purchaseDate = ""
  parsed.orderTotal = null
  parsed.items = []
  const productStart = source.indexOf("Blue Mug")
  const nestedStart = source.indexOf("Mug")
  const priceStart = source.indexOf("$12.00")
  const totalStart = source.lastIndexOf("$12.00")
  const spans = [
    { label: "store", text: "Target", start: source.indexOf("Target"), end: source.indexOf("Target") + 6, score: 0.9 },
    { label: "order date", text: "December 1, 2026", start: source.indexOf("December 1, 2026"), end: source.indexOf("December 1, 2026") + "December 1, 2026".length, score: 0.8 },
    { label: "product", text: "Blue Mug", start: productStart, end: productStart + 8, score: 0.6 },
    { label: "item", text: "Mug", start: nestedStart, end: nestedStart + 3, score: 0.58 },
    { label: "price", text: "$12.00", start: priceStart, end: priceStart + 6, score: 0.7 },
    { label: "order total", text: "$12.00", start: totalStart, end: totalStart + 6, score: 0.65 }
  ]
  const result = applyGlinerFallback(parsed, spans, source)
  assert.equal(result.parsed.store, "Target")
  assert.equal(result.parsed.purchaseDate, "2026-12-01")
  assert.equal(result.parsed.orderTotal, 12)
  assert.deepEqual(result.parsed.items.map(item => [ item.name, item.price, item.priceSource ]), [
    [ "Blue Mug", 12, "line" ]
  ])
  assert.deepEqual(result.filledFields, [ "store", "purchase date", "order total", "item", "item price" ])
})

test("GLiNER-first uses a complete model result, enriches matching item names from rules, and falls back to rules when incomplete", () => {
  function spanIn(source, label, text, score = 0.8, last = false) {
    const start = last ? source.lastIndexOf(text) : source.indexOf(text)
    assert.equal(start >= 0 && source.slice(start, start + text.length) === text, true)
    return { label, text, start, end: start + text.length, score }
  }

  // Model is complete for Barnes & Noble and wins; the richer rule item name is retained.
  const barnesSource = normalizeEmailText([
    "Barnes & Noble",
    "Order date: December 14, 2026",
    "The Let Them Theory Hardcover — $17.99",
    "You paid $17.99 today."
  ].join("\n"))
  const barnesRule = parseOrderEmail(barnesSource, { policies: [] })
  const barnesSpans = [
    spanIn(barnesSource, "retailer", "Barnes & Noble", 0.78),
    spanIn(barnesSource, "order date", "December 14, 2026", 0.7),
    spanIn(barnesSource, "product", "Hardcover", 0.45),
    spanIn(barnesSource, "item price", "$17.99", 0.72),
    spanIn(barnesSource, "price", "$17.99", 0.64, true)
  ]
  const barnesFirst = applyGlinerFirst(barnesRule, barnesSpans, barnesSource)
  assert.equal(barnesFirst.usedModel, true)
  assert.equal(barnesFirst.parsed.store, "Barnes & Noble")
  assert.equal(barnesFirst.parsed.purchaseDate, "2026-12-14")
  assert.equal(barnesFirst.parsed.orderTotal, 17.99)
  assert.deepEqual(barnesFirst.parsed.items.map(item => [ item.name, item.price ]), [
    [ "The Let Them Theory Hardcover", 17.99 ]
  ])
  assert.deepEqual(barnesFirst.parsed.warnings, [])

  // Empty/failed model result leaves the rules result untouched.
  const amazonRule = parseOrderEmail(SAMPLE_EMAILS[0], { policies: [] })
  const failed = applyGlinerFirst(amazonRule, [], normalizeEmailText(SAMPLE_EMAILS[0]))
  assert.equal(failed.usedModel, false)
  assert.equal(failed.parsed, amazonRule)
  assert.equal(failed.parsed.items.length, 2)

  // A partial model result (missing total) falls back to rules.
  const partial = applyGlinerFirst(amazonRule, [
    { label: "store", text: "Amazon.com", start: 6, end: 16, score: 0.8 },
    { label: "order date", text: "December 14, 2026", start: 128, end: 145, score: 0.8 }
  ], normalizeEmailText(SAMPLE_EMAILS[0]))
  assert.equal(partial.usedModel, false)
  assert.equal(partial.parsed, amazonRule)

  // If rules found more items than the model, treat the model as incomplete.
  const twoItemSource = normalizeEmailText([
    "From: Amazon.com <auto-confirm@amazon.com>",
    "Order date: December 14, 2026",
    "Order #12345",
    "Widget $5.00",
    "Gadget $7.00",
    "Order total: $12.00"
  ].join("\n"))
  const twoItemRule = parseOrderEmail(twoItemSource, { policies: [] })
  assert.equal(twoItemRule.items.length, 2)
  const oneItemSpans = [
    spanIn(twoItemSource, "store", "Amazon.com", 0.8),
    spanIn(twoItemSource, "order date", "December 14, 2026", 0.8),
    spanIn(twoItemSource, "product", "Widget", 0.6),
    spanIn(twoItemSource, "price", "$5.00", 0.7),
    spanIn(twoItemSource, "order total", "$12.00", 0.7)
  ]
  const fewerItems = applyGlinerFirst(twoItemRule, oneItemSpans, twoItemSource)
  assert.equal(fewerItems.usedModel, false)
  assert.equal(fewerItems.parsed, twoItemRule)
  assert.deepEqual(fewerItems.parsed.items.map(item => item.name), [ "Widget", "Gadget" ])
})

test("GLiNER fallback respects skip flags when the user already typed into a field", () => {
  const source = "Barnes & Noble\nOrder date: December 14, 2026\nBook $17.99"
  const parsed = parseOrderEmail("No recognizable order fields here.", { policies: [] })
  const spans = [
    { label: "store", text: "Barnes & Noble", start: 0, end: 14, score: 0.8 },
    { label: "order date", text: "December 14, 2026", start: 15, end: 33, score: 0.9 }
  ]
  const result = applyGlinerFallback(parsed, spans, source, { skipStore: true, skipDate: true, skipItems: true })
  assert.deepEqual(result.filledFields, [])
  assert.equal(result.parsed.store, "")
  assert.equal(result.parsed.purchaseDate, "")
})

test("createFromTemplate stores prefill once and clicks the existing policy handoff button", () => {
  const saved = new Map()
  globalThis.sessionStorage = {
    getItem: key => saved.has(key) ? saved.get(key) : null,
    setItem: (key, value) => saved.set(key, String(value)),
    removeItem: key => saved.delete(key)
  }
  try {
    const controller = new EmailImport()
    let clicks = 0
    controller.element = {
      closest: () => ({ querySelector: () => ({ click: () => { clicks += 1 } }) })
    }
    controller.userValue = "7"
    controller.match = {
      suggestedTemplate: { id: "amazon-mattress", store_name: "Amazon — Mattress", window_days: 90 }
    }
    controller.createFromTemplate()

    assert.equal(clicks, 1)
    assert.deepEqual(JSON.parse(saved.get("rcPolicyTemplatePrefill")), {
      user_id: "7", store_name: "Amazon — Mattress", window_days: 90, template_id: "amazon-mattress"
    })
  } finally {
    delete globalThis.sessionStorage
  }
})

test("parses a pasted Amazon order details page while ignoring navigation, cart, totals labels, and ads", () => {
  const page = [
    "Skip to Main content", "Cart", "All Departments", "Search Amazon", "Hello, Echo", "Returns & Orders",
    "1 item", "$5.32", "2 items are out of stock.", "Go to Cart",
    "fairlife Chocolate, 2% reduced fat milk, 52 fl oz", "$5.32", "1", "Delete",
    "Out of stock", "$2.99", "Qty: 1", "Delete",
    "Your Account›Your Orders›Order Details", "Order Details",
    "Order placed October 30, 2026  Order # 114-2037268-1033861", "View invoice",
    "Ship to", "Jordan Wu", "517 W 121ST ST 405N", "NEW YORK, NY 10027-5901", "United States",
    "Payment method", "China UnionPay •••• 4753",
    "Order Summary", "Item(s) Subtotal:", "$9.95", "Shipping & Handling:", "$0.00",
    "Subscribe & Save:", "-$0.50", "Total before tax:", "$9.45",
    "Estimated tax to be collected:", "$0.00", "Grand Total:", "$9.45",
    "Delivered November 6",
    "Horizon Organic Shelf Stable 1% Lowfat Vanilla Milk Boxes, Pack of 6-8g Protein per Serving",
    "Horizon Organic Shelf Stable 1% Lowfat Vanilla Milk Boxes, Pack of 6-8g Protein per Serving",
    "Sold by: Amazon.com", "Return window closed on December 6, 2026", "$9.95",
    "Auto-delivered: Every 1 month", "Buy it again", "Track package", "View your Subscribe & Save",
    "Pick up where you left offSee morePage 1 of 13",
    "Tupuniu AI Voice Recorder Note Taker", "4.0 out of 5 stars 25", "-55%$49.99", "Typical: $109.99",
    "Sponsored", "Plaud Note Pro AI Voice Recorder", "-14%$161.99", "Back to top",
    "Customer Service", "© 1996-2026, Amazon.com, Inc. or its affiliates"
  ].join("\n")

  const parsed = parseOrderEmail(page)
  assert.equal(parsed.store, "Amazon")
  assert.equal(parsed.purchaseDate, "2026-10-30")
  assert.equal(parsed.orderNumber, "114-2037268-1033861")
  assert.equal(parsed.orderTotal, 9.45)
  assert.deepEqual(parsed.items.map(item => [ item.name, item.price ]), [
    [ "Horizon Organic Shelf Stable 1% Lowfat Vanilla Milk Boxes, Pack of 6-8g Protein per Serving", 9.95 ]
  ])
  assert.deepEqual(parsed.warnings, [])
})

test("parses marketplace product lines with a middle-dot price separator and glued quantity badges", () => {
  const text = [
    "Be sure to chill any perishables. Just Bare® Chicken Lightly Breaded Spicy Breast Bites | Fully Cooked |16 G Protein | Frozen | 1.50 LB · $10.56",
    "Our Specialty Treat Shop Cheesecake Parfait Dessert Cup, Single-Serve 4.5oz | French Style bakery desserts meet sweet snacks in a frozen individual portion for enjoyment at home or during work breaks2 · $2.99",
    "fairlife Chocolate, 2% reduced fat milk, 52 fl oz9 · $5.32"
  ].join("\n")
  const parsed = parseOrderEmail(text)
  assert.deepEqual(parsed.items.map(item => [ item.name, item.price, item.quantity ]), [
    [ "Just Bare® Chicken Lightly Breaded Spicy Breast Bites | Fully Cooked |16 G Protein | Frozen | 1.50 LB", 10.56, null ],
    [ "Our Specialty Treat Shop Cheesecake Parfait Dessert Cup, Single-Serve 4.5oz | French Style bakery desserts meet sweet snacks in a frozen individual portion for enjoyment at home or during work breaks", 2.99, 2 ],
    [ "fairlife Chocolate, 2% reduced fat milk, 52 fl oz", 5.32, 9 ]
  ])
  assert.equal(parsed.items.every(item => !item.name.endsWith("·")), true)
})

test("ignores tips, delivery fees, taxes, and edit controls instead of treating them as items", () => {
  const parsed = parseOrderEmail([
    "From: DoorDash <no-reply@doordash.com>",
    "Order date: December 14, 2026",
    "Order #12345",
    "Items found",
    "Driver tip: Edit · $0.00",
    "Delivery fee: $1.99",
    "Service fee: $2.49",
    "Sales tax: $0.80",
    "Order total: $18.00"
  ].join("\n"), { policies: [] })
  assert.deepEqual(parsed.items, [])
  assert.equal(parsed.orderTotal, 18)
  assert.equal(parsed.warnings.some(warning => /No items were found/i.test(warning)), true)

  const food = parseOrderEmail([
    "From: DoorDash <no-reply@doordash.com>",
    "Order date: December 14, 2026",
    "Chicken Burrito · $11.50",
    "Driver tip: Edit · $0.00",
    "Order total: $11.50"
  ].join("\n"), { policies: [] })
  assert.deepEqual(food.items.map(item => [ item.name, item.price ]), [ [ "Chicken Burrito", 11.5 ] ])
})

test("normalizeEmailText strips invisible bidi and control characters from untrusted input", () => {
  const raw = "Store\u200bName\u202e evil\u0007\nOrder\u2066 date: December 14, 2026"
  assert.equal(normalizeEmailText(raw), "StoreName evil\nOrder date: December 14, 2026")
  const parsed = parseOrderEmail("From: Amazon.com <auto-confirm@amazon.com>\nOrder\u200b date: December 14, 2026\nWidget\u202e $9.99\nOrder total: $9.99")
  assert.equal(parsed.store, "Amazon")
  assert.equal(parsed.purchaseDate, "2026-12-14")
  assert.equal(parsed.items[0].name, "Widget")
})

test("uses saved store policy keywords when headers and seller labels are absent", () => {
  const text = "Order date: December 5, 2026\nOrder # 12345\nCampus Store\nWireless Mouse $25.00\nOrder total: $25.00"
  const policies = [ { id: 1, store_name: "Campus Store", window_days: 30 } ]
  const parsed = parseOrderEmail(text, { policies })
  assert.equal(parsed.store, "Campus Store")
  assert.equal(parsed.storeSource, "policy keyword")
  assert.equal(parsed.purchaseDate, "2026-12-05")
  assert.equal(parsed.items[0].name, "Wireless Mouse")
  assert.equal(parsed.items[0].price, 25)

  const unknown = parseOrderEmail(text, { policies: [] })
  assert.equal(unknown.store, "")

  const variantPolicy = parseOrderEmail("Order date: December 5, 2026\nOrder # A123\nAmazon.com order\nUSB Cable $9.99\n", {
    policies: [ { id: 2, store_name: "Amazon — Apple", window_days: 15 } ]
  })
  assert.equal(variantPolicy.store, "Amazon")
})

test("Create Store Policy handoff during a multi-item import keeps selections instead of saving purchases", () => {
  const previousSessionStorage = globalThis.sessionStorage
  const saved = new Map()
  globalThis.sessionStorage = {
    getItem: key => saved.has(key) ? saved.get(key) : null,
    setItem: (key, value) => saved.set(key, String(value)),
    removeItem: key => saved.delete(key)
  }
  try {
    const controller = new EmailImport()
    controller.userValue = "7"
    const itemField = { value: "First; Second" }
    const policyField = { value: "111" }
    const form = {
      action: "/purchases",
      querySelector: selector => {
        if (selector === '[name="purchase[item_name]"]') return itemField
        if (selector === '[name="purchase[store_policy_id]"]') return policyField
        return null
      }
    }
    controller.form = form
    controller.parsed = { items: [ { name: "First", price: 1 }, { name: "Second", price: 2 } ] }
    controller.selectedItemIndices = [ 0, 1 ]
    controller.selectedPolicyId = "111"
    controller.multiSavedItemIndices = new Set()
    controller.savedItemKeys = new Set()
    let prevented = 0
    const event = {
      target: form,
      defaultPrevented: false,
      submitter: { getAttribute: name => name === "formaction" ? "/store_policies/from_purchase" : null },
      preventDefault() { prevented += 1 }
    }

    controller.handleFormSubmit(event)

    assert.equal(prevented, 0)
    assert.equal(event.defaultPrevented, false)
    const state = JSON.parse(saved.get("rcEmailImportState:7"))
    assert.equal(state.handoff.parsed.items.length, 2)
    assert.deepEqual(state.handoff.selectedItemIndices, [ 0, 1 ])
    assert.equal(state.handoff.expectedItemName, "First; Second")
  } finally {
    if (previousSessionStorage === undefined) delete globalThis.sessionStorage
    else globalThis.sessionStorage = previousSessionStorage
  }
})

test("restoring a handoff snapshot keeps the selected items without overwriting restored draft fields", () => {
  const previousSessionStorage = globalThis.sessionStorage
  const saved = new Map()
  globalThis.sessionStorage = {
    getItem: key => saved.has(key) ? saved.get(key) : null,
    setItem: (key, value) => saved.set(key, String(value)),
    removeItem: key => saved.delete(key)
  }
  try {
    saved.set("rcEmailImportState:7", JSON.stringify({
      savedAt: Date.now(),
      savedItemKeys: [],
      handoff: {
        parsed: { items: [ { name: "First", price: 1 }, { name: "Second", price: 2 } ] },
        selectedItemIndices: [ 0, 1 ],
        selectedPolicyId: "111",
        expectedItemName: "First; Second"
      }
    }))
    const itemField = { value: "First; Second" }
    const policyField = { value: "42" }
    const formEvents = []
    const form = {
      dataset: {},
      action: "/purchases",
      dispatchEvent(event) { formEvents.push(event.type); return true },
      querySelector: selector => {
        if (selector === '[name="purchase[item_name]"]') return itemField
        if (selector === '[name="purchase[store_policy_id]"]') return policyField
        return null
      }
    }
    const controller = new EmailImport()
    controller.userValue = "7"
    controller.form = form
    controller.element = { ownerDocument: { defaultView: { Event: class FakeEvent { constructor(type) { this.type = type } } } } }
    controller.savedItemKeys = new Set()
    controller.multiSavedItemIndices = new Set()

    controller.restoreHandoffSnapshot()

    assert.equal(controller.parsed.items.length, 2)
    assert.deepEqual(controller.selectedItemIndices, [ 0, 1 ])
    assert.equal(controller.selectedPolicyId, "42")
    assert.equal(itemField.value, "First; Second")
    assert.deepEqual(JSON.parse(form.dataset.rcSelectedItems), [ "First", "Second" ])
    assert.deepEqual(formEvents, [ "change" ])
    assert.equal(saved.has("rcEmailImportState:7"), false)
  } finally {
    if (previousSessionStorage === undefined) delete globalThis.sessionStorage
    else globalThis.sessionStorage = previousSessionStorage
  }
})

test("multi-card save treats a login redirect as failure instead of reporting success", async () => {
  const previousFormData = globalThis.FormData
  const previousFetch = globalThis.fetch
  const previousDocument = globalThis.document
  const previousWindow = globalThis.window
  const postedNames = []
  let assignedUrl = ""
  try {
    globalThis.FormData = class FakeFormData {
      constructor() {
        this.values = new Map([ [ "authenticity_token", "token" ] ])
      }
      set(key, value) { this.values.set(key, value) }
      entries() { return this.values.entries() }
    }
    globalThis.fetch = async (url, options) => {
      postedNames.push(options.body.get("purchase[item_name]"))
      return { type: "basic", status: 200, ok: true, url: "http://localhost/session/new" }
    }
    globalThis.document = { querySelector: () => ({ content: "token" }) }
    globalThis.window = {
      location: {
        href: "http://localhost/purchases/new",
        origin: "http://localhost",
        assign: url => { assignedUrl = url }
      }
    }
    const guard = { submitting: false, start() { this.submitting = true }, markClean() { this.submitting = false } }
    const submitter = { tagName: "INPUT", value: "Add Purchase", disabled: false }
    const fields = {
      'purchase[item_name]': { value: "First; Second" },
      'purchase[price]': { value: "3.00" },
      'purchase[store_policy_id]': { value: "111" }
    }
    const form = {
      action: "/purchases",
      querySelector: selector => {
        if (selector === '[name="purchase_id"]') return null
        if (selector.startsWith("input[type=")) return submitter
        const match = /\[name="([^"]+)"\]/.exec(selector)
        return match ? fields[match[1]] || null : null
      }
    }
    const controller = new EmailImport()
    controller.form = form
    controller.userValue = "7"
    controller.application = { getControllerForElementAndIdentifier: () => guard }
    controller.element = { ownerDocument: {} }
    controller.hasStatusTarget = true
    controller.statusTarget = { textContent: "" }
    controller.parsed = { items: [ { name: "First", price: 1 }, { name: "Second", price: 2 } ] }
    controller.selectedItemIndices = [ 0, 1 ]
    controller.multiSavedItemIndices = new Set()
    controller.savedItemKeys = new Set()

    const event = { target: form, defaultPrevented: false, preventDefault() { this.defaultPrevented = true } }
    controller.handleFormSubmit(event)
    await new Promise(resolve => setTimeout(resolve, 0))
    await new Promise(resolve => setTimeout(resolve, 0))

    assert.equal(event.defaultPrevented, true)
    assert.deepEqual(postedNames, [ "First" ])
    assert.equal(assignedUrl, "")
    assert.equal(submitter.disabled, false)
    assert.equal(guard.submitting, false)
    assert.equal(controller.multiSavedItemIndices.size, 0)
    assert.match(controller.statusTarget.textContent, /session expired/i)
    assert.match(controller.statusTarget.textContent, /Not saved: First; Second/)
  } finally {
    globalThis.FormData = previousFormData
    globalThis.fetch = previousFetch
    globalThis.document = previousDocument
    globalThis.window = previousWindow
  }
})

test("saved item identities persist across re-extraction and reload so retries skip saved cards", async () => {
  const previousSessionStorage = globalThis.sessionStorage
  const saved = new Map()
  globalThis.sessionStorage = {
    getItem: key => saved.has(key) ? saved.get(key) : null,
    setItem: (key, value) => saved.set(key, String(value)),
    removeItem: key => saved.delete(key)
  }
  try {
    const first = new EmailImport()
    first.userValue = "7"
    first.parsed = { items: [ { name: "First", price: 1 }, { name: "Second", price: 2 } ] }
    first.selectedItemIndices = [ 0, 1 ]
    first.ensureSavedItemState()
    first.markEntrySaved({ index: 0, item: first.parsed.items[0] })
    assert.deepEqual(JSON.parse(saved.get("rcEmailImportState:7")).savedItemKeys, [ "0|first" ])

    const second = new EmailImport()
    second.userValue = "7"
    second.savedItemKeys = new Set()
    second.multiSavedItemIndices = new Set()
    second.restoreSavedItemKeys()
    second.parsed = { items: [ { name: "First", price: 1 }, { name: "Second", price: 2 } ] }
    second.selectedItemIndices = [ 0, 1 ]
    second.applySavedKeysToCurrentItems()
    assert.equal(second.multiSavedItemIndices.has(0), true)
    assert.equal(second.multiSavedItemIndices.has(1), false)

    const fields = {
      'purchase[item_name]': { value: "First; Second" },
      'purchase[price]': { value: "3.00" },
      'purchase[store_policy_id]': { value: "111" }
    }
    second.form = {
      action: "/purchases",
      querySelector: selector => {
        if (selector === '[name="purchase_id"]') return null
        const match = /\[name="([^"]+)"\]/.exec(selector)
        return match ? fields[match[1]] || null : null
      }
    }
    let submittedNames = []
    second.submitSelectedItems = async (form, entries) => { submittedNames = entries.map(entry => entry.item.name) }
    const event = { target: second.form, defaultPrevented: false, preventDefault() { this.defaultPrevented = true } }
    second.handleFormSubmit(event)
    await new Promise(resolve => setImmediate(resolve))
    assert.deepEqual(submittedNames, [ "Second" ])
  } finally {
    if (previousSessionStorage === undefined) delete globalThis.sessionStorage
    else globalThis.sessionStorage = previousSessionStorage
  }
})

test("selecting a candidate policy syncs the real purchase form select and dispatches events", () => {
  const events = []
  class FakeEvent { constructor(type) { this.type = type } }
  const option = { value: "3", textContent: "Campus Store — 60 days", dataset: { windowDays: "60" } }
  const policyField = {
    value: "",
    options: [ { value: "2", textContent: "Campus Store — 30 days", dataset: { windowDays: "30" } }, option ],
    dispatchEvent(event) { events.push(event.type); return true }
  }
  const form = {
    querySelector: selector => selector === '[name="purchase[store_policy_id]"]' ? policyField : null
  }
  const controller = new EmailImport()
  controller.form = form
  controller.element = { ownerDocument: { defaultView: { Event: FakeEvent } } }
  controller.hasStatusTarget = true
  controller.statusTarget = { textContent: "" }
  controller.selectedPolicyId = null
  controller.match = {
    selected: null,
    candidates: [
      { id: 2, store_name: "Campus Store", window_days: 30, label: "Campus Store — 30 days" },
      { id: 3, store_name: "Campus Store", window_days: 60, label: "Campus Store — 60 days" }
    ]
  }

  controller.selectPolicy(3)

  assert.equal(policyField.value, "3")
  assert.deepEqual(events, [ "input", "change" ])
  assert.equal(controller.selectedPolicyId, "3")
  assert.match(controller.statusTarget.textContent, /Selected policy: Campus Store — 60 days/)
})

test("external receipt model is not auto-loaded by default", async () => {
  const previousSessionStorage = globalThis.sessionStorage
  const saved = new Map()
  globalThis.sessionStorage = {
    getItem: key => saved.has(key) ? saved.get(key) : null,
    setItem: (key, value) => saved.set(key, String(value)),
    removeItem: key => saved.delete(key)
  }
  try {
    const controller = new EmailImport()
    let scheduled = 0
    controller.scheduleGlinerPreload = () => { scheduled += 1 }
    controller.element = { closest: () => ({ querySelector: () => null, addEventListener: () => {} }) }
    controller.connect()
    assert.equal(scheduled, 0)

    const fallbackController = new EmailImport()
    fallbackController.externalModelValue = undefined
    fallbackController.glinerClient = null
    fallbackController.glinerDisposed = false
    const parsed = parseOrderEmail("No recognizable fields", { policies: [] })
    await fallbackController.runGlinerFallback("No recognizable fields", parsed, 1)
    assert.equal(fallbackController.glinerClient, null)
  } finally {
    if (previousSessionStorage === undefined) delete globalThis.sessionStorage
    else globalThis.sessionStorage = previousSessionStorage
  }
})

test("saved item keys are scoped to the same pasted email so different orders are not skipped", () => {
  const previousSessionStorage = globalThis.sessionStorage
  const saved = new Map()
  globalThis.sessionStorage = {
    getItem: key => saved.has(key) ? saved.get(key) : null,
    setItem: (key, value) => saved.set(key, String(value)),
    removeItem: key => saved.delete(key)
  }
  try {
    const controller = new EmailImport()
    controller.userValue = "7"
    controller.savedItemKeys = new Set()
    controller.multiSavedItemIndices = new Set()
    controller.currentSourceFingerprint = controller.textFingerprint("Order #1\nFirst $1.00\nOrder total: $1.00")
    controller.savedSourceFingerprint = controller.currentSourceFingerprint
    controller.markEntrySaved({ index: 0, item: { name: "First" } })
    assert.equal(controller.savedItemKeys.size, 1)
    assert.equal(saved.has("rcEmailImportState:7"), true)

    controller.currentSourceFingerprint = controller.textFingerprint("Order #2\nFirst $1.00\nOrder total: $1.00")
    controller.parsed = { items: [ { name: "First" } ] }
    controller.scopeSavedKeysToSource()

    assert.equal(controller.savedItemKeys.size, 0)
    assert.equal(controller.multiSavedItemIndices.size, 0)
    assert.equal(saved.has("rcEmailImportState:7"), false)
  } finally {
    if (previousSessionStorage === undefined) delete globalThis.sessionStorage
    else globalThis.sessionStorage = previousSessionStorage
  }
})

test("apply does not auto-select or create a built-in template policy before the user confirms", () => {
  const controller = new EmailImport()
  const itemName = fakeField("purchase[item_name]")
  const price = fakeField("purchase[price]")
  const purchaseDate = fakeField("purchase[purchase_date]")
  const policy = fakeField("purchase[store_policy_id]")
  policy.options = [
    { value: "" },
    { value: "template:amazon-standard", dataset: { templateId: "amazon-standard", windowDays: "30" } }
  ]
  const fields = {
    'purchase[item_name]': itemName,
    'purchase[price]': price,
    'purchase[purchase_date]': purchaseDate,
    'purchase[store_policy_id]': policy
  }
  controller.form = {
    querySelector: selector => {
      const match = /\[name="([^"]+)"\]/.exec(selector)
      return match ? fields[match[1]] || null : null
    },
    querySelectorAll: () => [],
    checkValidity: () => true
  }
  controller.element = { ownerDocument: { defaultView: { Event: class FakeEvent { constructor(type) { this.type = type } } } } }
  controller.hasStatusTarget = true
  controller.statusTarget = { textContent: "" }
  controller.parsed = {
    store: "Amazon", marketplace: false, seller: "", purchaseDate: "2026-12-14", orderNumber: "123",
    orderTotal: 12.99, items: [ { name: "First Item", price: 12.99, quantity: 1, priceSource: "line" } ], warnings: []
  }
  controller.selectedItemIndices = [ 0 ]
  controller.selectedPolicyId = null
  controller.match = {
    selected: null,
    candidates: [],
    suggestedTemplate: { id: "amazon-standard", store_name: "Amazon", window_days: 30 }
  }

  controller.apply()

  assert.equal(policy.value, "")
  assert.deepEqual(policy.events, [])
  assert.match(controller.statusTarget.textContent, /Please complete: store policy/)
  controller.disconnect()
})

test("policy handoff clears an unconfirmed template value from the draft instead of saving it", () => {
  const previousSessionStorage = globalThis.sessionStorage
  const saved = new Map()
  globalThis.sessionStorage = {
    getItem: key => saved.has(key) ? saved.get(key) : null,
    setItem: (key, value) => saved.set(key, String(value)),
    removeItem: key => saved.delete(key)
  }
  try {
    const controller = new EmailImport()
    controller.userValue = "7"
    const itemField = { value: "First; Second" }
    const policyField = { value: "template:amazon-standard" }
    const form = {
      action: "/purchases",
      querySelector: selector => {
        if (selector === '[name="purchase[item_name]"]') return itemField
        if (selector === '[name="purchase[store_policy_id]"]') return policyField
        return null
      }
    }
    controller.form = form
    controller.parsed = { items: [ { name: "First", price: 1 }, { name: "Second", price: 2 } ] }
    controller.selectedItemIndices = [ 0, 1 ]
    controller.multiSavedItemIndices = new Set()
    controller.savedItemKeys = new Set()
    controller.handleFormSubmit({
      target: form,
      defaultPrevented: false,
      submitter: { getAttribute: name => name === "formaction" ? "/store_policies/from_purchase" : null },
      preventDefault() {}
    })
    assert.equal(policyField.value, "")
    assert.equal(saved.has("rcEmailImportState:7"), true)
  } finally {
    if (previousSessionStorage === undefined) delete globalThis.sessionStorage
    else globalThis.sessionStorage = previousSessionStorage
  }
})

test("a new extraction with no confirmed policy clears an earlier store policy selection", () => {
  const controller = new EmailImport()
  const itemName = fakeField("purchase[item_name]")
  const price = fakeField("purchase[price]")
  const purchaseDate = fakeField("purchase[purchase_date]")
  const policy = fakeField("purchase[store_policy_id]")
  policy.value = "2"
  policy.options = [ { value: "" }, { value: "2" } ]
  const fields = {
    'purchase[item_name]': itemName,
    'purchase[price]': price,
    'purchase[purchase_date]': purchaseDate,
    'purchase[store_policy_id]': policy
  }
  controller.form = {
    querySelector: selector => {
      const match = /\[name="([^"]+)"\]/.exec(selector)
      return match ? fields[match[1]] || null : null
    },
    querySelectorAll: () => [],
    checkValidity: () => true
  }
  controller.element = { ownerDocument: { defaultView: { Event: class FakeEvent { constructor(type) { this.type = type } } } } }
  controller.hasStatusTarget = true
  controller.statusTarget = { textContent: "" }
  controller.parsed = {
    store: "Unknown Shop", marketplace: false, seller: "", purchaseDate: "2026-12-14",
    orderNumber: "1", orderTotal: 9.99, items: [ { name: "Mug", price: 9.99, quantity: 1, priceSource: "line" } ], warnings: []
  }
  controller.selectedItemIndices = [ 0 ]
  controller.selectedPolicyId = null
  controller.match = { selected: null, candidates: [], suggestedTemplate: null }

  controller.apply()

  assert.equal(policy.value, "")
  assert.deepEqual(policy.events, [ "input", "change" ])
  assert.match(controller.statusTarget.textContent, /Please complete: store policy/)
  controller.disconnect()
})
