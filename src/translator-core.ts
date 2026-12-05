// Pure translation-planning logic for Lumi's Keyword Atelier.
// Host-agnostic on purpose: no `spindle` global, no DOM — the backend worker
// and the smoke tests import this file directly.

export interface TranslatorEntryLike {
  id: string
  uid: string
  key: string[]
  keysecondary: string[]
  comment: string
  disabled: boolean
  selective: boolean
  use_regex: boolean
  selective_logic: number
}

export interface TranslatorOptions {
  primary: boolean
  secondary: boolean
  preserve: boolean
  batchSize: number
  timeoutSec: number
}

export const DEFAULT_OPTIONS: TranslatorOptions = {
  primary: true,
  secondary: true,
  preserve: true,
  batchSize: 8,
  timeoutSec: 180,
}

export const MAX_BATCH_SIZE = 5000

// SillyTavern-compatible secondary-key logic numbers (Lumiverse is
// ST-migration compatible; WorldBookEntryDTO.selective_logic is numeric).
// Alias keywords are only added for AND_ANY (0) and NOT_ANY (2); NOT_ALL (1)
// and unknown values keep their secondary keys untouched so matching rules
// can never silently change.
export const SECONDARY_LOGIC_ALIAS_SAFE = new Set([0, 2])

export interface KeywordItem {
  /** Batch id used in the YAML round trip, e.g. "001". */
  id: string
  /** Original trimmed keyword text. */
  text: string
  primary: boolean
  secondary: boolean
  entryCount: number
}

export interface KeywordBinding {
  keywordId: string
  entryIds: string[]
  field: 'primary' | 'secondary'
}

export interface ScanResult {
  keywords: KeywordItem[]
  bindings: KeywordBinding[]
  entriesTotal: number
  candidates: number
  skippedDisabled: number
  skippedRegex: number
  skippedSecondaryLogic: number
}

export interface EntryUpdate {
  entryId: string
  before: { key: string[]; keysecondary: string[] }
  key?: string[]
  keysecondary?: string[]
}

export interface PlanStats {
  changedEntries: number
  untouchedEntries: number
  skippedRegex: number
  skippedSecondaryLogic: number
}

export interface UpdatePlan {
  updates: EntryUpdate[]
  stats: PlanStats
}

export function normalizeKeyword(value: unknown): string {
  return String(value ?? '').normalize('NFKC').trim().toLocaleLowerCase()
}

export function looksLikeRegex(value: unknown): boolean {
  return /^\/(?:\\.|[^/])+\/[dgimsuvy]*$/.test(String(value).trim())
}

export function isKeywordCandidate(value: unknown): boolean {
  return typeof value === 'string' && value.trim().length > 0 && !looksLikeRegex(value) && /[a-z]/i.test(value)
}

export function clampBatchSize(raw: unknown, fallback = DEFAULT_OPTIONS.batchSize): number {
  const parsed = Number.parseInt(String(raw ?? ''), 10)
  if (!Number.isFinite(parsed)) return fallback
  return Math.max(1, Math.min(parsed, MAX_BATCH_SIZE))
}

export function clampTimeout(raw: unknown, fallback = DEFAULT_OPTIONS.timeoutSec): number {
  const parsed = Number.parseInt(String(raw ?? ''), 10)
  if (!Number.isFinite(parsed)) return fallback
  return Math.max(15, Math.min(parsed, 1800))
}

