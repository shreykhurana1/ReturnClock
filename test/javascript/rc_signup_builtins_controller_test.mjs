import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import test from "node:test"

const emailSource = await readFile(new URL("../../app/javascript/controllers/rc_email_import_controller.js", import.meta.url), "utf8")
const emailModule = await import(`data:text/javascript,${encodeURIComponent(emailSource.replace('import { Controller } from "@hotwired/stimulus"', 'class Controller {}'))}`)
globalThis.__rcPolicyData = { POLICY_TEMPLATES: emailModule.POLICY_TEMPLATES, normalizePolicyStoreText: emailModule.normalizePolicyStoreText }

const source = await readFile(new URL("../../app/javascript/controllers/rc_signup_builtins_controller.js", import.meta.url), "utf8")
const { default: SignupBuiltins } = await import(`data:text/javascript,${encodeURIComponent(
  source
    .replace('import { Controller } from "@hotwired/stimulus"', "class Controller {}")
    .replace('import { POLICY_TEMPLATES } from "controllers/rc_email_import_controller"', "const { POLICY_TEMPLATES } = globalThis.__rcPolicyData")
)}`)

function fakeStorage(initial = {}) {
  const saved = new Map(Object.entries(initial))
  return {
    saved,
    getItem: key => saved.has(key) ? saved.get(key) : null,
    setItem: (key, value) => saved.set(key, String(value)),
    removeItem: key => saved.delete(key)
  }
}

test("only a signup dashboard or an unfinished seed triggers built-in policy seeding", () => {
  const controller = new SignupBuiltins()
  controller.element = { querySelector: () => ({ textContent: "Dashboard" }) }
  assert.equal(controller.isSignupDashboard(), false)

  controller.element = { querySelector: () => ({ textContent: "Account created successfully!" }) }
  assert.equal(controller.isSignupDashboard(), true)
})

test("signup seeding sends every built-in policy asynchronously in the background and records the account marker", async () => {
  const storage = fakeStorage()
  globalThis.localStorage = storage
  const previousDocument = globalThis.document
  const previousFetch = globalThis.fetch
  globalThis.document = { querySelector: () => ({ content: "token" }) }
  const calls = []
  globalThis.fetch = async (url, options) => {
    calls.push({ url, method: options.method, headers: options.headers, body: options.body, keepalive: options.keepalive })
    return { type: "basic", status: 200, ok: true, url: "/store_policies" }
  }
  try {
    const controller = new SignupBuiltins()
    controller.userValue = "7"
    controller.createUrlValue = "/store_policies"
    const pending = controller.seed()
    assert.equal(pending instanceof Promise, true)
    assert.equal(calls.length, 0)
    const complete = await pending
    assert.equal(complete, true)
    assert.equal(calls.length, emailModule.POLICY_TEMPLATES.length)
    assert.equal(calls[0].method, "POST")
    assert.equal(calls[0].headers["X-CSRF-Token"], "token")
    assert.equal(calls[0].keepalive, true)
    assert.equal(calls[0].url, "/store_policies")
    assert.ok(calls.every(call => call.body.get("authenticity_token") === "token"))
    const names = calls.map(call => call.body.get("store_policy[store_name]"))
    assert.equal(new Set(names).size, calls.length)
    assert.equal(storage.saved.get("rcBuiltinPoliciesSeeded:7"), "1")
    assert.equal(storage.saved.has("rcBuiltinPoliciesSeeding:7"), false)
  } finally {
    globalThis.document = previousDocument
    globalThis.fetch = previousFetch
    delete globalThis.localStorage
  }
})

