// Frontend-only order email assistant. Parsing runs locally in the browser and
// nothing is submitted automatically. A short-lived tab session snapshot keeps
// selected items across the Create Store Policy draft handoff and partial retries.
import { Controller } from "@hotwired/stimulus"

const PREFILL_STORAGE_KEY = "rcPolicyTemplatePrefill"
const EMAIL_IMPORT_STATE_KEY = "rcEmailImportState"
const HANDOFF_SNAPSHOT_TTL_MS = 30 * 60 * 1000
const TOAST_DURATION_MS = 1800
const TOAST_LEAVE_MS = 180
const HIGHLIGHT_DURATION_MS = 1600
const SUMMARY_HIGHLIGHT_DURATION_MS = 5000
const HIGHLIGHT_CLASSES = ["rc-email-import-highlight", "rc-email-import-highlight-summary"]

const MONTHS = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12
}

export function normalizePolicyStoreText(value) {
  return String(value ?? "")
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[\u2010-\u2015\u2212]/g, "-")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ")
}

const STORE_META = [
  { store: "Amazon", domains: ["amazon.com"], aliases: ["amazon.com", "amazon"] },
  { store: "Walmart", domains: ["walmart.com"], aliases: ["walmart.com", "walmart"] },
  { store: "Target", domains: ["target.com"], aliases: ["target.com", "target"] },
  { store: "Best Buy", domains: ["bestbuy.com"], aliases: ["best buy", "bestbuy.com", "bestbuy"] },
  { store: "Costco", domains: ["costco.com"], aliases: ["costco.com", "costco"] },
  { store: "Home Depot", domains: ["homedepot.com"], aliases: ["the home depot", "home depot", "homedepot.com", "homedepot"] },
  { store: "Lowe's", domains: ["lowes.com"], aliases: ["lowe's", "lowes.com", "lowes"] },
  { store: "Nike", domains: ["nike.com"], aliases: ["nike.com", "nike"] },
  { store: "Apple", domains: ["apple.com"], aliases: ["apple store", "apple.com", "apple"] },
  { store: "IKEA", domains: ["ikea.com"], aliases: ["ikea.com", "ikea"] },
  { store: "Sephora", domains: ["sephora.com"], aliases: ["sephora.com", "sephora"] },
  { store: "Zara", domains: ["zara.com"], aliases: ["zara.com", "zara"] },
  { store: "Wayfair", domains: ["wayfair.com"], aliases: ["wayfair.com", "wayfair"] }
]

export const POLICY_TEMPLATES = [
  { id: "amazon-standard", store: "Amazon", variant: "Default", store_name: "Amazon", window_days: 30 },
  { id: "walmart-standard", store: "Walmart", variant: "Default", store_name: "Walmart", window_days: 90 },
  { id: "target-standard", store: "Target", variant: "Default", store_name: "Target", window_days: 90 },
  { id: "bestbuy-standard", store: "Best Buy", variant: "Default", store_name: "Best Buy", window_days: 15 },
  { id: "costco-standard", store: "Costco", variant: "Default", store_name: "Costco", window_days: 90 },
  { id: "homedepot-standard", store: "Home Depot", variant: "Default", store_name: "Home Depot", window_days: 90 },
  { id: "lowes-standard", store: "Lowe's", variant: "Default", store_name: "Lowe's", window_days: 90 },
  { id: "nike-standard", store: "Nike", variant: "Default", store_name: "Nike", window_days: 60 },
  { id: "apple-standard", store: "Apple", variant: "Default", store_name: "Apple", window_days: 14 },
  { id: "ikea-standard", store: "IKEA", variant: "Default", store_name: "IKEA", window_days: 365 },
  { id: "sephora-standard", store: "Sephora", variant: "Default", store_name: "Sephora", window_days: 30 },
  { id: "zara-standard", store: "Zara", variant: "Default", store_name: "Zara", window_days: 30 },
  { id: "wayfair-standard", store: "Wayfair", variant: "Default", store_name: "Wayfair", window_days: 30 }
]

export const SAMPLE_EMAILS = [
  `From: "Amazon.com" <auto-confirm@amazon.com>
Subject: Your Amazon.com order of "Anker USB-C Charging Cable..." has been placed!
Date: Tue, 15 Dec 2026 09:14:00 -0800

Hello Jordan,

Thank you for shopping with us. Your order was placed on December 14, 2026.

Order #113-1234567-1234567
Placed: December 14, 2026

Items shipped:
* Anker USB-C Charging Cable 6ft (2-Pack)
Quantity: 1
12.99 USD

* Amazon Basics Microfiber Cloth, 6-Pack
Quantity: 2
8.99 USD

Grand Total: 30.97 USD
Sold by: Amazon.com`,
  `From: Target <orders@target.com>
Subject: Your Target order is confirmed
Date: Mon, 14 Dec 2026 12:00:00 -0500

Order date: 12/14/2026
Order #: 1234567890

Items:
Apple AirPods Pro (2nd Generation) — $189.99
Apple Watch SE — $249.99

Order total: $439.98`,
  `From: Best Buy <BestBuyInfo@emailinfo.bestbuy.com>
Subject: Your Best Buy order #BBY01-123456 was placed
Date: Thu, 10 Dec 2026 08:30:00 -0600

Order placed: December 10, 2026
Order #BBY01-123456

Samsung 55" 4K Smart TV    Qty: 1    $499.99
PlayStation 5 Console    Qty: 1    $499.99

Order total: $1,099.99`,
  `---------- Forwarded message ---------
From: Acme Coffee Roasters <orders@acme-coffee.example>
Date: Sat, 12 Dec 2026 10:00:00 -0800
Subject: Order #1042 confirmed
To: jordan@example.com

Thanks for shopping at Acme Coffee Roasters!
Order date: December 12, 2026
Order #1042

1 x Ethiopia Yirgacheffe Coffee 12oz — $18.50
2 x Ceramic Pour-Over Dripper — $24.00 each

Order total: $66.50`
]

export function normalizeEmailText(raw) {
  return String(raw ?? "")
    .replace(/\r\n?/g, "\n")
    .replace(/\u00a0/g, " ")
    // Strip invisible control characters and bidi overrides that can hide or spoof pasted content.
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/g, "")
    .split("\n")
    .map(line => line.replace(/^(?:\s*>\s*)+/, "").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
}

export function htmlToText(html) {
  const source = String(html ?? "")
  if (typeof DOMParser !== "undefined") {
    try {
      const doc = new DOMParser().parseFromString(source, "text/html")
      doc.querySelectorAll("script,style,noscript,head,title,svg,img").forEach(node => node.remove())
      const render = node => {
        if (node.nodeType === 3) return node.nodeValue.replace(/\s+/g, " ")
        if (node.nodeType !== 1) return ""
        if (node.matches("script,style,noscript,head,title,svg,img")) return ""
        if (node.tagName === "BR") return "\n"
        const inner = Array.from(node.childNodes).map(render).join("")
        if (["P", "DIV", "LI", "TR", "H1", "H2", "H3", "H4", "H5", "H6", "SECTION", "ARTICLE", "HEADER", "FOOTER", "BLOCKQUOTE", "DT", "DD"].includes(node.tagName)) {
          return `\n${inner}\n`
        }
        if (node.tagName === "TD" || node.tagName === "TH") return ` ${inner} `
        return inner
      }
      const text = doc.body ? render(doc.body) : ""
      return normalizeEmailText(text)
    } catch (_) {
      // fall through to the conservative string fallback
    }
  }

  const text = source
    .replace(/<(script|style|noscript|head|title|svg)[^>]*>[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|tr|h[1-6]|section|article|blockquote|dt|dd)>/gi, "\n")
    .replace(/<\/(td|th)>/gi, "  ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
  return normalizeEmailText(text)
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

function containsAlias(text, alias) {
  const pattern = new RegExp(`(?:^|[^a-z0-9])${escapeRegExp(alias.toLowerCase())}(?=$|[^a-z0-9])`, "i")
  return pattern.test(String(text || ""))
}

function findKnownStoreInText(text) {
  const haystack = String(text || "").toLowerCase()
  if (!haystack) return null
  // Aliases are checked longest-first so "amazon.com" wins over "amazon".
  const candidates = STORE_META.flatMap(meta => meta.aliases.map(alias => ({ meta, alias })))
    .sort((a, b) => b.alias.length - a.alias.length)
  for (const { meta, alias } of candidates) {
    if (containsAlias(haystack, alias)) return meta
  }
  return null
}

function extractEmailDomain(value) {
  const match = /@([a-z0-9.-]+\.[a-z]{2,})/i.exec(String(value || ""))
  return match ? match[1].toLowerCase().replace(/[.,;:>)\]]+$/, "") : ""
}

function metaForDomain(domain) {
  if (!domain) return null
  for (const meta of STORE_META) {
    for (const base of meta.domains) {
      if (domain === base || domain.endsWith(`.${base}`)) return meta
    }
  }
  return null
}

function cleanDisplayName(fromLine) {
  let value = String(fromLine || "").replace(/<[^>]*>/g, "").replace(/["']/g, "").trim()
  value = value.replace(/\s+/g, " ")
  if (!value || value.includes("@") || value.length < 2 || value.length > 60) return ""
  if (/^(?:no[- ]?reply|do[- ]?not[- ]?reply|notifications?|orders?|support|customer service|mail|email|hello|info|team)$/i.test(value)) return ""
  return value
}

function extractHeaderLines(text) {
  const from = []
  const subject = []
  const date = []
  for (const line of String(text || "").split("\n")) {
    const match = /^\s*(From|Subject|Date)\s*:\s*(.+)$/i.exec(line)
    if (!match) continue
    const value = match[2].trim().slice(0, 500)
    if (!value) continue
    const key = match[1].toLowerCase()
    if (key === "from") from.push(value)
    if (key === "subject") subject.push(value)
    if (key === "date") date.push(value)
  }
  return { from, subject, date }
}

function cleanStoreCandidate(value) {
  return String(value || "")
    .replace(/<[^>]*>/g, "")
    .replace(/[.,;:!?)\]]+$/, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80)
}

const GENERIC_POLICY_KEYWORDS = new Set([
  "the", "and", "for", "inc", "llc", "com", "www", "store", "stores", "shop", "shopping",
  "market", "marketplace", "online", "retail", "outlet", "official", "order", "orders",
  "return", "returns", "policy", "policies", "standard", "default", "best", "buy", "home",
  "club", "warehouse", "world", "direct", "plus", "center", "centre"
])

export function policyKeywordsFrom(policies = []) {
  const keywords = []
  const seen = new Set()
  const add = (keyword, store) => {
    const clean = String(keyword || "").trim()
    const key = normalizePolicyStoreText(clean)
    if (clean.length < 2 || !key || seen.has(key)) return
    seen.add(key)
    keywords.push({ keyword: clean, key, store })
  }
  for (const policy of Array.isArray(policies) ? policies : []) {
    const name = typeof policy === "string" ? policy : policy?.store_name
    if (!name) continue
    const base = String(name).split(/\s*[—–]\s*|\s+-\s+/)[0].trim()
    if (!base) continue
    add(base, base)
    for (const token of base.split(/\s+/)) {
      const key = normalizePolicyStoreText(token)
      if (key.length >= 3 && !GENERIC_POLICY_KEYWORDS.has(key)) add(token, base)
    }
  }
  return keywords.sort((a, b) => b.key.length - a.key.length)
}

function findPolicyKeyword(text, policies = []) {
  const keywords = policyKeywordsFrom(policies)
  if (!keywords.length) return null
  const normalizedText = normalizePolicyStoreText(text)
  if (!normalizedText) return null
  for (const entry of keywords) {
    const normalizedKeyword = normalizePolicyStoreText(entry.keyword)
    if (!normalizedKeyword) continue
    const pattern = new RegExp(`(?:^| )${escapeRegExp(normalizedKeyword).replace(/\s+/g, " +")}(?=$| )`)
    if (pattern.test(normalizedText)) return entry
  }
  return null
}

