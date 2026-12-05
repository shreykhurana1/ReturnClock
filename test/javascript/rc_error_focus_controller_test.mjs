import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import test from "node:test"

const source = await readFile(new URL("../../app/javascript/controllers/rc_error_focus_controller.js", import.meta.url), "utf8")
const { default: ErrorFocus } = await import(`data:text/javascript,${encodeURIComponent(source.replace('import { Controller } from "@hotwired/stimulus"', 'class Controller {}'))}`)

test("validation focus survives rendering but stops after user input and disconnect", () => {
  const listeners = new Map(), frames = new Map()
  let id = 0
  const frame = {}
  globalThis.document = {
    documentElement: { hasAttribute: () => false },
    activeElement: null,
    addEventListener: (name, callback) => listeners.set(name, callback),
    removeEventListener: name => listeners.delete(name)
  }
  globalThis.requestAnimationFrame = callback => { frames.set(++id, callback); return id }
  globalThis.cancelAnimationFrame = key => frames.delete(key)
  const c = new ErrorFocus()
  c.element = { isConnected: true, closest: () => frame, getClientRects: () => [1], focus() { document.activeElement = this } }
  c.connect()
  assert.equal(document.activeElement, c.element)
  document.activeElement = {}
  listeners.get("turbo:frame-load")({ type: "turbo:frame-load", target: frame })
  const tick = () => { const pending = [...frames.values()]; frames.clear(); pending.forEach(fn => fn()) }
  tick()
  assert.equal(document.activeElement, c.element)
  const field = {}
  listeners.get("keydown")()
  document.activeElement = field
  tick()
  assert.equal(document.activeElement, field)
  c.disconnect()
  assert.equal(listeners.size, 0)
  assert.equal(frames.size, 0)
})