export function scanEntries(entries: readonly TranslatorEntryLike[], options: TranslatorOptions): ScanResult {
  const byNorm = new Map<string, KeywordItem>()
  const bindings = new Map<string, KeywordBinding>()
  let entriesTotal = 0
  let skippedDisabled = 0
  let skippedRegex = 0
  let skippedSecondaryLogic = 0

  const record = (raw: string, entryId: string, field: 'primary' | 'secondary') => {
    const norm = normalizeKeyword(raw)
    let item = byNorm.get(norm)
    if (!item) {
      item = { id: '', text: raw.trim(), primary: false, secondary: false, entryCount: 0 }
      byNorm.set(norm, item)
    }
    if (field === 'primary') item.primary = true
    else item.secondary = true
    const key = `${norm}\u0000${field}`
    let binding = bindings.get(key)
    if (!binding) {
      binding = { keywordId: norm, entryIds: [], field }
      bindings.set(key, binding)
    }
    if (!binding.entryIds.includes(entryId)) {
      binding.entryIds.push(entryId)
      item.entryCount++
    }
  }

  for (const entry of entries) {
    entriesTotal++
    if (entry.disabled) { skippedDisabled++; continue }
    if (entry.use_regex) { skippedRegex++; continue }
    if (options.primary) {
      for (const keyword of entry.key ?? []) if (isKeywordCandidate(keyword)) record(keyword, entry.id, 'primary')
    }
    if (options.secondary && entry.selective && SECONDARY_LOGIC_ALIAS_SAFE.has(entry.selective_logic)) {
      for (const keyword of entry.keysecondary ?? []) if (isKeywordCandidate(keyword)) record(keyword, entry.id, 'secondary')
    } else if (options.secondary && entry.selective && !SECONDARY_LOGIC_ALIAS_SAFE.has(entry.selective_logic)) {
      skippedSecondaryLogic++
    }
  }

  const keywords = [...byNorm.values()].sort((a, b) => a.text.localeCompare(b.text))
  keywords.forEach((item, index) => { item.id = String(index + 1).padStart(3, '0') })
  const normById = new Map(keywords.map(item => [normalizeKeyword(item.text), item.id]))
  const resolved: KeywordBinding[] = []
  for (const binding of bindings.values()) {
    const keywordId = normById.get(binding.keywordId)
    if (!keywordId) continue
    resolved.push({ keywordId, entryIds: binding.entryIds, field: binding.field })
  }
  return {
    keywords,
    bindings: resolved,
    entriesTotal,
    candidates: keywords.length,
    skippedDisabled,
    skippedRegex,
    skippedSecondaryLogic,
  }
}

export function batchKeywords(keywords: readonly KeywordItem[], batchSize: number): KeywordItem[][] {
  if (!keywords.length) return []
  const size = batchSize > 0 ? Math.max(1, Math.floor(batchSize)) : keywords.length
  const batches: KeywordItem[][] = []
  for (let index = 0; index < keywords.length; index += size) batches.push(keywords.slice(index, index + size))
  return batches
}

/** A failed YAML response splits its batch in half; singles retry as-is. */
export function splitBatch(batch: readonly KeywordItem[]): KeywordItem[][] {
  if (batch.length <= 1) return [[...batch]]
  const middle = Math.ceil(batch.length / 2)
  return [[...batch.slice(0, middle)], [...batch.slice(middle)]]
}

function yamlQuote(value: string): string {
  return JSON.stringify(String(value ?? ''))
}

export function buildYamlInput(batch: readonly KeywordItem[]): string {
  const lines = ['items:']
  for (const keyword of batch) {
    lines.push(`  - id: ${yamlQuote(keyword.id)}`)
    lines.push(`    keyword: ${yamlQuote(keyword.text)}`)
  }
  return lines.join('\n')
}

export const SYSTEM_PROMPT = `You translate SillyTavern lorebook keywords from English into natural Bahasa Indonesia.
Return YAML only. Follow this exact structure for every item:
translations:
  - id: "001"
    text: "translated keyword"

Rules:
- Use the exact input ID for each item, exactly once. Do not add, remove, or merge items.
- Every result must have one id line and one text line, in that order.
- Always write text as a double-quoted YAML string on one line. Escape double quotes and backslashes correctly.
- Translate descriptive English words into concise, natural Bahasa Indonesia.
- Preserve proper names, character/place/faction names, fictional terms, acronyms, codes, and identifiers when translating them would be wrong.
- If the keyword is already Indonesian or should remain unchanged, return it unchanged.
- Keep the meaning specific to a keyword, not a sentence. Do not add explanations, Markdown fences, comments, or extra YAML fields.`

