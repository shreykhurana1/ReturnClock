// Frontend-only fallback field extractor.
// Runs GLiNER small v2.1 (Apache-2.0) entirely in this Web Worker using ONNX Runtime Web (WASM).
// The pasted order text is only processed in the browser tab and is never uploaded.

const MODEL_REPO = "onnx-community/gliner_small-v2.1"
const MODEL_REVISION = "8142fb00740ccea973e64b1272949ff48653df5e"
const MODEL_FILE = "onnx/model_quantized.onnx"
const MODEL_URL = `https://huggingface.co/${MODEL_REPO}/resolve/${MODEL_REVISION}/${MODEL_FILE}`
const MODEL_SHA256 = "c76c90920547fd937aaf505e7f2de5ec73168bf1c25abbb55a298104cb061400"
const TRANSFORMERS_URL = "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.5"
const ORT_URL = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.21.0/dist/ort.wasm.min.mjs"
const ORT_WASM_ROOT = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.21.0/dist/"
const CACHE_NAME = "rc-gliner-model-v2"

const MAX_WIDTH = 12
const CHUNK_WORDS = 110
const CHUNK_OVERLAP = 15
const MAX_INPUT_CHARS = 12000
const MAX_CHUNKS = 10
const MAX_LABELS = 32
const MAX_LABEL_LENGTH = 64
const ADDED_TOKEN_START_ID = 128000
const WORD_RE = /\w+(?:[-_]\w+)*|\S/g

let ort = null
let session = null
let tokenizer = null
let loadPromise = null
let lastProgressAt = 0

function post(message) {
  self.postMessage(message)
}

function postProgress(stage, loaded, total) {
  const now = Date.now()
  const done = total > 0 && loaded >= total
  if (!done && now - lastProgressAt < 120) return
  lastProgressAt = now
  post({
    type: "progress",
    stage,
    loaded,
    total,
    progress: total > 0 ? Math.min(100, Math.round((loaded / total) * 100)) : 0
  })
}

async function sha256Hex(bytes) {
  if (!globalThis.crypto?.subtle?.digest) throw new Error("Secure context is required to verify the fallback model")
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes)
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("")
}

async function verifyModelBytes(bytes) {
  const digest = await sha256Hex(bytes)
  if (digest !== MODEL_SHA256) throw new Error("Fallback model failed its integrity check")
  return bytes
}

function cacheModelBytes(cache, bytes) {
  if (!cache) return Promise.resolve()
  return cache.put(MODEL_URL, new Response(bytes, { headers: { "content-length": String(bytes.byteLength) } }))
    .catch(() => {
      // Cache Storage may be full or unavailable; the model still runs for this session.
    })
}

async function fetchModelBytes() {
  let cache = null
  if (typeof caches !== "undefined") {
    try {
      cache = await caches.open(CACHE_NAME)
    } catch (_) {
      cache = null
    }
  }
  if (cache) {
    const cached = await cache.match(MODEL_URL)
    if (cached) {
      const cachedBytes = new Uint8Array(await cached.arrayBuffer())
      const verified = await verifyModelBytes(cachedBytes).catch(() => null)
      if (verified) {
        postProgress("model", 1, 1)
        return verified
      }
      await cache.delete(MODEL_URL).catch(() => {})
    }
  }

  const response = await fetch(MODEL_URL)
  if (!response.ok) throw new Error(`Fallback model download failed (${response.status})`)
  const total = Number(response.headers.get("content-length")) || 0
  if (!response.body) {
    const bytes = await verifyModelBytes(new Uint8Array(await response.arrayBuffer()))
    await cacheModelBytes(cache, bytes)
    postProgress("model", bytes.byteLength, bytes.byteLength)
    return bytes
  }

  const reader = response.body.getReader()
  const chunks = []
  let received = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    received += value.length
    postProgress("model", received, total)
  }
  const bytes = new Uint8Array(received)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.length
  }
  await verifyModelBytes(bytes)
  await cacheModelBytes(cache, bytes)
  postProgress("model", received, received || total)
  return bytes
}

