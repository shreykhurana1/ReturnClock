// Frontend-only client for the local GLiNER fallback field extractor.
// The model is loaded and executed inside a module Web Worker so the form stays responsive.

function defaultWorkerUrl() {
  if (typeof import.meta.resolve === "function") {
    try {
      return import.meta.resolve("workers/rc_gliner_worker")
    } catch (_) {
      // Fall through to the relative URL below.
    }
  }
  return new URL("../workers/rc_gliner_worker.js", import.meta.url).href
}

export class GlinerFallbackClient {
  constructor({ workerFactory = null, onProgress = null } = {}) {
    this.workerFactory = workerFactory
    this.onProgress = onProgress
    this.worker = null
    this.ready = false
    this.device = "wasm"
    this.loadPromise = null
    this.loadResolve = null
    this.loadReject = null
    this.jobs = new Map()
    this.nextId = 1
  }

  ensureWorker() {
    if (this.worker) return this.worker
    const worker = this.workerFactory
      ? this.workerFactory()
      : new Worker(defaultWorkerUrl(), { type: "module", name: "rc-gliner-fallback" })

    worker.addEventListener("message", event => {
      if (this.worker !== worker) return
      this.handleMessage(event.data)
    })
    worker.addEventListener("error", event => {
      if (this.worker !== worker) return
      this.teardownWorker(new Error(event?.message || "Fallback model worker failed to start"))
    })
    worker.addEventListener("messageerror", () => {
      if (this.worker !== worker) return
      this.teardownWorker(new Error("Fallback model worker message could not be read"))
    })

    this.worker = worker
    return worker
  }

  teardownWorker(error) {
    const worker = this.worker
    this.worker = null
    this.ready = false
    if (worker) {
      try {
        worker.terminate?.()
      } catch (_) {
        // Ignore termination errors during teardown.
      }
    }
    this.loadPromise = null
    this.loadResolve = null
    this.loadReject = null
    for (const job of this.jobs.values()) job.reject(error)
    this.jobs.clear()
  }

  handleMessage(message) {
    if (!message) return
    if (message.type === "progress") {
      this.onProgress?.(message)
      return
    }
    if (message.type === "ready") {
      this.ready = true
      this.device = message.device || "wasm"
      const resolve = this.loadResolve
      this.loadPromise = null
      this.loadResolve = null
      this.loadReject = null
      resolve?.(this.device)
      return
    }
    if (message.type === "result") {
      const job = this.jobs.get(message.id)
      if (!job) return
      this.jobs.delete(message.id)
      job.resolve({
        spans: Array.isArray(message.spans) ? message.spans : [],
        ms: Number(message.ms) || 0,
        words: Number(message.words) || 0
      })
      return
    }
    if (message.type === "error") {
      const error = new Error(message.message || "Fallback model error")
      if (message.id != null && this.jobs.has(message.id)) {
        const job = this.jobs.get(message.id)
        this.jobs.delete(message.id)
        job.reject(error)
        return
      }
      const reject = this.loadReject
      this.loadPromise = null
      this.loadResolve = null
      this.loadReject = null
      this.ready = false
      reject?.(error)
    }
  }

  load() {
    if (this.ready && this.worker) return Promise.resolve(this.device)
    const worker = this.ensureWorker()
    if (this.loadPromise) return this.loadPromise
    this.loadPromise = new Promise((resolve, reject) => {
      this.loadResolve = resolve
      this.loadReject = reject
      try {
        worker.postMessage({ type: "load" })
      } catch (error) {
        this.loadPromise = null
        this.loadResolve = null
        this.loadReject = null
        reject(error)
      }
    })
    return this.loadPromise
  }

  async extract(text, labels, { threshold = 0.5 } = {}) {
    await this.load()
    if (!this.worker) throw new Error("Fallback model worker is not available")
    const id = this.nextId++
    const payload = {
      type: "extract",
      id,
      text: String(text ?? ""),
      entities: Array.isArray(labels) ? labels : [],
      threshold
    }
    return new Promise((resolve, reject) => {
      this.jobs.set(id, { resolve, reject })
      try {
        this.worker.postMessage(payload)
      } catch (error) {
        this.jobs.delete(id)
        reject(error)
      }
    })
  }

  dispose() {
    const worker = this.worker
    if (worker) {
      try {
        worker.postMessage({ type: "dispose" })
      } catch (_) {
        // Ignore errors when the worker is already gone.
      }
      try {
        worker.terminate?.()
      } catch (_) {
        // Ignore termination errors.
      }
    }
    this.worker = null
    this.ready = false
    this.loadPromise = null
    this.loadResolve = null
    this.loadReject = null
    for (const job of this.jobs.values()) job.reject(new Error("Fallback model disposed"))
    this.jobs.clear()
  }
}