function detectStore(text, headers, policies = []) {
  // 1. Sender domain (inner forwarded sender first because forwarded headers appear later).
  for (const from of [...headers.from].reverse()) {
    const domain = extractEmailDomain(from)
    const meta = metaForDomain(domain)
    if (meta) return { store: meta.store, source: `sender domain ${domain}` }
  }
  // 2. Sender display name / From line mentioning a known store or a saved policy keyword.
  for (const from of [...headers.from].reverse()) {
    const meta = findKnownStoreInText(from)
    if (meta) return { store: meta.store, source: "sender name" }
    const policyMatch = findPolicyKeyword(from, policies)
    if (policyMatch) return { store: policyMatch.store, source: "policy keyword" }
  }
  // 3. Subject line mentioning a known store or a saved policy keyword.
  for (const subject of headers.subject) {
    const meta = findKnownStoreInText(subject)
    if (meta) return { store: meta.store, source: "subject" }
    const policyMatch = findPolicyKeyword(subject, policies)
    if (policyMatch) return { store: policyMatch.store, source: "policy keyword" }
  }
  // 3b. Seller label on order-detail pages / confirmations, e.g. "Sold by: Amazon.com".
  const soldByMatches = [...text.matchAll(/^[ \t]*(?:sold\s+by|sold\s+and\s+shipped\s+by|shipped\s+and\s+sold\s+by|ships\s+from)\s*:\s*([^\n]{2,120})$/gim)]
  for (const match of soldByMatches) {
    const meta = findKnownStoreInText(match[1])
    if (meta) return { store: meta.store, source: "order details seller" }
    const policyMatch = findPolicyKeyword(match[1], policies)
    if (policyMatch) return { store: policyMatch.store, source: "policy keyword" }
  }
  // 4. Explicit store/merchant/retailer label in the body.
  const explicit = /^[ \t]*(?:store|merchant|retailer)\s*:\s*([^\n]{2,100})$/im.exec(text)
  if (explicit) {
    const raw = cleanStoreCandidate(explicit[1])
    const meta = findKnownStoreInText(raw)
    if (meta) return { store: meta.store, source: "email text" }
    const policyMatch = findPolicyKeyword(raw, policies)
    if (policyMatch) return { store: policyMatch.store, source: "policy keyword" }
    if (raw && !/^(?:amazon|walmart|target)$/i.test(raw)) return { store: raw, source: "email text" }
  }
  // 5. "Thank you for shopping at ..." style sentences.
  const phrasePatterns = [
    /\b(?:thank\s+you|thanks)\s+for\s+(?:shopping|ordering)\s+(?:at|with|from)\s+([^\n.!?]{2,60})/i,
    /\b(?:thank\s+you|thanks)\s+for\s+choosing\s+([^\n.!?]{2,60})/i,
    /\b(?:order|purchase)\s+from\s+([^\n.!?]{2,60})/i
  ]
  for (const pattern of phrasePatterns) {
    const match = pattern.exec(text)
    if (!match) continue
    const raw = cleanStoreCandidate(match[1])
    const meta = findKnownStoreInText(raw)
    if (meta) return { store: meta.store, source: "email text" }
    const policyMatch = findPolicyKeyword(raw, policies)
    if (policyMatch) return { store: policyMatch.store, source: "policy keyword" }
    if (raw && !/^(?:us|our store|the store|your store)$/i.test(raw)) return { store: raw, source: "email text" }
  }
  // 6. Saved store-policy keywords anywhere in the order text.
  const policyMatch = findPolicyKeyword(text, policies)
  if (policyMatch) return { store: policyMatch.store, source: "policy keyword" }
  // 7. Sender display name as a last resort for unknown merchants.
  for (const from of [...headers.from].reverse()) {
    const display = cleanDisplayName(from)
    if (display) return { store: display, source: "sender display name" }
  }
  return { store: "", source: "" }
}

function detectMarketplace(text, store) {
  let seller = ""
  const sellerPattern = /^[ \t]*(?:sold\s+by|sold\s+and\s+shipped\s+by|shipped\s+and\s+sold\s+by)\s*:\s*([^\n]{2,120})$/gim
  const matches = [...text.matchAll(sellerPattern)]
  if (matches.length) seller = cleanStoreCandidate(matches[0][1])
  const storeKey = normalizePolicyStoreText(store)
  let marketplace = false

  if (store === "Target" && /\btarget\s*plus\b/i.test(text)) {
    marketplace = true
    if (!seller) seller = "Target Plus Partner"
  } else if (store === "Amazon") {
    if (seller && !/\bamazon(?:\.com)?\b/i.test(seller)) marketplace = true
  } else if (seller && storeKey) {
    const sellerKey = normalizePolicyStoreText(seller)
    const sellerIsStore = sellerKey === storeKey || sellerKey.startsWith(`${storeKey} `) || sellerKey.includes(storeKey)
    if (!sellerIsStore) marketplace = true
  }

  if (store === "Walmart" && /\bwalmart\s+marketplace\b/i.test(text) && seller && !sellerKeyMatchesStore(seller, storeKey)) {
    marketplace = true
  }
  return { seller, marketplace }
}

function sellerKeyMatchesStore(seller, storeKey) {
  return normalizePolicyStoreText(seller).includes(storeKey)
}

function pad2(value) {
  return String(value).padStart(2, "0")
}

function isoDate(year, month, day) {
  const y = Number(year)
  const m = Number(month)
  const d = Number(day)
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return ""
  if (m < 1 || m > 12 || d < 1 || d > 31) return ""
  const date = new Date(Date.UTC(y, m - 1, d))
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return ""
  return `${y}-${pad2(m)}-${pad2(d)}`
}

export function findDateHits(text) {
  const source = String(text || "")
  const hits = []
  const monthToken = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember|t)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)"
  const monthFirst = new RegExp(`\\b${monthToken}\\.?\\s*,?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})\\b`, "gi")
  const dayFirst = new RegExp(`\\b(\\d{1,2})\\s+${monthToken}\\.?,?\\s+(\\d{4})\\b`, "gi")
  const isoPattern = /\b(\d{4})-(\d{2})-(\d{2})\b/g
  const slashPattern = /\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/g

  let match
  while ((match = monthFirst.exec(source))) {
    const date = isoDate(match[3], MONTHS[match[1].slice(0, 3).toLowerCase()], match[2])
    hits.push({ date, raw: match[0], index: match.index, invalid: !date })
  }
  while ((match = dayFirst.exec(source))) {
    const date = isoDate(match[3], MONTHS[match[2].slice(0, 3).toLowerCase()], match[1])
    hits.push({ date, raw: match[0], index: match.index, invalid: !date })
  }
  while ((match = isoPattern.exec(source))) {
    const date = isoDate(match[1], match[2], match[3])
    hits.push({ date, raw: match[0], index: match.index, invalid: !date })
  }
  while ((match = slashPattern.exec(source))) {
    const monthFirstDate = isoDate(match[3], match[1], match[2])
    const dayFirstDate = isoDate(match[3], match[2], match[1])
    if (monthFirstDate && dayFirstDate && monthFirstDate !== dayFirstDate) {
      hits.push({ date: "", raw: match[0], index: match.index, ambiguous: { first: Number(match[1]), second: Number(match[2]), year: Number(match[3]) } })
    } else {
      const date = monthFirstDate || dayFirstDate
      hits.push({ date, raw: match[0], index: match.index, invalid: !date })
    }
  }
  return hits.sort((a, b) => a.index - b.index)
}

const PURCHASE_LABEL = /\b(?:order\s*date|purchase\s*date|date\s+of\s+purchase|transaction\s+date|sale\s+date|order\s+(?:was\s+)?placed(?:\s+on)?|was\s+placed\s+on|placed(?:\s+on)?|purchased(?:\s+on)?|ordered(?:\s+on)?|date\s+ordered)\s*[:=\-–—]?\s*$/i

function hasPurchasePrefix(text, index) {
  const before = text.slice(Math.max(0, index - 180), index)
  return PURCHASE_LABEL.test(before)
}

function monthName(month) {
  return ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"][month - 1]
}

export function extractPurchaseDate(text) {
  const source = String(text || "")
  const hits = findDateHits(source)
  const explicit = hits.filter(hit => hasPurchasePrefix(source, hit.index))

  if (explicit.length) {
    const hit = explicit[0]
    if (hit.ambiguous) {
      const { first, second, year } = hit.ambiguous
      return {
        date: "",
        warning: `Purchase date ${hit.raw} is ambiguous (${monthName(second)} ${first}, ${year} or ${monthName(first)} ${second}, ${year}). Choose the correct date before saving.`
      }
    }
    if (hit.invalid || !hit.date) {
      return { date: "", warning: `Could not read the purchase date near "${hit.raw}". Enter it manually.` }
    }
    return { date: hit.date, warning: "" }
  }

  return {
    date: "",
    warning: "No clearly labeled purchase or order date was found. Enter the date from your order or receipt."
  }
}

function moneyNumber(raw) {
  const value = Number(String(raw).replace(/,/g, ""))
  return Number.isFinite(value) && value >= 0 ? value : null
}

function isNonUsd(text) {
  return /(?:€|£|¥|₹|C\$|CA\$|A\$|\b(?:EUR|GBP|CAD|AUD|JPY|INR)\b)/i.test(String(text || ""))
}

function parsePriceOnlyLine(line) {
  const cleaned = String(line || "").trim().replace(/^price\s*:\s*/i, "")
  if (!cleaned || isNonUsd(cleaned)) return null
  const match = /^(?:\$\s*([\d,]+(?:\.\d{2})?)|USD\s*([\d,]+(?:\.\d{2})?)|([\d,]+\.\d{2})\s*USD|([\d,]+\.\d{2}))(?:\s+(each))?$/i.exec(cleaned)
  if (!match) return null
  const amount = moneyNumber(match[1] || match[2] || match[3] || match[4])
  if (amount === null) return null
  return { amount, each: Boolean(match[5]) }
}

function parsePriceToken(text) {
  const raw = String(text || "").trim()
  if (!raw || isNonUsd(raw)) return null
  const each = /\beach\b/i.test(raw)
  const match = /(?:\$\s*([\d,]+(?:\.\d{2})?)|([\d,]+\.\d{2})\s*USD|USD\s*([\d,]+(?:\.\d{2})?)|([\d,]+\.\d{2}))/i.exec(raw)
  if (!match) return null
  const amount = moneyNumber(match[1] || match[2] || match[3] || match[4])
  if (amount === null) return null
  return { amount, each }
}

function parseQuantityLine(line) {
  const match = /^(?:qty|quantity)\s*[:=]?\s*(\d+)$/i.exec(String(line || "").trim())
  return match ? Number(match[1]) : null
}