async function ensureLoaded() {
  if (session && tokenizer) return
  if (!loadPromise) {
    loadPromise = (async () => {
      const transformers = await import(TRANSFORMERS_URL)
      transformers.env.allowLocalModels = false
      transformers.env.useBrowserCache = true
      tokenizer = await transformers.AutoTokenizer.from_pretrained(MODEL_REPO, {
        revision: MODEL_REVISION,
        progress_callback: progress => {
          if (progress?.status === "progress" && progress.total) {
            postProgress("tokenizer", Number(progress.loaded) || 0, Number(progress.total) || 0)
          }
        }
      })

      ort = await import(ORT_URL)
      ort.env.wasm.wasmPaths = ORT_WASM_ROOT
      ort.env.wasm.numThreads = 1

      post({ type: "progress", stage: "prepare", loaded: 0, total: 0, progress: 0 })
      const bytes = await fetchModelBytes()
      post({ type: "progress", stage: "prepare", loaded: 0, total: 0, progress: 0 })
      session = await ort.InferenceSession.create(bytes, { executionProviders: ["wasm"] })
      post({ type: "progress", stage: "ready", loaded: 1, total: 1, progress: 100 })
    })().catch(error => {
      loadPromise = null
      session = null
      tokenizer = null
      throw error
    })
  }
  await loadPromise
}

function sigmoid(value) {
  return 1 / (1 + Math.exp(-value))
}

function wordsWithOffsets(text) {
  const words = []
  WORD_RE.lastIndex = 0
  let match
  while ((match = WORD_RE.exec(text)) !== null) {
    words.push({ text: match[0], start: match.index, end: match.index + match[0].length })
  }
  return words
}

function resolveLabelSpans(spans, threshold) {
  const byLabel = new Map()
  for (const span of spans) {
    if (!span || span.score < threshold) continue
    const list = byLabel.get(span.label) || []
    list.push(span)
    byLabel.set(span.label, list)
  }
  const kept = []
  for (const list of byLabel.values()) {
    list.sort((a, b) => b.score - a.score || (a.start - b.start) || (a.end - b.end))
    const chosen = []
    for (const span of list) {
      if (chosen.some(existing => span.start < existing.end && existing.start < span.end)) continue
      chosen.push(span)
    }
    kept.push(...chosen)
  }
  return kept.sort((a, b) => a.start - b.start || a.end - b.end || b.score - a.score)
}

function bigInts(values) {
  return BigInt64Array.from(values, value => BigInt(value))
}

async function extractChunk(text, labels, threshold) {
  const words = wordsWithOffsets(text)
  const textLength = words.length
  if (!textLength || !labels.length) return []

  const prompt = []
  for (const label of labels) prompt.push("<<ENT>>", label)
  prompt.push("<<SEP>>")
  const promptLength = prompt.length
  const sequence = prompt.concat(words.map(word => word.text))

  const inputIds = [1]
  const attention = [1]
  const wordsMask = [0]
  const unkId = tokenizer.unk_token_id ?? 3
  let wordIndex = 1
  sequence.forEach((token, tokenIndex) => {
    const isPromptToken = tokenIndex < promptLength
    let encoded = tokenizer.encode(token).slice(1, -1)
    // Neutralize added schema marker tokens (<<ENT>>, <<SEP>>, [MASK], ...) in user text.
    if (!isPromptToken) encoded = encoded.map(id => (id >= ADDED_TOKEN_START_ID ? unkId : id))
    const subTokens = encoded.length ? encoded : [unkId]
    subTokens.forEach((id, subIndex) => {
      attention.push(1)
      if (isPromptToken) wordsMask.push(0)
      else if (subIndex === 0) wordsMask.push(wordIndex++)
      else wordsMask.push(0)
      inputIds.push(id)
    })
  })
  wordsMask.push(0)
  inputIds.push(tokenizer.sep_token_id)
  attention.push(1)

  const spanIdx = []
  const spanMask = []
  for (let start = 0; start < textLength; start += 1) {
    for (let width = 0; width < MAX_WIDTH; width += 1) {
      spanIdx.push(start, Math.min(start + width, textLength - 1))
      spanMask.push(start + width < textLength ? 1 : 0)
    }
  }
  const spanCount = textLength * MAX_WIDTH
  const feeds = {
    input_ids: new ort.Tensor("int64", bigInts(inputIds), [1, inputIds.length]),
    attention_mask: new ort.Tensor("int64", bigInts(attention), [1, attention.length]),
    words_mask: new ort.Tensor("int64", bigInts(wordsMask), [1, wordsMask.length]),
    text_lengths: new ort.Tensor("int64", bigInts([textLength]), [1, 1]),
    span_idx: new ort.Tensor("int64", bigInts(spanIdx), [1, spanCount, 2]),
    span_mask: new ort.Tensor("bool", Uint8Array.from(spanMask), [1, spanCount])
  }

  const output = await session.run(feeds)
  const logits = output.logits.data
  const entityCount = labels.length
  const startStride = MAX_WIDTH * entityCount
  const spans = []
  for (let index = 0; index < logits.length; index += 1) {
    const startWord = Math.floor(index / startStride) % textLength
    const widthOffset = Math.floor(index / entityCount) % MAX_WIDTH
    const entityIndex = index % entityCount
    const endWord = startWord + widthOffset
    if (endWord >= textLength) continue
    const score = sigmoid(logits[index])
    if (score < threshold) continue
    const startChar = words[startWord].start
    const endChar = words[endWord].end
    spans.push({
      label: labels[entityIndex],
      text: text.slice(startChar, endChar),
      start: startChar,
      end: endChar,
      score
    })
  }
  return resolveLabelSpans(spans, threshold)
}

