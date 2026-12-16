import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import test from "node:test"

const source = await readFile(new URL("../../app/javascript/controllers/rc_gliner_client.js", import.meta.url), "utf8")
const { GlinerFallbackClient } = await import(`data:text/javascript,${encodeURIComponent(source)}`)

class FakeWorker {
  constructor() {
    this.listeners = new Map()
    this.posted = []
    this.terminated = false
  }

  addEventListener(type, listener) {
    const list = this.listeners.get(type) || []
    list.push(listener)
    this.listeners.set(type, list)
  }

  postMessage(message) {
    this.posted.push(message)
  }

  emit(type, data) {
    for (const listener of this.listeners.get(type) || []) listener({ data })
  }

  emitError(message) {
    for (const listener of this.listeners.get("error") || []) listener({ message })
  }

  terminate() {
    this.terminated = true
  }
}

async function flush() {
  await new Promise(resolve => setImmediate(resolve))
}

test("GlinerFallbackClient loads the worker once and resolves extraction results by id", async () => {
  const worker = new FakeWorker()
  const progress = []
  const client = new GlinerFallbackClient({
    workerFactory: () => worker,
    onProgress: event => progress.push(event)
  })

  const loading = client.load()
  assert.deepEqual(worker.posted, [ { type: "load" } ])
  worker.emit("message", { type: "ready", device: "wasm" })
  assert.equal(await loading, "wasm")
  assert.equal(await client.load(), "wasm")
  assert.equal(worker.posted.filter(message => message.type === "load").length, 1)

  const extraction = client.extract("Order total: $42.00", [ "store", "order total" ], { threshold: 0.35 })
  await flush()
  assert.deepEqual(worker.posted[1], {
    type: "extract",
    id: 1,
    text: "Order total: $42.00",
    entities: [ "store", "order total" ],
    threshold: 0.35
  })

  worker.emit("message", { type: "progress", stage: "model", loaded: 50, total: 100, progress: 50 })
  assert.equal(progress.length, 1)
  assert.equal(progress[0].stage, "model")

  worker.emit("message", {
    type: "result",
    id: 1,
    spans: [ { label: "order total", text: "$42.00", start: 13, end: 19, score: 0.8 } ],
    ms: 12,
    words: 4
  })
  const result = await extraction
  assert.equal(result.ms, 12)
  assert.equal(result.words, 4)
  assert.equal(result.spans.length, 1)
  assert.equal(result.spans[0].text, "$42.00")
  client.dispose()
  assert.equal(worker.terminated, true)
})

test("GlinerFallbackClient propagates load/worker errors and can recover on the next load", async () => {
  const workers = []
  const client = new GlinerFallbackClient({
    workerFactory: () => {
      const worker = new FakeWorker()
      workers.push(worker)
      return worker
    }
  })

  const firstLoad = client.load()
  workers[0].emit("message", { type: "error", message: "network error" })
  await assert.rejects(firstLoad, /network error/)

  const retryLoad = client.load()
  assert.equal(workers[0].posted.filter(message => message.type === "load").length, 2)
  workers[0].emit("message", { type: "ready", device: "wasm" })
  assert.equal(await retryLoad, "wasm")

  const extraction = client.extract("Order", [ "store" ])
  await flush()
  workers[0].emit("message", { type: "error", id: 1, message: "Inference failed" })
  await assert.rejects(extraction, /Inference failed/)

  const secondExtraction = client.extract("Order", [ "store" ])
  await flush()
  workers[0].emitError("Worker crashed")
  await assert.rejects(secondExtraction, /Worker crashed/)

  const thirdLoad = client.load()
  assert.equal(workers.length, 2)
  workers[1].emit("message", { type: "ready", device: "wasm" })
  assert.equal(await thirdLoad, "wasm")
  client.dispose()
  assert.equal(workers[1].terminated, true)
})