const NOISE_LINE = /^(?:items shipped|items? in (?:this|your) order|items? found|item\(s\)\s*subtotal|order summary|order details|your order|shipment|package|delivered|arriving|order\s*#|order number|order date|purchase date|order placed|placed|sold by|sold and shipped by|shipped and sold by|ships from|track|view|manage|need help|customer service|help|returns?|warranty|payment|ship to|shipping address|billing address|subtotal|order subtotal|item subtotal|shipping & handling|shipping and handling|shipping|free shipping|subscribe & save|total before tax|estimated tax|estimated delivery|delivery|delivery estimate|tax|sales tax|discount|promotion|promo code|coupon|gift card|gift wrap|total|order total|grand total|amount paid|amount charged|balance|paid|thanks|thank you|questions|unsubscribe|privacy|terms|price|qty|quantity|auto-delivered|driver tip|delivery tip|courier tip|rider tip|tip|gratuity|delivery fee|service fee|bag fee|small order fee|priority fee|regulatory fee|membership fee|platform fee|convenience fee|booking fee|processing fee|transaction fee|restaurant fee|pickup fee|courier fee|dashpass fee|airport fee|fuel fee|energy fee|environmental fee|recovery fee|bottle fee|container fee|order fee|handling fee|packing fee|packaging fee|shipping fee|fees?|surcharge|adjustment|edit|add|remove|change|update|from|to|subject|date|sent|reply-to)\b/i

function isNoiseLine(line) {
  const value = String(line || "").trim()
  if (!value) return true
  if (/^(?:item|items)$/i.test(value)) return true
  if (value.length > 240) return true
  if (/^(?:https?:\/\/|www\.)/i.test(value)) return true
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return true
  if (/^[()+\-\d\s.]{7,}$/.test(value)) return true
  if (/^[\s|•·\-–—_=*#.,]+$/.test(value)) return true
  if (NOISE_LINE.test(value)) return true
  if (/^(?:price|qty|quantity)\s*[:=]/i.test(value)) return true
  if (findDateHits(value).length && value.replace(/[A-Za-z0-9,.\s]/g, "").length === 0 && value.split(/\s+/).length <= 6) return true
  return false
}

function cleanItemName(value) {
  return String(value || "")
    .replace(/^(?:be sure to chill any perishables|keep refrigerated|refrigerate after opening)\.\s+/i, "")
    .replace(/^[*•▪◦·\-–]\s*/, "")
    .replace(/\s+/g, " ")
    .replace(/\s+[—–·•▪◦-]\s*$/, "")
    .trim()
    .slice(0, 255)
}

function validItemName(value) {
  const name = cleanItemName(value)
  if (name.length < 2 || name.length > 240) return false
  if (name.endsWith(":")) return false
  if (/^(?:qty|quantity|price|total|subtotal|shipping|tax|discount|order|item|items)$/i.test(name)) return false
  if (/^(?:items?\s+(?:shipped|subtotal|found|in\b)|item\(s\)|order\s*(?:#|number|date|total|summary|details))/i.test(name)) return false
  if (/\b(?:subtotal|grand total|order total|total before tax|estimated tax|shipping & handling|subscribe & save)\b/i.test(name)) return false
  if (/^(?:edit|add|remove|delete|change|update|view|more|options?)$/i.test(name)) return false
  if (/:\s*(?:edit|add|remove|delete|change|update|view|more|options?)$/i.test(name)) return false
  if (/^(?:add\s+|edit\s+)?(?:driver\s+|courier\s+|rider\s+|delivery\s+)?tips?\b/i.test(name)) return false
  if (/^(?:driver|courier|rider|delivery|restaurant|pickup|service)\s+gratuity\b/i.test(name)) return false
  if (/^(?:delivery|service|bag|small\s+order|priority|regulatory|membership|platform|convenience|booking|processing|transaction|restaurant|pickup|courier|dashpass|airport|fuel|energy|environmental|recovery|bottle|container|order|handling|packing|packaging|shipping)\s+(?:fees?|charges?|surcharge)\b/i.test(name)) return false
  if (/^(?:sales\s+tax|estimated\s+tax|tax|taxes|gratuity|surcharge|fees?|discount|coupon|promo|promotion|credits?)\b/i.test(name)) return false
  if (/^[\d\s.,$€£¥₹-]+$/.test(name)) return false
  if (/(?:https?:\/\/|www\.)/i.test(name)) return false
  if (/^[\w.+-]+@[\w.-]+$/.test(name)) return false
  return true
}

function parseInlineItem(line) {
  const value = String(line || "").trim()

  // Item Name    Qty: 1    $12.99
  let match = /^(.+?)\s+(?:qty|quantity)\s*[:=]?\s*(\d+)\s+(.+)$/i.exec(value)
  if (match && validItemName(match[1])) {
    const price = parsePriceToken(match[3])
    if (price) {
      return { name: cleanItemName(match[1]), quantity: Number(match[2]), price: price.amount, priceSource: price.each ? "each" : "line" }
    }
  }

  // 1 x Item Name — $12.99
  match = /^(\d+)\s*[x×]\s+(.+?)\s+(?:(?:—|–|-)\s+)?(\$\s*[\d,]+(?:\.\d{2})?|[\d,]+\.\d{2}\s*USD|[\d,]+\.\d{2})(?:\s+(each))?$/i.exec(value)
  if (match && validItemName(match[2])) {
    const price = parsePriceToken(match[3])
    if (price) {
      return { name: cleanItemName(match[2]), quantity: Number(match[1]), price: price.amount, priceSource: (match[4] || price.each) ? "each" : "line" }
    }
  }

  // Marketplace card line: Item Name · $12.99, optionally with a quantity badge glued to the name.
  match = /^(.+?)\s*[·•▪◦]\s*(\$\s*[\d,]+(?:\.\d{2})?|[\d,]+\.\d{2}\s*USD|[\d,]+\.\d{2})(?:\s+(each))?$/i.exec(value)
  if (match && validItemName(match[1])) {
    let namePart = match[1].trim()
    let quantity = null
    const glued = /^(.*[^\d\s])(\d{1,2})$/.exec(namePart)
    if (glued) {
      const withoutQuantity = glued[1].trim()
      if (validItemName(withoutQuantity)) {
        namePart = withoutQuantity
        quantity = Number(glued[2])
      }
    }
    const price = parsePriceToken(match[2])
    if (price) {
      return { name: cleanItemName(namePart), quantity, price: price.amount, priceSource: (match[3] || price.each) ? "each" : "line" }
    }
  }

  // Item Name — $12.99  or  Item Name  $12.99 (two or more spaces)
  match = /^(.+?)\s+(?:[—–-]\s+)?(\$\s*[\d,]+(?:\.\d{2})?|[\d,]+\.\d{2}\s*USD|[\d,]+\.\d{2})(?:\s+(each))?$/i.exec(value)
  if (match && validItemName(match[1])) {
    const hasSeparator = /[—–-]\s+$/.test(value.slice(0, value.length - match[2].length)) || /\s{2,}$/.test(value.slice(0, value.length - match[2].length))
    if (hasSeparator) {
      const price = parsePriceToken(match[2])
      if (price) {
        return { name: cleanItemName(match[1]), quantity: null, price: price.amount, priceSource: (match[3] || price.each) ? "each" : "line" }
      }
    }
  }

  // Item Name $12.99 (single space, explicit dollar sign, no promotional labels)
  match = /^(.+?)\s+(\$\s*[\d,]+(?:\.\d{2})?)(?:\s+(each))?$/i.exec(value)
  if (match && validItemName(match[1])) {
    const candidateName = cleanItemName(match[1])
    const promotional = /^(?:you\b|save\b|saved\b)/i.test(candidateName) ||
      /\b(?:saved?|off|discount|coupon|credit|gift card|shipping|tax|total|subtotal|estimated|delivery|arriving)\b/i.test(candidateName)
    if (!promotional) {
      const price = parsePriceToken(match[2])
      if (price) {
        return { name: candidateName, quantity: null, price: price.amount, priceSource: (match[3] || price.each) ? "each" : "line" }
      }
    }
  }

  return null
}

function nextNonEmptyLines(lines, start, limit = 3) {
  const found = []
  for (let index = start; index < lines.length && found.length < limit; index += 1) {
    const value = lines[index].trim()
    if (value) found.push({ index, line: value })
  }
  return found
}

function extractOrderPageItems(text) {
  const lines = String(text || "").split("\n")
  const results = []
  let candidate = ""
  let pendingQty = null
  const summaryLine = /^(?:order summary|item\(s\)\s*subtotal|item\s*subtotal|shipping\s*&\s*handling|shipping and handling|subscribe\s*&\s*save|total before tax|estimated tax|grand total|order total|payment method|ship to|view invoice|order details|your account)/i
  const metadataLine = /^(?:sold by|sold and shipped by|shipped and sold by|ships from|return window|delivered|arriving|shipped on|qty|quantity|auto-delivered|auto delivered|color|size|style|condition|gift\s*:|add a protection plan|buy it again|track package|view your|write a product review|product review|out of stock)/i

  for (const raw of lines) {
    const value = raw.trim()
    if (!value) continue
    const qty = parseQuantityLine(value)
    if (qty !== null) {
      if (candidate) pendingQty = qty
      continue
    }
    const price = parsePriceOnlyLine(value)
    if (price) {
      if (candidate) {
        results.push({
          name: candidate,
          quantity: pendingQty,
          price: price.amount,
          priceSource: price.each ? "each" : "line"
        })
        candidate = ""
        pendingQty = null
      }
      continue
    }
    if (summaryLine.test(value)) {
      candidate = ""
      pendingQty = null
      continue
    }
    if (metadataLine.test(value) || isNoiseLine(value)) continue
    if (!validItemName(value)) continue
    const name = cleanItemName(value)
    const normalized = normalizePolicyStoreText(name)
    if (!candidate) {
      candidate = name
    } else {
      const existing = normalizePolicyStoreText(candidate)
      if (existing !== normalized && !normalized.includes(existing) && !existing.includes(normalized)) {
        candidate = `${candidate} ${name}`
      }
    }
  }
  return results
}

function extractOrderScope(text) {
  const source = String(text || "")
  const lines = source.split("\n")
  const isOrderPage = /Your Account.*Your Orders/i.test(source) ||
    (/\bOrder Details\b/i.test(source) && /\bOrder Summary\b/i.test(source) && /\bSold by\s*:/i.test(source))
  if (!isOrderPage) return source

  let start = lines.findIndex(line => /Order Details/i.test(line) && /Your Account|Your Orders|^\s*Order Details\s*$/i.test(line))
  if (start < 0) start = lines.findIndex(line => /^\s*Order Details\s*$/i.test(line))
  if (start < 0) start = lines.findIndex(line => /^\s*Order placed\b/i.test(line))
  if (start < 0) return source

  const endPatterns = [
    /^\s*Pick up where you left off/i,
    /^\s*Your recently viewed items/i,
    /^\s*Sponsored\b/i,
    /^\s*Back to top\s*$/i,
    /^\s*Customer Service\s*$/i,
    /^\s*©/i,
    /^\s*Inspired by your (?:browsing|shopping)/i
  ]
  let end = lines.length
  for (let index = start + 1; index < lines.length; index += 1) {
    if (endPatterns.some(pattern => pattern.test(lines[index].trim()))) {
      end = index
      break
    }
  }
  return lines.slice(start, end).join("\n")
}

function truncateFooter(text) {
  const lines = String(text || "").split("\n")
  const index = lines.findIndex(line => /^(?:you received this email|this email was sent to|unsubscribe\b|©\s*\d{4}|need help\?|questions\?|was this email helpful|customer service\s*:)/i.test(line.trim()))
  if (index > 0) return lines.slice(0, index).join("\n")
  return text
}

function extractItems(text) {
  const lines = String(text || "").split("\n")
  const items = []
  const warnings = []
  const seenNames = new Set()
  const consumed = new Set()
  let currencyWarned = false

  const addItem = item => {
    if (!item || !validItemName(item.name)) return false
    const name = cleanItemName(item.name)
    const key = normalizePolicyStoreText(name)
    if (!key || seenNames.has(key)) return false
    seenNames.add(key)
    const warning = item.quantity && item.quantity > 1
      ? `Quantity ${item.quantity} for "${name}" — verify whether the price is the unit or line total.`
      : ""
    if (warning) warnings.push(warning)
    items.push({
      name,
      quantity: item.quantity || null,
      price: item.price ?? null,
      priceSource: item.priceSource || (item.price != null ? "line" : ""),
      warning
    })
    return true
  }

  for (let index = 0; index < lines.length; index += 1) {
    if (consumed.has(index)) continue
    const line = lines[index].trim()
    if (!line) continue

    if (!currencyWarned && isNonUsd(line) && /\d/.test(line)) {
      currencyWarned = true
      warnings.push("Non-USD currency detected. Enter the price manually in USD.")
    }

    // Amazon-style bullet block:
    // * Item Name
    // Quantity: 2
    // 35.99 USD
    if (/^[*•▪◦·]\s+/.test(line)) {
      const candidateName = cleanItemName(line)
      if (validItemName(candidateName)) {
        let quantity = null
        let price = null
        let sawPriceLike = false
        let endIndex = index
        const lookahead = nextNonEmptyLines(lines, index + 1, 5)
        for (const entry of lookahead) {
          const qty = parseQuantityLine(entry.line)
          if (qty !== null && quantity === null) {
            quantity = qty
            endIndex = entry.index
            continue
          }
          const parsedPrice = parsePriceOnlyLine(entry.line)
          if (parsedPrice && price === null) {
            price = parsedPrice
            endIndex = entry.index
            break
          }
          if (quantity !== null && /(?:[€£¥₹]|\d+\.\d{2})/.test(entry.line)) {
            sawPriceLike = true
            endIndex = entry.index
            break
          }
          if (quantity !== null || price !== null) break
        }
        if (price !== null || (quantity !== null && sawPriceLike)) {
          consumed.add(index)
          for (let i = index + 1; i <= endIndex; i += 1) consumed.add(i)
          addItem({
            name: candidateName,
            quantity,
            price: price ? price.amount : null,
            priceSource: price ? (price.each ? "each" : "line") : ""
          })
          index = endIndex
          continue
        }
      }
    }

    const inline = parseInlineItem(line)
    if (inline) {
      addItem(inline)
      continue
    }

    if (parsePriceOnlyLine(line) || parseQuantityLine(line) !== null || isNoiseLine(line)) continue

    // Multi-line item block:
    // Item Name
    // Quantity: 1
    // $12.99
    const lookahead = nextNonEmptyLines(lines, index + 1, 3)
    if (!lookahead.length) continue
    const [first, second, third] = lookahead

    if (first && parseQuantityLine(first.line) !== null) {
      const quantity = parseQuantityLine(first.line)
      const price = second ? parsePriceOnlyLine(second.line) : null
      if (price && addItem({ name: line, quantity, price: price.amount, priceSource: price.each ? "each" : "line" })) {
        consumed.add(index)
        for (let i = index + 1; i <= second.index; i += 1) consumed.add(i)
        index = second.index
        continue
      }
    }

    if (first) {
      const price = parsePriceOnlyLine(first.line)
      if (price) {
        let quantity = null
        let endIndex = first.index
        if (second) {
          const qty = parseQuantityLine(second.line)
          if (qty !== null) {
            quantity = qty
            endIndex = second.index
          }
        }
        // Avoid treating stray footer/heading text followed by a price as an item.
        if (!/\b(?:shipping|delivery|tax|subtotal|discount|total)\b/i.test(line) &&
            addItem({ name: line, quantity, price: price.amount, priceSource: price.each ? "each" : "line" })) {
          consumed.add(index)
          for (let i = index + 1; i <= endIndex; i += 1) consumed.add(i)
          index = endIndex
          continue
        }
      }
    }

    // Wrapped product name followed by Quantity and price.
    if (first && !isNoiseLine(first.line) && parseQuantityLine(first.line) === null && !parsePriceOnlyLine(first.line) &&
        second && parseQuantityLine(second.line) !== null && third && parsePriceOnlyLine(third.line)) {
      const price = parsePriceOnlyLine(third.line)
      if (addItem({ name: `${line} ${first.line}`, quantity: parseQuantityLine(second.line), price: price.amount, priceSource: price.each ? "each" : "line" })) {
        consumed.add(index)
        for (let i = index + 1; i <= third.index; i += 1) consumed.add(i)
        index = third.index
        continue
      }
    }
  }

  if (/\bOrder Summary\b/i.test(text) && /\bSold by\s*:/i.test(text)) {
    extractOrderPageItems(text).forEach(item => addItem(item))
  }

  if (!items.length) {
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index].trim()
      if (!line) continue
      const inlineLabel = /^(?:item|items)\s*:\s*(.+)$/i.exec(line)
      if (inlineLabel && validItemName(inlineLabel[1])) {
        addItem({ name: inlineLabel[1], quantity: null, price: null, priceSource: "" })
        break
      }
      if (!isNoiseLine(line) && validItemName(line) && parseQuantityLine(line) === null && !parsePriceOnlyLine(line)) {
        const next = nextNonEmptyLines(lines, index + 1, 1)[0]
        if (next && /^(?:order\s+total|grand\s+total|subtotal|total|shipping|tax)\b/i.test(next.line)) {
          addItem({ name: line, quantity: null, price: null, priceSource: "" })
          break
        }
      }
    }
  }

  return { items, warnings }
}

function extractOrderTotal(text) {
  const source = String(text || "")
  const priceCapture = "(?:\\$[ \\t]*[\\d,]+(?:\\.\\d{2})?|[\\d,]+\\.\\d{2}[ \\t]*USD|[\\d,]+\\.\\d{2})"
  const priority = new RegExp(`\\b(?:grand\\s+total|order\\s+total|total\\s+charged|total\\s+paid|amount\\s+paid|amount\\s+charged)\\b[^\\d]{0,24}(${priceCapture})`, "i")
  const generic = new RegExp(`(?:^|\\n)[ \\t]*total\\b(?!\\s+(?:before|excluding|estimated))[^\\d]{0,16}(${priceCapture})`, "i")
  const match = priority.exec(source) || generic.exec(source)
  let amount = null
  let currencyWarning = false
  if (match) {
    if (isNonUsd(match[0])) {
      currencyWarning = true
    } else {
      const parsed = parsePriceToken(match[1])
      if (parsed) amount = parsed.amount
    }
  }
  if (!amount && /(?:^|\n)[ \t]*(?:grand\s+total|order\s+total|total)\b[^\n]*(?:€|£|¥|₹|\b(?:EUR|GBP|CAD|AUD|JPY|INR)\b)/i.test(source)) {
    currencyWarning = true
  }
  return { amount, currencyWarning }
}

function extractOrderNumber(text) {
  const source = String(text || "")
  const patterns = [
    /\border\s*(?:#|number\b|no\.?\b|id\b)\s*:?\s*#?\s*([A-Z0-9][A-Z0-9-]{2,})\b/i,
    /\byour\s+order\s+number\s+is\s+([A-Z0-9][A-Z0-9-]{2,})\b/i
  ]
  for (const pattern of patterns) {
    const match = pattern.exec(source)
    if (!match) continue
    const candidate = match[1]
    if (/\d/.test(candidate) && !/^(?:pending|cancelled|confirmed|number)$/i.test(candidate)) return candidate
  }
  return ""
}

function templateById(id) {
  const template = POLICY_TEMPLATES.find(candidate => candidate.id === id)
  return template ? { ...template, label: `${template.store_name} (${template.window_days} days)` } : null
}

export function suggestPolicyTemplate(parsed) {
  const store = parsed?.store || ""
  const base = normalizePolicyStoreText(store).replace(/^the\s+/, "")
  const map = {
    "amazon": "amazon-standard",
    "walmart": "walmart-standard",
    "target": "target-standard",
    "best buy": "bestbuy-standard",
    "costco": "costco-standard",
    "home depot": "homedepot-standard",
    "lowe s": "lowes-standard",
    "nike": "nike-standard",
    "apple": "apple-standard",
    "ikea": "ikea-standard",
    "sephora": "sephora-standard",
    "zara": "zara-standard",
    "wayfair": "wayfair-standard"
  }
  return templateById(map[base] || "")
}

function normalizeStoreForMatch(value) {
  return normalizePolicyStoreText(value).replace(/^the\s+/, "")
}

export function matchPolicies(parsed, policies = []) {
  const safePolicies = Array.isArray(policies) ? policies : []
  const base = normalizeStoreForMatch(parsed?.store || "")
  const suggestion = suggestPolicyTemplate(parsed)
  if (!base) {
    return { selected: null, candidates: [], suggestedTemplate: suggestion || null }
  }

  const suggestionKeys = suggestion
    ? [suggestion.store_name, ...(suggestion.aliases || [])].map(normalizeStoreForMatch)
    : []
  const scored = safePolicies
    .map(policy => {
      const name = normalizeStoreForMatch(policy.store_name)
      const sameStore = name === base || name.startsWith(`${base} `)
      if (!sameStore) return null
      let score = 0
      if (suggestion) {
        if (suggestionKeys.includes(name)) {
          score = Number(policy.window_days) === Number(suggestion.window_days) ? 105 : 100
        } else if (name === base && Number(policy.window_days) === Number(suggestion.window_days)) {
          score = 40
        } else if (name === base) {
          score = 15
        } else if (suggestion.variant && name.includes(normalizePolicyStoreText(suggestion.variant)) && Number(policy.window_days) === Number(suggestion.window_days)) {
          score = 50
        } else {
          score = 5
        }
      } else {
        score = name === base ? 20 : 5
      }
      return { policy, score }
    })
    .filter(Boolean)
    .sort((a, b) => b.score - a.score)

  if (!scored.length) {
    return { selected: null, candidates: [], suggestedTemplate: suggestion || null }
  }

  let selected = null
  if (suggestion) {
    const topScore = scored[0].score
    const topMatches = scored.filter(entry => entry.score === topScore)
    if (topScore >= 40 && topMatches.length === 1) selected = topMatches[0].policy
  } else if (scored.length === 1) {
    selected = scored[0].policy
  }

  return {
    selected,
    candidates: selected ? [] : scored.map(entry => entry.policy),
    suggestedTemplate: suggestion || null
  }
}

export function parseOrderEmail(rawText, options = {}) {
  const normalized = normalizeEmailText(rawText)
  const footerTrimmed = truncateFooter(normalized)
  const headers = extractHeaderLines(footerTrimmed)
  const text = extractOrderScope(footerTrimmed)
  const policies = Array.isArray(options) ? options : (options?.policies || [])
  const detectedStore = detectStore(text, headers, policies)
  const store = detectedStore.store
  const marketplaceInfo = detectMarketplace(text, store)
  const dateResult = extractPurchaseDate(text)
  const itemResult = extractItems(text)
  const totalResult = extractOrderTotal(text)
  const orderNumber = extractOrderNumber(text)

  const warnings = []
  if (!store) warnings.push("We could not identify the store from the sender or email text. Choose or create a store policy manually.")
  if (marketplaceInfo.marketplace) {
    const seller = marketplaceInfo.seller || "a third-party seller"
    warnings.push(`${store} item appears to be sold by ${seller}. Return windows may differ; verify with your order.`)
  }
  if (dateResult.warning) warnings.push(dateResult.warning)
  if (!itemResult.items.length) warnings.push("No items were found. Enter the item name and price manually.")
  warnings.push(...itemResult.warnings)
  if (totalResult.currencyWarning) warnings.push("Non-USD currency detected for the order total. Enter the price manually in USD.")

  const items = itemResult.items.slice()
  if (items.length === 1 && items[0].price === null && totalResult.amount !== null) {
    items[0].price = totalResult.amount
    items[0].priceSource = "order_total"
    items[0].warning = "Price taken from the order total — verify it matches the item."
    warnings.push(items[0].warning)
  }
  items.forEach(item => {
    if (item.price === null) warnings.push(`No price was found for "${item.name}". Enter it manually.`)
  })

  return {
    store,
    storeSource: detectedStore.source,
    seller: marketplaceInfo.seller || "",
    marketplace: marketplaceInfo.marketplace,
    subject: headers.subject.join(" | "),
    from: [...headers.from].reverse()[0] || "",
    orderNumber,
    purchaseDate: dateResult.date,
    dateWarning: dateResult.warning || "",
    orderTotal: totalResult.amount,
    items,
    warnings
  }
}

function formatCurrency(amount) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(Number(amount))
}

function pluralizeDays(days) {
  return `${days} ${Number(days) === 1 ? "day" : "days"}`
}

export const GLINER_FALLBACK_LABELS = [
  "store",
  "merchant",
  "retailer",
  "company",
  "order date",
  "purchase date",
  "date",
  "product",
  "item",
  "item name",
  "item price",
  "price",
  "order total",
  "total",
  "order number"
]
export const GLINER_FALLBACK_THRESHOLD = 0.35

// The rules parser stays primary. The local model is only a fallback when a
// core field is still missing from the parsed result.
export function needsGlinerFallback(parsed) {
  if (!parsed) return true
  const hasStore = Boolean(String(parsed.store || "").trim())
  const hasDate = Boolean(parsed.purchaseDate)
  const items = Array.isArray(parsed.items) ? parsed.items : []
  const hasItem = items.some(item => item && validItemName(item.name || ""))
  const total = parsed.orderTotal
  const hasTotal = total !== null && total !== undefined && Number.isFinite(Number(total))
  return !hasStore || !hasDate || !hasItem || !hasTotal
}

function locatableSpans(spans, source) {
  const text = String(source ?? "")
  return (Array.isArray(spans) ? spans : [])
    .filter(span => {
      if (!span || typeof span.text !== "string") return false
      const start = Number(span.start)
      const end = Number(span.end)
      if (!Number.isInteger(start) || !Number.isInteger(end)) return false
      if (start < 0 || end <= start || end > text.length) return false
      if (text.slice(start, end) !== span.text) return false
      if (!Number.isFinite(Number(span.score))) return false
      return span.text.trim().length > 0
    })
    .map(span => ({
      ...span,
      label: normalizePolicyStoreText(span.label),
      start: Number(span.start),
      end: Number(span.end),
      score: Number(span.score)
    }))
}

// Merge only validated, source-locatable model spans into fields that are still
// missing. Every span must match source.slice(start, end) exactly.
export function applyGlinerFallback(parsed, spans, source, options = {}) {
  const base = parsed && typeof parsed === "object" ? parsed : {}
  const updated = {
    ...base,
    items: Array.isArray(base.items) ? base.items.map(item => ({ ...item })) : [],
    warnings: Array.isArray(base.warnings) ? base.warnings.slice() : []
  }
  const oldDateWarning = String(base.dateWarning || "")
  const filledFields = []
  const text = String(source ?? "")
  const validSpans = locatableSpans(spans, text)
  const labelSet = (...names) => new Set(names.map(name => normalizePolicyStoreText(name)))
  const byScore = list => list.slice().sort((a, b) => b.score - a.score || a.start - b.start || a.end - b.end)

  const lineFor = span => {
    const lineStart = text.lastIndexOf("\n", Math.max(0, span.start - 1)) + 1
    const lineEndIndex = text.indexOf("\n", span.end)
    return text.slice(lineStart, lineEndIndex < 0 ? text.length : lineEndIndex)
  }

  const storeLabels = labelSet("store", "merchant", "retailer", "company", "store name", "merchant name")
  if (!String(updated.store || "").trim() && !options.skipStore) {
    const candidates = byScore(validSpans.filter(span => storeLabels.has(span.label)))
    for (const span of candidates) {
      const line = lineFor(span)
      // Ignore store-like brand words inside product/price lines.
      if (/[·•▪◦]\s*\$\s*[\d,]+/.test(line) || /\|\s*[^|\n]*\$/.test(line)) continue
      const cleaned = cleanStoreCandidate(span.text.replace(/\s+/g, " ").trim())
      if (!cleaned || cleaned.length < 2 || cleaned.length > 80) continue
      if (/@|https?:|www\./i.test(cleaned)) continue
      if (/^(?:your|our|my|the)?\s*(?:order|store|shop|account|email|receipt|purchase|package|delivery|thank you)\b/i.test(cleaned)) continue
      if (/^[\d\s.,$€£¥₹-]+$/.test(cleaned)) continue
      if (/\b(?:news|savings|sale|deals?|offers?|promo|coupon|shipping|returns?|policy|welcome|seasonal|marketing)\b/i.test(cleaned)) continue
      const meta = findKnownStoreInText(cleaned)
      const explicitLine = /^(?:\s*(?:from|store|merchant|retailer|seller|sold by|sold and shipped by|shipped and sold by)\b\s*[:=-])/i.test(line)
      if (!meta && !explicitLine && span.score < 0.52) continue
      updated.store = meta ? meta.store : cleaned
      updated.storeSource = "local fallback model"
      filledFields.push("store")
      break
    }
  }

  const datePriority = new Map([
    [normalizePolicyStoreText("order date"), 0],
    [normalizePolicyStoreText("purchase date"), 0],
    [normalizePolicyStoreText("date"), 1]
  ])
  if (!updated.purchaseDate && !options.skipDate) {
    const candidates = validSpans
      .filter(span => datePriority.has(span.label))
      .sort((a, b) => (datePriority.get(a.label) - datePriority.get(b.label)) || b.score - a.score || a.start - b.start)
    for (const span of candidates) {
      const line = lineFor(span)
      if (/\b(?:deliver(?:y|ed|ing)?|arriv(?:e|es|ing|al)|ship(?:ped|ping)?|return(?:s| by)?|expir(?:e|es|ed|ing)|estimated|preorder|reminder|due)\b/i.test(line) &&
          !/\b(?:order date|purchase date|order placed|placed|ordered|bought|purchased)\b/i.test(line)) {
        continue
      }
      const result = extractPurchaseDate(`order date: ${span.text}`)
      if (!result.date || result.warning) continue
      updated.purchaseDate = result.date
      updated.dateWarning = ""
      filledFields.push("purchase date")
      break
    }
  }

  const totalLabels = labelSet("order total", "grand total", "total", "total paid", "total charged", "amount paid")
  const hadTotal = updated.orderTotal !== null && updated.orderTotal !== undefined && Number.isFinite(Number(updated.orderTotal))
  if (!hadTotal && !options.skipTotal) {
    const candidates = byScore(validSpans.filter(span => totalLabels.has(span.label)))
    for (const span of candidates) {
      const line = lineFor(span)
      if (/\b(?:sub\s*total|before\s+tax|savings|discount|coupon|shipping|handling|estimated|estimate|tax)\b/i.test(line)) continue
      if (!/\b(?:order\s+total|grand\s+total|total(?:\s+(?:paid|charged|due))?|amount\s+(?:paid|charged|due)|balance\s+due)\b/i.test(line)) continue
      const price = parsePriceToken(span.text)
      if (!price) continue
      updated.orderTotal = price.amount
      filledFields.push("order total")
      break
    }
  }

  const itemPriceLabelsForTotal = labelSet("item price", "price", "unit price")
  if ((updated.orderTotal === null || updated.orderTotal === undefined) && !options.skipTotal) {
    const candidates = byScore(validSpans.filter(span => itemPriceLabelsForTotal.has(span.label)))
    for (const span of candidates) {
      const line = lineFor(span)
      if (!/\b(?:you\s+paid|paid|charged|total\s+due|amount\s+due|balance\s+due)\b/i.test(line)) continue
      if (/\b(?:sub\s*total|before\s+tax|savings|discount|coupon|shipping|handling|estimated|estimate|tax)\b/i.test(line)) continue
      const price = parsePriceToken(span.text)
      if (!price) continue
      updated.orderTotal = price.amount
      filledFields.push("order total")
      break
    }
  }

  const hasExistingItems = updated.items.some(item => item && validItemName(item.name || ""))
  const itemLabels = labelSet("product", "item", "item name", "product name")
  const itemPriceLabels = labelSet("item price", "price", "unit price")
  if (!hasExistingItems && !options.skipItems) {
    const itemSpans = validSpans
      .filter(span => itemLabels.has(span.label))
      .map(span => ({ ...span, name: cleanItemName(span.text) }))
      .filter(span => validItemName(span.name) && !/\b(?:shipping|delivery|tax|discount|coupon|subtotal|total|thank you|order summary|sign in|add to cart|savings|sale|deals?|offers?|promo|newsletter|marketing|seasonal)\b/i.test(span.name))
      // Prefer the widest non-overlapping mention when several item labels match.
      .sort((a, b) => (b.end - b.start) - (a.end - a.start) || b.score - a.score || a.start - b.start)
    const uniqueItems = []
    const seen = new Set()
    for (const span of itemSpans) {
      if (uniqueItems.some(existing => span.start < existing.end && existing.start < span.end)) continue
      const key = normalizePolicyStoreText(span.name)
      if (!key || seen.has(key)) continue
      seen.add(key)
      uniqueItems.push(span)
    }
    uniqueItems.sort((a, b) => a.start - b.start || a.end - b.end)
    if (uniqueItems.length) {
      const limitedItems = uniqueItems.slice(0, 20)
      const priceSpans = validSpans.filter(span => itemPriceLabels.has(span.label)).sort((a, b) => a.start - b.start)
      const usedPrices = new Set()
      const items = limitedItems.map((span, index) => {
        const next = limitedItems[index + 1]
        const limit = next ? next.start : Number.POSITIVE_INFINITY
        const priceSpan = priceSpans.find(price => !usedPrices.has(price) && price.start >= span.end && price.start < limit)
        let price = null
        let priceSource = ""
        let warning = ""
        if (priceSpan) {
          usedPrices.add(priceSpan)
          const parsedPrice = parsePriceToken(priceSpan.text)
          if (parsedPrice) {
            price = parsedPrice.amount
            priceSource = parsedPrice.each ? "each" : "line"
          }
        }
        return { name: span.name, quantity: null, price, priceSource, warning }
      })
      if (items.length === 1 && items[0].price === null && updated.orderTotal !== null && updated.orderTotal !== undefined) {
        items[0].price = Number(updated.orderTotal)
        items[0].priceSource = "order_total"
        items[0].warning = "Price taken from the order total — verify it matches the item."
      }
      updated.items = items
      filledFields.push(items.length === 1 ? "item" : "items")
      if (items.some(item => item.price !== null)) filledFields.push("item price")
      items.filter(item => item.price === null).forEach(item => {
        updated.warnings.push(`No price was found for "${item.name}". Enter it manually.`)
      })
    }
  }

  if (hasExistingItems && filledFields.includes("order total") && updated.items.length === 1 && updated.items[0].price === null) {
    const name = updated.items[0].name
    updated.items[0].price = Number(updated.orderTotal)
    updated.items[0].priceSource = "order_total"
    updated.items[0].warning = "Price taken from the order total — verify it matches the item."
    updated.warnings = updated.warnings.filter(warning => !warning.includes(`No price was found for "${name}"`))
    updated.warnings.push(updated.items[0].warning)
    filledFields.push("item price")
  }

  if (!String(updated.orderNumber || "").trim()) {
    const numberLabels = labelSet("order number")
    const candidates = byScore(validSpans.filter(span => numberLabels.has(span.label)))
    for (const span of candidates) {
      const matches = span.text.matchAll(/\b([A-Z0-9][A-Z0-9-]{2,})\b/gi)
      let found = ""
      for (const match of matches) {
        if (/\d/.test(match[1]) && !/^(?:order|number)$/i.test(match[1])) {
          found = match[1]
          break
        }
      }
      if (!found) continue
      updated.orderNumber = found
      filledFields.push("order number")
      break
    }
  }

  if (filledFields.length) {
    if (updated.store) updated.warnings = updated.warnings.filter(warning => !/could not identify the store/i.test(warning))
    if (updated.purchaseDate && oldDateWarning) updated.warnings = updated.warnings.filter(warning => warning !== oldDateWarning)
    if (filledFields.includes("items") || filledFields.includes("item")) {
      updated.warnings = updated.warnings.filter(warning => !/^No items were found/i.test(warning))
    }
    if (filledFields.includes("order total")) {
      updated.warnings = updated.warnings.filter(warning => !/Non-USD currency detected for the order total/i.test(warning))
    }
  }

  return { parsed: updated, filledFields }
}

// When the small model is already loaded, try it first. It only wins if it
// returns a complete core result; any failure or incomplete result falls back
// to the deterministic rules parser. Richer matching rule item names are kept.
export function applyGlinerFirst(ruleParsed, spans, source) {
  const rule = ruleParsed && typeof ruleParsed === "object" ? ruleParsed : null
  const blank = {
    store: "",
    storeSource: "",
    seller: rule?.seller || "",
    marketplace: Boolean(rule?.marketplace),
    subject: rule?.subject || "",
    from: rule?.from || "",
    orderNumber: "",
    purchaseDate: "",
    dateWarning: "",
    orderTotal: null,
    items: [],
    warnings: []
  }
  const model = applyGlinerFallback(blank, spans, source)
  const modelParsed = model.parsed
  const modelItems = Array.isArray(modelParsed.items) ? modelParsed.items : []
  const modelHasStore = Boolean(String(modelParsed.store || "").trim())
  const modelHasDate = Boolean(modelParsed.purchaseDate)
  const modelHasTotal = modelParsed.orderTotal !== null && modelParsed.orderTotal !== undefined && Number.isFinite(Number(modelParsed.orderTotal))
  const modelItemsPriced = modelItems.length > 0 && modelItems.every(item =>
    item && validItemName(item.name || "") && item.price !== null && item.price !== undefined && Number.isFinite(Number(item.price))
  )
  const ruleItems = Array.isArray(rule?.items) ? rule.items.filter(item => item && validItemName(item.name || "")) : []
  const modelFailed = !model.filledFields.length || !modelHasStore || !modelHasDate || !modelHasTotal ||
    !modelItemsPriced || ruleItems.length > modelItems.length

  if (modelFailed) {
    return { parsed: rule || modelParsed, modelFields: [], usedModel: false }
  }

  const finalParsed = {
    ...(rule || {}),
    ...modelParsed,
    seller: modelParsed.seller || rule?.seller || "",
    marketplace: Boolean(modelParsed.marketplace || rule?.marketplace),
    subject: modelParsed.subject || rule?.subject || "",
    from: modelParsed.from || rule?.from || "",
    orderNumber: modelParsed.orderNumber || rule?.orderNumber || "",
    purchaseDate: modelParsed.purchaseDate || rule?.purchaseDate || "",
    orderTotal: modelParsed.orderTotal ?? rule?.orderTotal ?? null,
    items: modelItems.map(item => ({ ...item })),
    warnings: []
  }

  finalParsed.items = finalParsed.items.map(item => {
    const match = ruleItems.find(ruleItem => {
      if (Number(ruleItem.price) !== Number(item.price)) return false
      const ruleKey = normalizePolicyStoreText(ruleItem.name)
      const itemKey = normalizePolicyStoreText(item.name)
      return Boolean(ruleKey && itemKey && (ruleKey.includes(itemKey) || itemKey.includes(ruleKey)))
    })
    if (match && normalizePolicyStoreText(match.name).length > normalizePolicyStoreText(item.name).length) {
      return { ...match }
    }
    return item
  })

  const warnings = []
  const addWarning = warning => {
    if (warning && !warnings.includes(warning)) warnings.push(warning)
  }
  for (const warning of rule?.warnings || []) {
    if (finalParsed.store && /could not identify the store/i.test(warning)) continue
    if (finalParsed.purchaseDate && rule?.dateWarning && warning === rule.dateWarning) continue
    if (finalParsed.items.length && /^No items were found/i.test(warning)) continue
    if (finalParsed.orderTotal !== null && finalParsed.orderTotal !== undefined && /Non-USD currency detected for the order total/i.test(warning)) continue
    if (/^No price was found for "/i.test(warning)) {
      const match = /^No price was found for "(.+?)"/i.exec(warning)
      const covered = match && finalParsed.items.some(item => item.name === match[1] && item.price !== null && item.price !== undefined)
      if (covered) continue
    }
    if (/^Quantity \d+ for "/i.test(warning) && !finalParsed.items.some(item => warning.includes(`"${item.name}"`))) continue
    addWarning(warning)
  }
  for (const warning of modelParsed.warnings || []) {
    if (warning === rule?.dateWarning && finalParsed.purchaseDate) continue
    addWarning(warning)
  }
  for (const item of finalParsed.items) {
    if (item && item.price === null) addWarning(`No price was found for "${item.name}". Enter it manually.`)
    if (item?.warning) addWarning(item.warning)
  }
  finalParsed.warnings = warnings
  return { parsed: finalParsed, modelFields: model.filledFields, usedModel: true }
}

export default class extends Controller {
  static targets = ["input", "status", "review", "store", "order", "date", "total", "items", "policy", "policyCandidates", "createTemplate", "warnings", "extract", "extractLabel"]
  static values = { policies: Array, user: String, externalModel: Boolean }

  connect() {
    this.form = this.element.closest("form")
    const dateField = this.form?.querySelector?.('[name="purchase[purchase_date]"]')
    this.initialPurchaseDate = dateField?.value || ""
    this.parsed = null
    this.match = null
    this.selectedItemIndices = []
    this.selectedPolicyId = null
    this.sampleIndex = 0
    this.toastTimer = null
    this.toastElement = null
    this.highlightTimers = new Map()
    this.glinerClient = null
    this.glinerDisposed = false
    this.glinerPreloadTimer = null
    this.glinerPreloadIdle = null
    this.fallbackPreloadPromise = null
    this.fallbackRequestId = 0
    this.multiSaving = false
    this.multiSavedItemIndices = new Set()
    this.savedItemKeys = new Set()
    this.savedSourceFingerprint = ""
    this.currentSourceFingerprint = ""
    this.formSubmitHandler = event => this.handleFormSubmit(event)
    this.form?.addEventListener?.("submit", this.formSubmitHandler)
    this.restoreSavedItemKeys()
    this.restoreHandoffSnapshot()
    // External model downloads are opt-in so merely opening the form never contacts third parties.
    if (this.externalModelValue === true) this.scheduleGlinerPreload()
  }

  disconnect() {
    this.glinerDisposed = true
    this.setExtracting(false)
    this.cancelGlinerPreload()
    this.fallbackPreloadPromise = null
    if (this.form && this.formSubmitHandler) this.form.removeEventListener("submit", this.formSubmitHandler)
    this.formSubmitHandler = null
    this.glinerClient?.dispose?.()
    this.glinerClient = null
    this.dismissToast()
    this.highlightTimers?.forEach(timer => clearTimeout(timer))
    this.highlightTimers?.clear?.()
  }

  scheduleGlinerPreload() {
    if (this.glinerClient || this.glinerDisposed) return
    const start = () => {
      this.glinerPreloadTimer = null
      this.glinerPreloadIdle = null
      this.preloadGlinerFallback()
    }
    if (typeof requestIdleCallback === "function") {
      this.glinerPreloadIdle = requestIdleCallback(start, { timeout: 1800 })
    } else {
      this.glinerPreloadTimer = setTimeout(start, 700)
    }
  }

  cancelGlinerPreload() {
    if (this.glinerPreloadIdle && typeof cancelIdleCallback === "function") cancelIdleCallback(this.glinerPreloadIdle)
    if (this.glinerPreloadTimer) clearTimeout(this.glinerPreloadTimer)
    this.glinerPreloadIdle = null
    this.glinerPreloadTimer = null
  }

  async preloadGlinerFallback() {
    if (this.glinerClient || this.glinerDisposed) return
    try {
      const module = await import("controllers/rc_gliner_client")
      if (this.glinerDisposed) return
      if (!this.glinerClient) this.glinerClient = new module.GlinerFallbackClient()
      if (!this.fallbackPreloadPromise) {
        this.fallbackPreloadPromise = this.glinerClient.load().finally(() => {
          this.fallbackPreloadPromise = null
        })
      }
      await this.fallbackPreloadPromise
    } catch (_) {
      // Background preload is best effort; the rules parser still works offline or on unsupported browsers.
    }
  }

  stateStorageKey() {
    return `${EMAIL_IMPORT_STATE_KEY}:${this.userValue ?? ""}`
  }

  readPersistedState() {
    try {
      if (typeof sessionStorage === "undefined") return null
      const raw = sessionStorage.getItem(this.stateStorageKey())
      if (!raw) return null
      const state = JSON.parse(raw)
      if (!state || typeof state !== "object") return null
      if (Date.now() - Number(state.savedAt || 0) > HANDOFF_SNAPSHOT_TTL_MS) {
        sessionStorage.removeItem(this.stateStorageKey())
        return null
      }
      return state
    } catch (_) {
      return null
    }
  }

  writePersistedState(patch) {
    try {
      if (typeof sessionStorage === "undefined") return
      const current = this.readPersistedState() || {}
      const next = { ...current, ...patch, savedAt: Date.now() }
      sessionStorage.setItem(this.stateStorageKey(), JSON.stringify(next))
    } catch (_) {
      // Storage can be unavailable; duplicate protection still works within the page.
    }
  }

  clearPersistedState() {
    try {
      if (typeof sessionStorage !== "undefined") sessionStorage.removeItem(this.stateStorageKey())
    } catch (_) {
      // Ignore unavailable storage.
    }
  }

  removeHandoffSnapshot() {
    const state = this.readPersistedState()
    if (!state) return
    delete state.handoff
    const hasSavedKeys = Array.isArray(state.savedItemKeys) && state.savedItemKeys.length > 0
    if (!hasSavedKeys) {
      this.clearPersistedState()
      return
    }
    this.writePersistedState({ savedItemKeys: state.savedItemKeys, handoff: null })
  }

  ensureSavedItemState() {
    if (!this.multiSavedItemIndices) this.multiSavedItemIndices = new Set()
    if (!this.savedItemKeys) this.savedItemKeys = new Set()
  }

  itemKey(entry) {
    const index = Number(entry?.index ?? -1)
    const name = normalizePolicyStoreText(entry?.item?.name || "")
    return `${index}|${name}`
  }

  textFingerprint(value) {
    const text = normalizeEmailText(value || "")
    let hash = 2166136261
    for (let index = 0; index < text.length; index += 1) {
      hash ^= text.charCodeAt(index)
      hash = Math.imul(hash, 16777619) >>> 0
    }
    return `${text.length}:${hash.toString(16)}`
  }

  scopeSavedKeysToSource() {
    this.ensureSavedItemState()
    if (!this.currentSourceFingerprint) return
    if (!this.savedItemKeys.size) {
      this.savedSourceFingerprint = this.currentSourceFingerprint
      return
    }
    if (this.savedSourceFingerprint && this.savedSourceFingerprint !== this.currentSourceFingerprint) {
      this.savedItemKeys = new Set()
      this.multiSavedItemIndices = new Set()
      this.savedSourceFingerprint = this.currentSourceFingerprint
      this.clearPersistedState()
    } else if (!this.savedSourceFingerprint) {
      this.savedSourceFingerprint = this.currentSourceFingerprint
    }
  }

  isEntrySaved(entry) {
    this.ensureSavedItemState()
    return this.multiSavedItemIndices.has(entry.index) || this.savedItemKeys.has(this.itemKey(entry))
  }

  markEntrySaved(entry) {
    this.ensureSavedItemState()
    if (!this.savedSourceFingerprint) this.savedSourceFingerprint = this.currentSourceFingerprint || ""
    this.multiSavedItemIndices.add(entry.index)
    this.savedItemKeys.add(this.itemKey(entry))
    this.persistSavedItemKeys()
  }

  persistSavedItemKeys() {
    this.ensureSavedItemState()
    if (!this.savedItemKeys.size) return
    this.writePersistedState({
      savedItemKeys: Array.from(this.savedItemKeys),
      sourceFingerprint: this.savedSourceFingerprint || this.currentSourceFingerprint || ""
    })
  }

  restoreSavedItemKeys() {
    const state = this.readPersistedState()
    if (!state) return
    if (Array.isArray(state.savedItemKeys)) {
      this.savedItemKeys = new Set(state.savedItemKeys.filter(key => typeof key === "string"))
    }
    if (typeof state.sourceFingerprint === "string") this.savedSourceFingerprint = state.sourceFingerprint
  }

  applySavedKeysToCurrentItems() {
    this.ensureSavedItemState()
    const items = Array.isArray(this.parsed?.items) ? this.parsed.items : []
    const next = new Set()
    items.forEach((item, index) => {
      if (this.savedItemKeys.has(this.itemKey({ index, item }))) next.add(index)
    })
    this.multiSavedItemIndices = next
  }

  isPolicyHandoffSubmit(event, form) {
    const submitter = event?.submitter
    if (!submitter) return false
    const formAction = typeof submitter.getAttribute === "function" ? submitter.getAttribute("formaction") : submitter.formAction
    if (!formAction) return false
    try {
      const base = (typeof window !== "undefined" && window.location?.href) || "http://localhost/"
      const actionUrl = new URL(formAction, base)
      const formUrl = new URL(form?.action || "", base)
      return actionUrl.pathname !== formUrl.pathname || actionUrl.search !== formUrl.search
    } catch (_) {
      return true
    }
  }

  persistHandoffSnapshot() {
    if (!this.parsed) return
    const entries = this.selectedEntries()
    if (!entries.length) return
    const form = this.form || this.element?.closest?.("form")
    const itemField = form?.querySelector?.('[name="purchase[item_name]"]')
    const combinedName = this.combinedItemName(entries.map(entry => entry.item))
    const expectedItemName = String(itemField?.value || combinedName).trim()
    this.persistSavedItemKeys()
    this.writePersistedState({
      handoff: {
        parsed: this.parsed,
        selectedItemIndices: Array.from(this.selectedItemIndices || []),
        selectedPolicyId: this.selectedPolicyId,
        expectedItemName
      }
    })
  }

  restoreHandoffSnapshot() {
    const state = this.readPersistedState()
    const snapshot = state?.handoff
    if (!snapshot || !snapshot.parsed || !Array.isArray(snapshot.parsed.items)) return
    const form = this.form || this.element?.closest?.("form")
    if (!form) return
    const itemField = form.querySelector?.('[name="purchase[item_name]"]')
    const currentName = String(itemField?.value || "").trim()
    const expectedName = String(snapshot.expectedItemName || "").trim()
    if (!expectedName || currentName !== expectedName) {
      // Not the restored draft form this snapshot belongs to; drop it instead of leaking stale selections.
      this.removeHandoffSnapshot()
      return
    }
    this.parsed = snapshot.parsed
    const items = this.parsed.items || []
    const indices = Array.isArray(snapshot.selectedItemIndices) ? snapshot.selectedItemIndices : items.map((_, index) => index)
    this.selectedItemIndices = indices.filter(index => Number.isInteger(index) && items[index])
    this.match = matchPolicies(this.parsed, this.safePolicies())
    const policyField = form.querySelector?.('[name="purchase[store_policy_id]"]')
    const policyValue = policyField?.value && !String(policyField.value).startsWith("template:") ? String(policyField.value) : null
    this.selectedPolicyId = policyValue
    const selectedPolicy = policyValue ? this.safePolicies().find(policy => String(policy.id) === policyValue) : null
    if (selectedPolicy) {
      this.match = { selected: selectedPolicy, candidates: [], suggestedTemplate: this.match?.suggestedTemplate || null }
    }
    this.multiSavedItemIndices = new Set()
    this.applySavedKeysToCurrentItems()
    this.updateSelectedItemsDataset(form, this.selectedItems())
    this.renderReview()
    if (typeof form.dispatchEvent === "function") {
      const EventClass = this.currentEvent()
      form.dispatchEvent(new EventClass("change", { bubbles: true }))
    }
    this.setStatus(`Restored ${this.selectedEntries().length} selected items from your draft. Continue editing or click Add Purchase to save.`)
    this.removeHandoffSnapshot()
  }

  purchaseSaveSucceeded(response) {
    if (!response?.ok) return false
    if (!response.url) return false
    try {
      const base = (typeof window !== "undefined" && window.location?.href) || "http://localhost/"
      const url = new URL(response.url, base)
      if (typeof window !== "undefined" && window.location?.origin && url.origin !== window.location.origin) return false
      return url.pathname === "/dashboard" || url.pathname === "/history"
    } catch (_) {
      return false
    }
  }

  safePolicies() {
    try {
      return Array.isArray(this.policiesValue) ? this.policiesValue : []
    } catch (_) {
      return []
    }
  }

  // Saved policies embedded when the form rendered, plus any store names added
  // to the live Store Policy picker since then (for example after creating a policy).
  detectionPolicies() {
    const policies = this.safePolicies().slice()
    const keys = new Set(policies.map(policy => normalizePolicyStoreText(policy.store_name)).filter(Boolean))
    const form = this.form || this.element?.closest?.("form")
    const select = form?.querySelector?.('select[name="purchase[store_policy_id]"]')
    if (!select?.options) return policies
    Array.from(select.options).forEach(option => {
      if (!option.value || String(option.value).startsWith("template:")) return
      const label = String(option.textContent || "").trim()
      if (!label) return
      const storeName = label.replace(/\s+[—–-]\s+\d+\s+days?$/i, "").trim()
      const key = normalizePolicyStoreText(storeName)
      if (!key || keys.has(key)) return
      keys.add(key)
      policies.push({
        id: option.value,
        store_name: storeName,
        window_days: Number(option.dataset?.windowDays),
        label
      })
    })
    return policies
  }

  currentEvent() {
    const win = this.element?.ownerDocument?.defaultView || (typeof window !== "undefined" ? window : null)
    return win?.Event || Event
  }

  extract() {
    const raw = this.inputTarget?.value || ""
    this.currentSourceFingerprint = this.textFingerprint(raw)
    this.fallbackRequestId = (this.fallbackRequestId || 0) + 1
    const requestId = this.fallbackRequestId
    if (!raw.trim()) {
      this.setExtracting(false)
      this.notify("Paste an order email first.")
      this.hideReview()
      return
    }
    this.setExtracting(true)

    // Once the background-preloaded model is ready, try it before the rules.
    if (this.glinerClient?.ready) {
      this.extractWithGlinerFirst(raw, requestId).catch(() => {
        if (requestId !== this.fallbackRequestId) return
        try {
          this.extractWithRules(raw, requestId)
        } finally {
          this.setExtracting(false)
        }
      })
      return
    }

    this.extractWithRules(raw, requestId, { runFallback: true })
  }

  setExtracting(extracting) {
    const busy = Boolean(extracting)
    if (this.hasExtractTarget) {
      this.extractTarget.disabled = busy
      this.extractTarget.setAttribute("aria-busy", String(busy))
    }
    if (this.hasExtractLabelTarget) {
      this.extractLabelTarget.textContent = busy ? "Extracting details..." : "Extract details"
    }
    this.element?.classList?.toggle?.("is-extracting", busy)
  }

  parseOrderWithRules(raw) {
    try {
      return parseOrderEmail(raw, { policies: this.detectionPolicies() })
    } catch (_) {
      return null
    }
  }

  formSections() {
    const form = this.form || this.element?.closest?.("form")
    return Array.from(form?.querySelectorAll?.("details.rc-purchase-section") || [])
  }

  setFormSectionsOpen(open) {
    this.formSections().forEach(section => {
      section.open = Boolean(open)
    })
  }

  displayParsed(parsed) {
    this.setExtracting(false)
    this.parsed = parsed
    this.match = matchPolicies(parsed, this.safePolicies())
    this.selectedItemIndices = parsed.items.map((_, index) => index)
    this.multiSavedItemIndices = new Set()
    this.scopeSavedKeysToSource()
    this.applySavedKeysToCurrentItems()
    this.selectedPolicyId = this.match.selected ? String(this.match.selected.id) : null
    const form = this.form || this.element?.closest?.("form")
    this.updateSelectedItemsDataset(form, this.selectedItems())
    this.renderReview()
    this.setFormSectionsOpen(false)
    this.apply()
  }

  extractWithRules(raw, requestId, { runFallback = false } = {}) {
    if (requestId !== this.fallbackRequestId) {
      this.setExtracting(false)
      return
    }
    this.currentSourceFingerprint = this.textFingerprint(raw)
    const parsed = this.parseOrderWithRules(raw)
    if (!parsed) {
      this.setExtracting(false)
      this.notify("We could not read this email. Check the text and try again.")
      this.hideReview()
      return
    }
    this.displayParsed(parsed)
    if (runFallback) this.runGlinerFallback(raw, parsed, requestId)
  }

  async extractWithGlinerFirst(raw, requestId) {
    this.currentSourceFingerprint = this.textFingerprint(raw)
    const source = normalizeEmailText(raw)
    let spans = []
    let timeoutId = null
    try {
      const modelExtraction = this.glinerClient.extract(source, GLINER_FALLBACK_LABELS, { threshold: GLINER_FALLBACK_THRESHOLD })
      const timeout = new Promise(resolve => {
        timeoutId = setTimeout(() => resolve(null), 8000)
      })
      const result = await Promise.race([ modelExtraction, timeout ])
      spans = Array.isArray(result?.spans) ? result.spans : []
    } catch (_) {
      spans = []
    } finally {
      if (timeoutId) clearTimeout(timeoutId)
    }
    if (requestId !== this.fallbackRequestId) return

    const ruleParsed = this.parseOrderWithRules(raw)
    if (requestId !== this.fallbackRequestId) return
    if (!ruleParsed && !spans.length) {
      this.setExtracting(false)
      this.notify("We could not read this email. Check the text and try again.")
      this.hideReview()
      return
    }

    let finalParsed = ruleParsed
    if (spans.length) {
      try {
        finalParsed = applyGlinerFirst(ruleParsed, spans, source).parsed || ruleParsed
      } catch (_) {
        finalParsed = ruleParsed
      }
    }
    if (!finalParsed) {
      this.setExtracting(false)
      this.notify("We could not read this email. Check the text and try again.")
      this.hideReview()
      return
    }
    this.displayParsed(finalParsed)
  }

  clearResult() {
    this.fallbackRequestId = (this.fallbackRequestId || 0) + 1
    this.setExtracting(false)
    this.parsed = null
    this.match = null
    this.selectedItemIndices = []
    this.multiSavedItemIndices = new Set()
    this.selectedPolicyId = null
    const form = this.form || this.element?.closest?.("form")
    this.updateSelectedItemsDataset(form, [])
    this.hideReview()
    this.setStatus("")
    this.dismissToast()
    this.setFormSectionsOpen(true)
  }

  async runGlinerFallback(raw, parsed, requestId) {
    if (!needsGlinerFallback(parsed)) return
    const source = normalizeEmailText(raw)
    try {
      let client = this.glinerClient
      if (!client) {
        if (this.externalModelValue !== true) return
        const module = await import("controllers/rc_gliner_client")
        if (requestId !== this.fallbackRequestId) return
        if (!this.glinerClient) this.glinerClient = new module.GlinerFallbackClient()
        client = this.glinerClient
      }
      const result = await client.extract(source, GLINER_FALLBACK_LABELS, { threshold: GLINER_FALLBACK_THRESHOLD })
      if (requestId !== this.fallbackRequestId) return

      const form = this.form || this.element?.closest?.("form")
      const itemField = form?.querySelector?.('[name="purchase[item_name]"]')
      const dateField = form?.querySelector?.('[name="purchase[purchase_date]"]')
      const policyField = form?.querySelector?.('[name="purchase[store_policy_id]"]')
      const merged = applyGlinerFallback(this.parsed, result?.spans || [], source, {
        skipStore: Boolean(policyField?.value),
        skipDate: Boolean(dateField?.value),
        skipItems: Boolean(itemField?.value?.trim())
      })
      if (!merged.filledFields.length) return

      const previousSelections = Array.isArray(this.selectedItemIndices) ? this.selectedItemIndices : []
      const previousPolicyId = this.selectedPolicyId
      this.parsed = merged.parsed
      this.match = matchPolicies(this.parsed, this.safePolicies())
      const stillValid = previousSelections.filter(index => this.parsed.items[index])
      this.selectedItemIndices = stillValid.length ? stillValid : this.parsed.items.map((_, index) => index)
      this.multiSavedItemIndices = new Set()
      this.applySavedKeysToCurrentItems()
      const candidateStillExists = previousPolicyId && this.match?.candidates?.some(candidate => String(candidate.id) === String(previousPolicyId))
      this.selectedPolicyId = candidateStillExists
        ? String(previousPolicyId)
        : (this.match.selected ? String(this.match.selected.id) : null)
      this.updateSelectedItemsDataset(form, this.selectedItems())
      this.renderReview()
      this.setFormSectionsOpen(false)
      this.apply()
    } catch (_) {
      // Keep the existing rule-parser behavior when the optional local fallback is unavailable.
    }
  }

  clearAll() {
    if (this.hasInputTarget) this.inputTarget.value = ""
    this.clearResult()
    this.setStatus("")
    if (this.hasInputTarget) this.inputTarget.focus()
  }

  hideReview() {
    if (this.hasReviewTarget) this.reviewTarget.hidden = true
  }

  setStatus(message) {
    if (this.hasStatusTarget) this.statusTarget.textContent = message
  }

  dismissToast() {
    if (this.toastTimer) clearTimeout(this.toastTimer)
    if (this.toastRemoveTimer) clearTimeout(this.toastRemoveTimer)
    this.toastTimer = null
    this.toastRemoveTimer = null
    if (this.toastElement?.remove) this.toastElement.remove()
    this.toastElement = null
  }

  notify(message, { duration = TOAST_DURATION_MS } = {}) {
    const doc = this.element?.ownerDocument || (typeof document !== "undefined" ? document : null)
    if (!doc?.createElement || !doc.body?.appendChild) {
      this.setStatus(message)
      return null
    }

    this.dismissToast()
    const toast = doc.createElement("div")
    toast.className = "rc-email-import-toast"
    toast.setAttribute("role", "status")
    toast.setAttribute("aria-live", "polite")
    toast.textContent = message
    doc.body.appendChild(toast)
    this.toastElement = toast
    this.toastTimer = setTimeout(() => {
      toast.classList.add("is-leaving")
      this.toastRemoveTimer = setTimeout(() => {
        if (toast.remove) toast.remove()
        if (this.toastElement === toast) this.toastElement = null
      }, TOAST_LEAVE_MS)
    }, duration)
    return toast
  }

  highlightElement(element, { summary = false } = {}) {
    if (!element?.classList?.add) return
    if (!this.highlightTimers) this.highlightTimers = new Map()
    if (this.highlightTimers.has(element)) clearTimeout(this.highlightTimers.get(element))
    HIGHLIGHT_CLASSES.forEach(className => element.classList.remove(className))
    // Restart the highlight animation when the same control is highlighted again.
    void element.offsetWidth
    element.classList.add("rc-email-import-highlight")
    if (summary) element.classList.add("rc-email-import-highlight-summary")
    const duration = summary ? SUMMARY_HIGHLIGHT_DURATION_MS : HIGHLIGHT_DURATION_MS
    const timer = setTimeout(() => {
      HIGHLIGHT_CLASSES.forEach(className => element.classList.remove(className))
      this.highlightTimers.delete(element)
    }, duration)
    this.highlightTimers.set(element, timer)
  }

  revealField(field) {
    if (!field) return
    const section = field.closest?.("details.rc-purchase-section")
    if (section) section.open = true
    try {
      field.focus?.({ preventScroll: true })
      field.scrollIntoView?.({ block: "center" })
      field.focus?.()
    } catch (_) {
      // Scrolling and focus are optional enhancements.
    }
    this.highlightElement(field)
  }

  renderReview() {
    if (!this.hasReviewTarget) return
    this.reviewTarget.hidden = false
    const parsed = this.parsed

    this.storeTarget.textContent = parsed.store
      ? (parsed.marketplace ? `${parsed.store} (third-party seller: ${parsed.seller || "varies"})` : parsed.store)
      : "Not found"
    this.orderTarget.textContent = parsed.orderNumber || "Not found"
    this.dateTarget.textContent = parsed.purchaseDate || "Not found — enter manually"
    this.totalTarget.textContent = parsed.orderTotal !== null ? formatCurrency(parsed.orderTotal) : "Not found"

    this.renderItems()
    this.renderPolicy()
    this.renderWarnings()
    this.setStatus("")
  }

  renderItems() {
    if (!this.hasItemsTarget) return
    this.itemsTarget.replaceChildren()
    const items = this.parsed?.items || []
    if (!items.length) {
      const message = document.createElement("p")
      message.className = "rc-form-helper"
      message.textContent = "No items found. Enter the item name and price manually."
      this.itemsTarget.appendChild(message)
      return
    }

    const selected = Array.isArray(this.selectedItemIndices) ? this.selectedItemIndices : []
    items.forEach((item, index) => {
      const button = document.createElement("button")
      button.type = "button"
      button.className = "rc-email-import-item"
      button.setAttribute("aria-pressed", String(selected.includes(index)))
      const priceText = item.price !== null
        ? `${formatCurrency(item.price)}${item.priceSource === "each" ? " each" : ""}${item.priceSource === "order_total" ? " (from order total)" : ""}`
        : "price not found"
      const quantityText = item.quantity && item.quantity > 1 ? ` · Qty ${item.quantity}` : ""
      const indicator = document.createElement("span")
      indicator.className = "rc-email-import-item-indicator"
      indicator.setAttribute("aria-hidden", "true")
      const label = document.createElement("span")
      label.className = "rc-email-import-item-text"
      label.textContent = `${item.name} · ${priceText}${quantityText}`
      button.append(indicator, label)
      button.addEventListener("click", () => this.selectItem(index))
      this.itemsTarget.appendChild(button)
    })
  }

  selectedEntries() {
    const items = Array.isArray(this.parsed?.items) ? this.parsed.items : []
    const indices = Array.isArray(this.selectedItemIndices) ? this.selectedItemIndices : []
    return indices.map(index => ({ index, item: items[index] })).filter(entry => entry.item)
  }

  selectedItems() {
    return this.selectedEntries().map(entry => entry.item)
  }

  combinedItemName(items = this.selectedItems()) {
    return items.map(item => item?.name).filter(Boolean).join("; ").slice(0, 255)
  }

  combinedItemPrice(items = this.selectedItems()) {
    const prices = items
      .map(item => item?.price)
      .filter(price => price !== null && price !== undefined && Number.isFinite(Number(price)))
      .map(Number)
    if (!prices.length) return null
    return prices.reduce((sum, price) => sum + price, 0)
  }

  setFieldValue(form, name, value) {
    const field = form?.querySelector?.(`[name="${name}"]`)
    if (!field) return false
    field.value = value
    const EventClass = this.currentEvent()
    field.dispatchEvent(new EventClass("input", { bubbles: true }))
    field.dispatchEvent(new EventClass("change", { bubbles: true }))
    return true
  }

  updateSelectedItemsDataset(form, items) {
    if (!form?.dataset) return
    const names = items.map(item => item?.name).filter(name => typeof name === "string" && name.trim())
    if (names.length > 1) form.dataset.rcSelectedItems = JSON.stringify(names)
    else delete form.dataset.rcSelectedItems
  }

  syncSelectedItemsToForm() {
    const form = this.form || this.element?.closest?.("form")
    if (!form) return
    const items = this.selectedItems()
    this.updateSelectedItemsDataset(form, items)
    this.setFieldValue(form, "purchase[item_name]", this.combinedItemName(items))
    const total = this.combinedItemPrice(items)
    this.setFieldValue(form, "purchase[price]", total === null ? "" : Number(total).toFixed(2))
  }

  selectItem(index) {
    if (!this.parsed?.items?.[index]) return
    const next = new Set(Array.isArray(this.selectedItemIndices) ? this.selectedItemIndices : [])
    if (next.has(index)) next.delete(index)
    else next.add(index)
    this.selectedItemIndices = Array.from(next).sort((a, b) => a - b)
    this.renderItems()
    this.syncSelectedItemsToForm()
    const items = this.selectedItems()
    if (!items.length) this.setStatus("No items selected. Enter the item name and price manually.")
    else if (items.length === 1) this.setStatus(`Selected item: ${items[0].name}.`)
    else this.setStatus(`Selected ${items.length} items. Each will be saved as its own purchase card.`)
  }

  originalPriceText(item) {
    const price = item?.price
    return price !== null && price !== undefined && Number.isFinite(Number(price)) ? Number(price).toFixed(2) : ""
  }

  // When the shopper edits the combined Item Name or total Price for a multi-item
  // selection, map those edits back to the selected cards before saving. Names can be
  // separated with semicolons or new lines; an edited total is split by original price.
  resolvedSaveEntries(form, entries) {
    const resolved = new Map()
    entries.forEach(entry => resolved.set(entry.index, {
      name: String(entry.item?.name || "").slice(0, 255),
      price: this.originalPriceText(entry.item)
    }))
    if (!entries.length || !form?.querySelector) return resolved

    const baselineNames = entries.map(entry => String(entry.item?.name || ""))
    const baselineName = baselineNames.join("; ").slice(0, 255)
    const baselineTotal = this.combinedItemPrice(entries.map(entry => entry.item))
    const baselinePrice = baselineTotal === null ? "" : Number(baselineTotal).toFixed(2)

    const nameField = form.querySelector('[name="purchase[item_name]"]')
    if (typeof nameField?.value === "string") {
      const editedName = nameField.value.trim()
      if (editedName && editedName !== baselineName) {
        const parts = editedName.split(/[\r\n;；]+/).map(part => part.trim()).filter(Boolean)
        entries.forEach((entry, position) => {
          const nextName = parts[position] ?? baselineNames[position]
          if (nextName) resolved.get(entry.index).name = String(nextName).slice(0, 255)
        })
      }
    }

    const priceField = form.querySelector('[name="purchase[price]"]')
    if (typeof priceField?.value === "string") {
      const editedPrice = priceField.value.trim()
      if (editedPrice !== baselinePrice) {
        const total = editedPrice === "" ? 0 : Number(editedPrice)
        const unchangedTotal = baselineTotal !== null && Number.isFinite(total) && total === Number(baselineTotal)
        if (Number.isFinite(total) && total >= 0 && !unchangedTotal) {
          const distributed = this.distributePrice(total, entries)
          entries.forEach((entry, position) => {
            resolved.get(entry.index).price = distributed[position]
          })
        }
      }
    }
    return resolved
  }

  distributePrice(total, entries) {
    if (!entries.length) return []
    const weights = entries.map(entry => {
      const price = Number(entry.item?.price)
      return entry.item?.price !== null && entry.item?.price !== undefined && Number.isFinite(price) && price > 0 ? price : 0
    })
    const totalCents = Math.max(0, Math.round(total * 100))
    const weightSum = weights.reduce((sum, weight) => sum + weight, 0)
    const rawShares = entries.map((_, index) => weightSum > 0
      ? (totalCents * weights[index]) / weightSum
      : totalCents / entries.length)
    const cents = rawShares.map(share => Math.floor(share))
    let remainder = totalCents - cents.reduce((sum, value) => sum + value, 0)
    const order = rawShares.map((share, index) => ({
      index,
      fraction: share - Math.floor(share),
      weight: weights[index]
    })).sort((a, b) => (b.fraction - a.fraction) || (b.weight - a.weight) || (a.index - b.index))
    let cursor = 0
    while (remainder > 0 && order.length) {
      cents[order[cursor % order.length].index] += 1
      remainder -= 1
      cursor += 1
    }
    return cents.map(value => (value / 100).toFixed(2))
  }

  handleFormSubmit(event) {
    if (event.defaultPrevented) return
    const form = event.target
    if (form !== this.form) return
    if (this.isPolicyHandoffSubmit(event, form)) {
      // Keep the selected cards across the policy-creation draft handoff, and let
      // the normal formaction submission open the policy form instead of saving.
      const handoffPolicy = form.querySelector?.('[name="purchase[store_policy_id]"]')
      if (handoffPolicy && String(handoffPolicy.value).startsWith("template:")) handoffPolicy.value = ""
      this.persistHandoffSnapshot()
      return
    }
    this.ensureSavedItemState()
    const entries = this.selectedEntries()
    const hasSavedSelection = entries.some(entry => this.isEntrySaved(entry))
    if (entries.length <= 1 && !hasSavedSelection) return
    if (form.querySelector?.('[name="purchase_id"]')) return
    const policyField = form.querySelector?.('[name="purchase[store_policy_id]"]')
    if (!policyField || !policyField.value || String(policyField.value).startsWith("template:")) return
    event.preventDefault()
    if (this.multiSaving) return

    const pendingEntries = entries.filter(entry => !this.isEntrySaved(entry))
    if (!pendingEntries.length) {
      const guard = this.application?.getControllerForElementAndIdentifier?.(form, "rc-unsaved-form")
      guard?.markClean?.()
      if (guard) guard.submitting = true
      this.clearPersistedState()
      window.location.assign(this.multiSaveDestination(form))
      return
    }

    this.multiSaving = true
    this.submitSelectedItems(form, pendingEntries).finally(() => {
      this.multiSaving = false
    })
  }

  multiSaveDestination(form) {
    const status = form.querySelector?.('[name="purchase[status]"]')?.value || "active"
    if (status === "keeping" || status === "refunded") return "/history"
    if (status === "active") {
      const dateValue = form.querySelector?.('[name="purchase[purchase_date]"]')?.value
      const policySelect = form.querySelector?.('[name="purchase[store_policy_id]"]')
      const windowDays = Number(policySelect?.selectedOptions?.[0]?.dataset?.windowDays)
      if (dateValue && Number.isFinite(windowDays)) {
        const returnBy = new Date(`${dateValue}T00:00:00`)
        returnBy.setDate(returnBy.getDate() + windowDays)
        const today = new Date()
        today.setHours(0, 0, 0, 0)
        if (returnBy < today) return "/history"
      }
    }
    return "/dashboard"
  }

  async submitSelectedItems(form, entries) {
    const submitter = form.querySelector?.('input[type="submit"]:not([hidden]):not([formaction]), button[type="submit"]:not([hidden]):not([formaction])')
    const inputSubmit = submitter?.tagName === "INPUT"
    const originalLabel = submitter ? (inputSubmit ? submitter.value : submitter.textContent) : ""
    const guard = this.application?.getControllerForElementAndIdentifier?.(form, "rc-unsaved-form")
    const token = document.querySelector?.('meta[name="csrf-token"]')?.content ||
      form.querySelector?.('[name="authenticity_token"]')?.value || ""
    guard?.start?.()
    this.setStatus("")
    if (submitter) {
      submitter.disabled = true
      if (inputSubmit) submitter.value = "Saving..."
      else submitter.textContent = "Saving..."
    }

    const selectedEntries = this.selectedEntries()
    const allEntries = selectedEntries.length ? selectedEntries : entries
    const resolved = this.resolvedSaveEntries(form, allEntries)
    let savedCount = 0
    try {
      for (const entry of entries) {
        const values = resolved.get(entry.index) || {
          name: String(entry.item?.name || "").slice(0, 255),
          price: this.originalPriceText(entry.item)
        }
        const data = new FormData(form)
        data.set("purchase[item_name]", values.name)
        data.set("purchase[price]", values.price)
        const body = new URLSearchParams()
        for (const [key, value] of data.entries()) {
          if (typeof value === "string") body.append(key, value)
        }
        const response = await fetch(form.action, {
          method: "POST",
          credentials: "same-origin",
          redirect: "follow",
          headers: {
            "Accept": "text/html",
            "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
            ...(token ? { "X-CSRF-Token": token } : {})
          },
          body
        })
        const saved = this.purchaseSaveSucceeded(response)
        if (!saved) {
          let destination = ""
          try { destination = response?.url ? new URL(response.url, "http://localhost").pathname : "" } catch (_) {}
          if (destination === "/session/new") throw new Error("Your session expired. Sign in again, then retry.")
          throw new Error(`Purchase ${savedCount + 1} failed (${response?.status ?? "network"})`)
        }
        savedCount += 1
        this.markEntrySaved(entry)
      }
      guard?.markClean?.()
      if (guard) guard.submitting = true
      this.clearPersistedState()
      window.location.assign(this.multiSaveDestination(form))
    } catch (error) {
      this.persistSavedItemKeys()
      const remaining = entries.slice(savedCount)
      const names = remaining.map(entry => {
        const name = String(entry.item.name || "Item")
        return name.length > 70 ? `${name.slice(0, 67)}...` : name
      }).join("; ")
      const prefix = savedCount > 0 ? `Saved ${savedCount} of ${entries.length} cards. ` : ""
      const reason = error?.message && /session expired/i.test(error.message) ? "Your session expired — sign in again, then retry. " : ""
      const message = `${prefix}${reason}Not saved: ${names}. Please retry.`
      if (guard) guard.submitting = false
      if (submitter) {
        submitter.disabled = false
        if (inputSubmit) submitter.value = originalLabel || "Add Purchase"
        else submitter.textContent = originalLabel || "Add Purchase"
      }
      this.setStatus(message)
      this.notify(message, { duration: 5000 })
    }
  }

  renderPolicy() {
    if (!this.hasPolicyTarget) return
    if (this.hasPolicyCandidatesTarget) this.policyCandidatesTarget.replaceChildren()
    if (this.hasCreateTemplateTarget) this.createTemplateTarget.hidden = true

    const match = this.match
    if (!match) {
      this.policyTarget.textContent = ""
      return
    }

    if (match.selected) {
      this.selectedPolicyId = String(match.selected.id)
      this.policyTarget.textContent = `Matched your policy: ${match.selected.label}.`
      return
    }

    if (match.candidates.length) {
      this.policyTarget.textContent = match.candidates.length === 1
        ? "We found a policy for this store. Review and use it, or choose another one."
        : "Multiple policies from this store are in your account. Choose the right one:"
      if (this.hasPolicyCandidatesTarget) {
        match.candidates.forEach(policy => {
          const button = document.createElement("button")
          button.type = "button"
          button.className = "rc-email-import-policy-choice"
          button.setAttribute("aria-pressed", String(String(policy.id) === String(this.selectedPolicyId)))
          button.textContent = policy.label || `${policy.store_name} — ${pluralizeDays(policy.window_days)}`
          button.addEventListener("click", () => this.selectPolicy(policy.id))
          this.policyCandidatesTarget.appendChild(button)
        })
      }
      if (match.candidates.length === 1 && !this.selectedPolicyId) {
        this.selectedPolicyId = String(match.candidates[0].id)
        this.renderPolicy()
      }
      return
    }

    this.policyTarget.textContent = "No matching policy in your account yet."
    if (match.suggestedTemplate && this.hasCreateTemplateTarget) {
      const template = match.suggestedTemplate
      this.createTemplateTarget.textContent = `Create policy from template: ${template.store_name} (${pluralizeDays(template.window_days)})`
      this.createTemplateTarget.hidden = false
    } else {
      this.policyTarget.textContent += " Choose an existing policy or create a custom one."
    }
  }

  selectPolicy(policyId) {
    this.selectedPolicyId = String(policyId)
    const form = this.form || this.element?.closest?.("form")
    const policyField = form?.querySelector?.('[name="purchase[store_policy_id]"]')
    const policy = this.match?.candidates?.find(candidate => String(candidate.id) === String(policyId)) ||
      this.match?.selected || null
    if (policyField) {
      let option = Array.from(policyField.options || []).find(candidate => String(candidate.value) === String(policyId))
      const doc = this.element?.ownerDocument || (typeof document !== "undefined" ? document : null)
      if (!option && policy && doc?.createElement) {
        option = doc.createElement("option")
        option.value = String(policyId)
        option.textContent = policy.label || `${policy.store_name} — ${Number(policy.window_days)} days`
        option.dataset.windowDays = String(policy.window_days)
        policyField.appendChild(option)
      }
      if (option && policy && !option.dataset?.windowDays) option.dataset.windowDays = String(policy.window_days)
      if (option) this.setFieldValue(form, "purchase[store_policy_id]", String(policyId))
    }
    this.renderPolicy()
    if (policy) this.setStatus(`Selected policy: ${policy.label || policy.store_name}.`)
  }

  renderWarnings() {
    if (!this.hasWarningsTarget) return
    const warnings = this.parsed?.warnings || []
    this.warningsTarget.replaceChildren()
    warnings.forEach(warning => {
      const item = document.createElement("li")
      item.textContent = warning
      this.warningsTarget.appendChild(item)
    })
    this.warningsTarget.hidden = warnings.length === 0
  }

  createFromTemplate() {
    const template = this.match?.suggestedTemplate
    if (!template) return
    try {
      if (typeof sessionStorage !== "undefined") {
        sessionStorage.setItem(PREFILL_STORAGE_KEY, JSON.stringify({
          user_id: this.userValue ?? "",
          store_name: template.store_name,
          window_days: template.window_days,
          template_id: template.id
        }))
      }
    } catch (_) {
      // Storage can be disabled; the policy form still opens and templates remain clickable.
    }

    const form = this.form || this.element.closest("form")
    const createButton = form?.querySelector('button[formaction*="from_purchase"]')
    if (createButton) {
      createButton.click()
    } else {
      this.setStatus("Open Create Store Policy and choose the suggested template.")
    }
  }

  apply() {
    if (!this.parsed) {
      this.notify("Extract details from an order email first.")
      return
    }
    const form = this.form || this.element.closest("form")
    if (!form) return

    const setField = (name, value) => this.setFieldValue(form, name, value)

    const selectedItems = this.selectedItems()
    const combinedName = this.combinedItemName(selectedItems)
    const combinedPrice = this.combinedItemPrice(selectedItems)
    const itemField = form.querySelector('[name="purchase[item_name]"]')
    const dateField = form.querySelector('[name="purchase[purchase_date]"]')
    const policyField = form.querySelector('[name="purchase[store_policy_id]"]')
    const statusField = form.querySelector('[name="purchase[status]"]')

    if (combinedName) setField("purchase[item_name]", combinedName)
    if (combinedPrice !== null) setField("purchase[price]", Number(combinedPrice).toFixed(2))
    if (this.parsed.purchaseDate) {
      setField("purchase[purchase_date]", this.parsed.purchaseDate)
    } else if (dateField && dateField.value && dateField.value === this.initialPurchaseDate) {
      // Do not silently keep the form's default today's date when the email had no purchase date.
      setField("purchase[purchase_date]", "")
    }

    if (this.selectedPolicyId && policyField) {
      const hasOption = Array.from(policyField.options || []).some(option => String(option.value) === String(this.selectedPolicyId))
      if (hasOption) setField("purchase[store_policy_id]", String(this.selectedPolicyId))
      else if (policyField.value) setField("purchase[store_policy_id]", "")
    } else if (policyField && policyField.value) {
      // A new extraction with no confirmed match must not silently keep an earlier policy.
      setField("purchase[store_policy_id]", "")
    }

    if (statusField && !statusField.value) {
      const active = Array.from(statusField.options || []).find(option => option.value === "active")
      if (active) setField("purchase[status]", "active")
    }

    const missing = []
    if (!itemField?.value || !itemField.value.trim()) missing.push({ label: "item name", field: itemField })
    if (!dateField?.value) missing.push({ label: "purchase date", field: dateField })
    if (!policyField?.value) missing.push({ label: "store policy", field: policyField })
    if (statusField && !statusField.value) missing.push({ label: "status", field: statusField })

    if (missing.length) {
      this.notify(`Please complete: ${missing.map(entry => entry.label).join(", ")}`)
      this.revealField(missing[0].field)
      return
    }

    if (typeof form.checkValidity === "function" && !form.checkValidity()) {
      const invalidField = typeof form.querySelector === "function" ? form.querySelector(":invalid") : null
      this.notify("Please check the highlighted field before saving.")
      if (invalidField) {
        this.revealField(invalidField)
      } else if (typeof form.reportValidity === "function") {
        form.reportValidity()
      }
      return
    }

    const submitter = Array.from(form.querySelectorAll('input[type="submit"], button[type="submit"]')).find(button =>
      !button.disabled && !button.hidden && !button.hasAttribute("formaction") && button.type === "submit"
    )
    const actionLabel = (submitter?.textContent || submitter?.value || "").trim() || "Add Purchase"
    this.notify(`All details filled. Click ${actionLabel} to save.`)
    const summary = form.querySelector?.(".rc-save-summary")
    if (summary) {
      try {
        summary.scrollIntoView?.({ block: "center" })
      } catch (_) {
        // Scrolling is optional.
      }
      this.highlightElement(summary, { summary: true })
    }
  }
}