async function extractAll(text, labels, threshold) {
  // Cap untrusted pasted text, labels, and chunk work so maliciously large input cannot tie up the worker.
  const source = String(text ?? "").slice(0, MAX_INPUT_CHARS)
  const safeLabels = (Array.isArray(labels) ? labels : [])
    .slice(0, MAX_LABELS)
    .map(label => String(label || "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, MAX_LABEL_LENGTH))
    .filter(Boolean)
  if (!source.trim() || !safeLabels.length) return { spans: [], words: 0 }

  const startedAt = performance.now()
  const words = wordsWithOffsets(source)
  if (words.length <= CHUNK_WORDS) {
    const spans = await extractChunk(source, safeLabels, threshold)
    return { spans, words: words.length, ms: Math.round(performance.now() - startedAt) }
  }

  const merged = new Map()
  const step = Math.max(1, CHUNK_WORDS - CHUNK_OVERLAP)
  let processedChunks = 0
  for (let wordStart = 0; wordStart < words.length && processedChunks < MAX_CHUNKS; wordStart += step) {
    const wordEnd = Math.min(words.length, wordStart + CHUNK_WORDS)
    const charStart = words[wordStart].start
    const charEnd = words[wordEnd - 1].end
    const chunkSpans = await extractChunk(source.slice(charStart, charEnd), safeLabels, threshold)
    processedChunks += 1
    for (const span of chunkSpans) {
      const start = charStart + span.start
      const end = charStart + span.end
      const key = `${start}:${end}:${span.label}`
      const previous = merged.get(key)
      if (!previous || span.score > previous.score) {
        merged.set(key, { ...span, start, end, text: source.slice(start, end) })
      }
    }
    if (wordEnd >= words.length) break
  }
  const spans = resolveLabelSpans(Array.from(merged.values()), threshold)
  return { spans, words: words.length, ms: Math.round(performance.now() - startedAt) }
}

let operationQueue = Promise.resolve()
function enqueue(operation) {
  const next = operationQueue.then(operation, operation)
  operationQueue = next.catch(() => {})
  return next
}

self.addEventListener("message", async event => {
  const data = event.data || {}
  const { type, id } = data
  try {
    if (type === "load") {
      await enqueue(ensureLoaded)
      post({ type: "ready", device: "wasm" })
    } else if (type === "extract") {
      await enqueue(async () => {
        await ensureLoaded()
        const result = await extractAll(data.text, data.entities, Number(data.threshold) || 0.5)
        post({ type: "result", id, ...result })
      })
    } else if (type === "dispose") {
      await enqueue(async () => {
        const old = session
        session = null
        tokenizer = null
        loadPromise = null
        await old?.release?.()
      })
    }
  } catch (error) {
    post({ type: "error", id, message: String(error?.message || error) })
  }
})