/** Defensive text extraction from a `spindle.generate` result (typed unknown). */
export function extractResultText(result: unknown): string {
  if (typeof result === 'string') return result
  if (result && typeof result === 'object') {
    const record = result as Record<string, unknown>
    if (typeof record.content === 'string') return record.content
    if (typeof record.text === 'string') return record.text
    if (Array.isArray(record.choices)) {
      const first = record.choices[0] as Record<string, unknown> | undefined
      const message = first?.message as Record<string, unknown> | undefined
      if (typeof message?.content === 'string') return message.content
      if (typeof first?.text === 'string') return first.text
    }
  }
  return ''
}

function yamlError(message: string): Error & { invalidFormat: true } {
  const error = new Error(message) as Error & { invalidFormat: true }
  error.invalidFormat = true
  return error
}

/** "001", "1", ' 1 ' and 1 all name the same item; models often drop the zero padding. */
function normalizeId(value: unknown): string {
  const text = String(value ?? '').trim().replace(/^["']|["']$/g, '').trim()
  return /^\d+$/.test(text) ? String(Number(text)) : text
}

/** Reads one YAML scalar from the start of `raw`; anything after a closing quote (comments, notes) is ignored. */
function parseYamlScalar(raw: string): string {
  const value = String(raw ?? '').trim()
  if (!value) return ''
  const double = value.match(/^"((?:\\.|[^"\\])*)"/)
  if (double) {
    try { return JSON.parse(`"${double[1]}"`) as string } catch { throw yamlError('Scalar YAML berpetik ganda tidak valid.') }
  }
  const single = value.match(/^'((?:''|[^'])*)'/)
  if (single) return single[1].replace(/''/g, "'")
  // Tolerate local models that omit quoting, but never accept folded scalars.
  if (/^[>|][+-]?$/.test(value)) throw yamlError('Format teks YAML multi-baris tidak didukung untuk keyword.')
  return value.replace(/\s+#.*$/, '').trim()
}

