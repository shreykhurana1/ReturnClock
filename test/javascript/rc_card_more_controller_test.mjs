import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import test from "node:test"

const source = await readFile(new URL("../../app/javascript/controllers/rc_card_more_controller.js", import.meta.url), "utf8")
const { default: CardMore } = await import(`data:text/javascript,${encodeURIComponent(source.replace('import { Controller } from "@hotwired/stimulus"', 'class Controller {}'))}`)

function makeController() {
  const controller = new CardMore()
  const inside = {}
  controller.element = { open: true, contains: target => target === inside }
  controller.hasSelectionTarget = controller.hasConfirmTarget = true
  controller.savedStatusValue = "active"
  controller.selectionTarget = { value: "active" }
  controller.confirmTarget = { disabled: false }
  return { controller, inside }
}

test("outside clicks close Update status and reset an unconfirmed choice", () => {
  const { controller, inside } = makeController()
  controller.selectionTarget.value = "keeping"
  controller.sync()

  controller.dismiss({ target: inside })
  assert.equal(controller.element.open, true)
  assert.equal(controller.selectionTarget.value, "keeping")
  assert.equal(controller.confirmTarget.disabled, false)

  controller.dismiss({ target: {} })
  assert.equal(controller.element.open, false)
  assert.equal(controller.selectionTarget.value, "active")
  assert.equal(controller.confirmTarget.disabled, true)

  controller.dismiss({ target: {} })
  assert.equal(controller.element.open, false)
})

test("closing through the summary also resets the selection", () => {
  const { controller } = makeController()
  controller.selectionTarget.value = "returning"
  controller.resetOnClose()
  assert.equal(controller.selectionTarget.value, "returning")

  controller.element.open = false
  controller.resetOnClose()
  assert.equal(controller.selectionTarget.value, "active")
  assert.equal(controller.confirmTarget.disabled, true)
})

test("Escape dismisses an open panel and restores focus to its trigger", () => {
  const { controller } = makeController()
  let focusCount = 0
  let prevented = false
  controller.hasTriggerTarget = true
  controller.triggerTarget = { focus() { focusCount += 1 } }
  controller.selectionTarget.value = "keeping"

  controller.escape({ preventDefault() { prevented = true } })
  assert.equal(prevented, true)
  assert.equal(controller.element.open, false)
  assert.equal(controller.selectionTarget.value, "active")
  assert.equal(focusCount, 1)
  controller.escape({})
  assert.equal(focusCount, 1)
})

test("confirmation is available and submits only when the selection differs", () => {
  const { controller } = makeController()
  let prevents = 0
  const event = { preventDefault() { prevents += 1 } }

  controller.connect()
  assert.equal(controller.confirmTarget.disabled, true)
  controller.submit(event)
  assert.equal(prevents, 1)

  controller.selectionTarget.value = "refunded"
  controller.sync()
  assert.equal(controller.confirmTarget.disabled, false)
  controller.submit(event)
  assert.equal(prevents, 1)
})

test("account disclosure works without status fields", () => {
  const controller = new CardMore()
  let focused = false
  let prevented = false
  let stopped = false
  controller.element = { open: true, querySelector: selector => {
    assert.equal(selector, "summary")
    return { focus: () => { focused = true } }
  } }
  controller.connect()
  controller.closeOnEscape({ preventDefault: () => { prevented = true }, stopPropagation: () => { stopped = true } })
  assert.equal(controller.element.open, false)
  assert.equal(focused, true)
  assert.equal(prevented, true)
  assert.equal(stopped, true)
  controller.closeOnEscape({})
})