test("signup seeding keeps progress when a background request fails and resumes only missing policies", async () => {
  const storage = fakeStorage()
  globalThis.localStorage = storage
  const previousDocument = globalThis.document
  const previousFetch = globalThis.fetch
  globalThis.document = { querySelector: () => ({ content: "token" }) }
  let calls = 0
  globalThis.fetch = async () => {
    calls += 1
    return calls === 1 ? { type: "basic", status: 500, ok: false, url: "/store_policies" } : { type: "basic", status: 200, ok: true, url: "/store_policies" }
  }
  try {
    const controller = new SignupBuiltins()
    controller.userValue = "7"
    controller.createUrlValue = "/store_policies"
    assert.equal(await controller.seed(), false)
    assert.equal(storage.saved.has("rcBuiltinPoliciesSeeded:7"), false)
    assert.deepEqual(JSON.parse(storage.saved.get("rcBuiltinPoliciesSeeding:7")).length, emailModule.POLICY_TEMPLATES.length - 1)

    const retryCalls = []
    globalThis.fetch = async (url, options) => {
      retryCalls.push(options.body.get("store_policy[store_name]"))
      return { type: "basic", status: 200, ok: true, url: "/store_policies" }
    }
    assert.equal(await controller.seed(), true)
    assert.deepEqual(retryCalls, [ "Amazon" ])
    assert.equal(storage.saved.get("rcBuiltinPoliciesSeeded:7"), "1")
    assert.equal(storage.saved.has("rcBuiltinPoliciesSeeding:7"), false)
  } finally {
    globalThis.document = previousDocument
    globalThis.fetch = previousFetch
    delete globalThis.localStorage
  }
})

test("an unfinished seed marker resumes on a later dashboard even without the signup notice", async () => {
  const storage = fakeStorage({ "rcBuiltinPoliciesSeeding:9": JSON.stringify([ "amazon-standard" ]) })
  globalThis.localStorage = storage
  const previousDocument = globalThis.document
  const previousFetch = globalThis.fetch
  const previousSetTimeout = globalThis.setTimeout
  globalThis.document = { querySelector: () => ({ content: "token" }) }
  const posted = []
  globalThis.fetch = async (url, options) => {
    posted.push(options.body.get("store_policy[store_name]"))
    return { type: "basic", status: 200, ok: true, url: "/store_policies" }
  }
  try {
    const controller = new SignupBuiltins()
    controller.userValue = "9"
    controller.element = { querySelector: () => ({ textContent: "Dashboard" }) }
    controller.connect()
    for (let i = 0; i < 20; i += 1) await new Promise(resolve => previousSetTimeout(resolve, 0))
    assert.equal(posted.length, emailModule.POLICY_TEMPLATES.length - 1)
    assert.equal(posted.includes("Amazon"), false)
    assert.equal(storage.saved.get("rcBuiltinPoliciesSeeded:9"), "1")
  } finally {
    globalThis.document = previousDocument
    globalThis.fetch = previousFetch
    delete globalThis.localStorage
  }
})

test("signup seeding does not mark login redirects or non-duplicate 422s as seeded", async () => {
  const storage = fakeStorage()
  globalThis.localStorage = storage
  const previousDocument = globalThis.document
  const previousFetch = globalThis.fetch
  globalThis.document = { querySelector: () => ({ content: "token" }) }
  let calls = 0
  globalThis.fetch = async () => {
    calls += 1
    if (calls === 1) return { type: "basic", status: 200, ok: true, url: "/session/new" }
    if (calls === 2) {
      return {
        type: "basic",
        status: 422,
        ok: false,
        url: "/store_policies",
        async text() { return "<html>InvalidAuthenticityToken</html>" }
      }
    }
    return { type: "basic", status: 200, ok: true, url: "/store_policies" }
  }
  try {
    const controller = new SignupBuiltins()
    controller.userValue = "7"
    controller.createUrlValue = "/store_policies"
    assert.equal(await controller.seed(), false)
    const progress = JSON.parse(storage.saved.get("rcBuiltinPoliciesSeeding:7"))
    assert.equal(progress.includes(emailModule.POLICY_TEMPLATES[0].id), false)
    assert.equal(progress.includes(emailModule.POLICY_TEMPLATES[1].id), false)
    assert.equal(progress.length, emailModule.POLICY_TEMPLATES.length - 2)
    assert.equal(storage.saved.has("rcBuiltinPoliciesSeeded:7"), false)
  } finally {
    globalThis.document = previousDocument
    globalThis.fetch = previousFetch
    delete globalThis.localStorage
  }
})