/** Pulls {id,text} pairs out of a JSON reply ({translations:[...]} or a bare array). */
function pairsFromJson(text: string): Array<[string, string]> | null {
  const start = text.search(/[\[{]/)
  if (start < 0) return null
  const close = text[start] === '[' ? ']' : '}'
  try {
    const parsed = JSON.parse(text.slice(start, text.lastIndexOf(close) + 1)) as unknown
    const rows = Array.isArray(parsed) ? parsed : (parsed as { translations?: unknown })?.translations
    if (!Array.isArray(rows)) return null
    const pairs: Array<[string, string]> = []
    for (const row of rows as Array<Record<string, unknown>>) {
      const value = row?.text ?? row?.translated ?? row?.translation
      if (row?.id !== undefined && typeof value === 'string') pairs.push([String(row.id), value])
    }
    return pairs.length ? pairs : null
  } catch { return null }
}

/**
 * Lenient translations parser. Scans line by line for `id:` followed by `text:`,
 * so preambles, code fences, trailing notes, comments, unpadded ids and JSON
 * replies all work. Throws an `invalidFormat` error only when items are missing
 * (the caller then splits the batch and retries).
 */
export function parseYamlTranslations(rawResult: unknown, batch: readonly KeywordItem[]): string[] {
  const text = extractResultText(rawResult).replace(/<think(?:ing)?>[\s\S]*?<\/think(?:ing)?>/gi, '').trim()
  if (!text) throw yamlError('Respons model kosong.')
  const found = new Map<string, string>()
  const put = (id: string, value: string) => {
    const key = normalizeId(id)
    const clean = value.trim()
    if (key && clean && !/[\r\n\t]/.test(clean) && !found.has(key)) found.set(key, clean)
  }
  let currentId: string | null = null
  for (const line of text.split(/\r?\n/)) {
    // A malformed scalar only loses that one item (it lands in `missing` and is retried), never the whole reply.
    try {
      const idMatch = line.match(/^\s*(?:-\s*)?["']?id["']?\s*:\s*(.+?)\s*$/i)
      if (idMatch) { currentId = parseYamlScalar(idMatch[1]); continue }
      const textMatch = line.match(/^\s*(?:-\s*)?["']?(?:text|translated|translation)["']?\s*:\s*(.+?)\s*$/i)
      if (textMatch && currentId !== null) { put(currentId, parseYamlScalar(textMatch[1])); currentId = null }
    } catch { currentId = null }
  }
  if (!found.size) for (const [id, value] of pairsFromJson(text) ?? []) put(id, value)
  if (!found.size) throw yamlError(`Respons tidak berisi pasangan id/text yang bisa dibaca. Awal respons: "${text.slice(0, 160).replace(/\s+/g, ' ')}"`)
  const missing = batch.filter(keyword => !found.has(normalizeId(keyword.id)))
  if (missing.length) {
    throw yamlError(`${missing.length}/${batch.length} item hilang dari hasil model (ID ${missing.slice(0, 5).map(k => k.id).join(', ')}).`)
  }
  return batch.map(keyword => found.get(normalizeId(keyword.id)) as string)
}

function stableStringify(value: unknown): string {
  return JSON.stringify(value)
}

/** Change-detection fingerprint of the entries a scan was built from. */
export function fingerprintEntries(entries: readonly TranslatorEntryLike[]): string {
  const compact = entries.map((entry, index) => [
    entry.id ?? null, index, entry.comment ?? '', entry.key ?? [], entry.keysecondary ?? [], entry.disabled ?? false,
  ])
  const text = stableStringify(compact)
  let h1 = 0x811c9dc5
  let h2 = 0x9e3779b9
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index)
    h1 = Math.imul(h1 ^ code, 0x01000193) >>> 0
    h2 = Math.imul(h2 ^ (code + index), 0x85ebca6b) >>> 0
  }
  return `${text.length}:${h1.toString(16)}:${h2.toString(16)}`
}

const sameArray = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((value, index) => value === b[index])

/**
 * Compute per-entry keyword-array updates for the accepted translations.
 * `translations` maps normalized keyword → accepted replacement.
 * - replace: each matching key string is swapped for its translation.
 * - preserve: translation values are appended once per entry (normalized dedupe).
 * Entries keep every other key untouched; regex/disabled entries are skipped.
 */
export function planEntryUpdates(
  entries: readonly TranslatorEntryLike[],
  translations: ReadonlyMap<string, string>,
  options: TranslatorOptions,
): UpdatePlan {
  const updates: EntryUpdate[] = []
  let untouchedEntries = 0
  let skippedRegex = 0
  let skippedSecondaryLogic = 0

  const applyArray = (values: readonly string[]): string[] | null => {
    if (options.preserve) {
      // Keep every existing key; append each accepted alias once (normalized dedupe).
      const present = new Set(values.map(normalizeKeyword))
      const additions: string[] = []
      for (const value of values) {
        const replacement = translations.get(normalizeKeyword(value))
        if (replacement === undefined) continue
        const norm = normalizeKeyword(replacement)
        if (present.has(norm) || additions.some(item => normalizeKeyword(item) === norm)) continue
        additions.push(replacement)
      }
      return additions.length ? [...values, ...additions] : null
    }
    let changed = false
    const next = values.map(value => {
      const replacement = translations.get(normalizeKeyword(value))
      if (replacement === undefined || replacement === value) return value
      changed = true
      return replacement
    })
    return changed ? next : null
  }

  for (const entry of entries) {
    if (entry.disabled || entry.use_regex) { if (entry.use_regex) skippedRegex++; untouchedEntries++; continue }
    const before = { key: [...(entry.key ?? [])], keysecondary: [...(entry.keysecondary ?? [])] }
    const nextKey = options.primary ? applyArray(before.key) : null
    const secondaryAllowed = options.secondary && entry.selective && SECONDARY_LOGIC_ALIAS_SAFE.has(entry.selective_logic)
    if (options.secondary && entry.selective && !secondaryAllowed) skippedSecondaryLogic++
    const nextSecondary = secondaryAllowed ? applyArray(before.keysecondary) : null
    if (!nextKey && !nextSecondary) { untouchedEntries++; continue }
    updates.push({
      entryId: entry.id,
      before,
      ...(nextKey ? { key: nextKey } : {}),
      ...(nextSecondary ? { keysecondary: nextSecondary } : {}),
    })
  }

  return {
    updates,
    stats: {
      changedEntries: updates.length,
      untouchedEntries,
      skippedRegex,
      skippedSecondaryLogic,
    },
  }
}

export { sameArray as arraysEqual }
