import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import test from "node:test"

const source = await readFile(new URL("../../app/javascript/controllers/rc_pending_card_controller.js", import.meta.url), "utf8")
const { default: Pending } = await import(`data:text/javascript,${encodeURIComponent(source.replace('import { Controller } from "@hotwired/stimulus"', 'class Controller {}'))}`)

test("blocks a second card mutation while saving and re-enables controls on completion", () => {
  const controller = new Pending()
  const attributes = new Map()
  controller.element = { setAttribute: (k, v) => attributes.set(k, v), removeAttribute: k => attributes.delete(k) }
  const event = { type: "submit", prevented: false, preventDefault() { this.prevented = true } }
  controller.start()
  assert.equal(attributes.get("aria-busy"), "true")
  controller.block(event)
  assert.equal(event.prevented, true)
  controller.finish()
  assert.equal(attributes.has("aria-busy"), false)
  event.prevented = false
  controller.block(event)
  assert.equal(event.prevented, false)
})
