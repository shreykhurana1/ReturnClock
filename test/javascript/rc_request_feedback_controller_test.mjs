import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import test from "node:test"

const source = await readFile(new URL("../../app/javascript/controllers/rc_request_feedback_controller.js", import.meta.url), "utf8")
const { default: Feedback } = await import(`data:text/javascript,${encodeURIComponent(source.replace('import { Controller } from "@hotwired/stimulus"', 'class Controller {}'))}`)

test("shows and dismisses nonmodal errors, leaving open modal errors to the dialog", () => {
  const c = new Feedback()
  c.hasMessageTarget = c.hasTextTarget = true
  c.messageTarget = { hidden: true }
  c.textTarget = {}
  c.error({ target: { closest: () => ({}) } })
  assert.equal(c.messageTarget.hidden, true)
  c.error({ target: { closest: () => null } })
  assert.equal(c.messageTarget.hidden, false)
  assert.match(c.textTarget.textContent, /Network request failed/)
  c.clear()
  assert.equal(c.messageTarget.hidden, true)
})
