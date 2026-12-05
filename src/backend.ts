// Lumi's Keyword Atelier — backend worker.
// Owns the LLM round trip (spindle.generate.raw), lorebook reads/writes
// (spindle.world_books), connection listing (spindle.connections), and durable
// checkpoint/undo state (spindle.userStorage).
// The frontend only renders; every mutation happens here.

import {
  DEFAULT_OPTIONS,
  SYSTEM_PROMPT,
  batchKeywords,
  buildYamlInput,
  clampBatchSize,
  clampTimeout,
  extractResultText,
  fingerprintEntries,
  normalizeKeyword,
  parseYamlTranslations,
  planEntryUpdates,
  scanEntries,
  splitBatch,
  arraysEqual,
} from './translator-core'
import type { KeywordItem, ScanResult, TranslatorEntryLike, TranslatorOptions } from './translator-core'

declare const spindle: import('lumiverse-spindle-types').SpindleAPI

const CHECKPOINT_PATH = 'atelier/checkpoint.json'
const UNDO_PATH = 'atelier/undo.json'
const UNDO_HISTORY_LIMIT = 8
const PAGE_SIZE = 200

interface Checkpoint {
  version: 1
  jobId: string
  bookId: string
  bookName: string
  fingerprint: string
  options: TranslatorOptions
  /** Connection the LLM calls bill to; set for checkpoints created on 1.4.0+. */
  connectionId?: string
  connectionName?: string
  connectionProvider?: string
  connectionModel?: string
  keywords: KeywordItem[]
  done: Record<string, { en: string; id: string }>
  startedAt: number
  updatedAt: number
}

interface ConnectionMeta {
  id: string
  name: string
  provider: string
  model: string
  is_default: boolean
}

interface UndoChange {
  entryId: string
  before: { key: string[]; keysecondary: string[] }
  after: { key: string[]; keysecondary: string[] }
}

interface UndoRecord {
  id: string
  at: number
  bookId: string
  bookName: string
  changes: UndoChange[]
}

interface ReviewItem {
  id: string
  text: string
  translation: string
  primary: boolean
  secondary: boolean
  entryCount: number
  changed: boolean
}

interface RunState {
  jobId: string
  userId: string
  controller: AbortController
  cancelled: boolean
}

const runs = new Map<string, RunState>()

function log(level: 'info' | 'warn' | 'error', message: string, detail?: unknown): void {
  const detailText = detail === undefined ? '' : ` — ${detail instanceof Error ? detail.message : String(detail)}`
  const line = `[Atelier] ${message}${detailText}`
  if (level === 'error') spindle.log.error(line)
  else if (level === 'warn') spindle.log.warn(line)
  else spindle.log.info(line)
}

function requirePermission(permission: string): void {
  if (!spindle.permissions.has(permission)) {
    throw new Error(`PERMISSION_DENIED:${permission} — berikan izin ini di panel Spindle untuk memakai Atelier.`)
  }
}

function errorMessage(error: unknown): string {
  return String((error as { message?: unknown })?.message || error || 'Kesalahan tidak diketahui')
}

function isInvalidFormat(error: unknown): boolean {
  return Boolean((error as { invalidFormat?: unknown })?.invalidFormat)
}

function isAbortError(error: unknown): boolean {
  return String((error as { name?: unknown })?.name ?? '') === 'AbortError'
}

const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))

async function readCheckpoint(userId: string): Promise<Checkpoint | null> {
  try {
    const value = await spindle.userStorage.getJson<Checkpoint | null>(CHECKPOINT_PATH, { fallback: null, userId })
    return value && typeof value === 'object' && value.version === 1 ? value : null
  } catch (error) {
    log('warn', 'Checkpoint tidak dapat dibaca; dianggap tidak ada.', error)
    return null
  }
}

async function writeCheckpoint(checkpoint: Checkpoint, userId: string): Promise<void> {
  checkpoint.updatedAt = Date.now()
  await spindle.userStorage.setJson(CHECKPOINT_PATH, checkpoint, { userId })
}

async function readUndo(userId: string): Promise<UndoRecord[]> {
  try {
    const value = await spindle.userStorage.getJson<UndoRecord[]>(UNDO_PATH, { fallback: [], userId })
    return Array.isArray(value) ? value.filter(item => item && typeof item === 'object') : []
  } catch (error) {
    log('warn', 'Riwayat undo tidak dapat dibaca; dianggap kosong.', error)
    return []
  }
}

async function writeUndo(records: UndoRecord[], userId: string): Promise<void> {
  while (records.length > UNDO_HISTORY_LIMIT) records.shift()
  await spindle.userStorage.setJson(UNDO_PATH, records, { userId })
}

async function listAllEntries(bookId: string, userId: string): Promise<TranslatorEntryLike[]> {
  const rows: TranslatorEntryLike[] = []
  for (;;) {
    const page = await spindle.world_books.entries.list(bookId, { limit: PAGE_SIZE, offset: rows.length, userId })
    for (const row of page.data ?? []) rows.push(row as TranslatorEntryLike)
    if (!page.data?.length || rows.length >= (page.total ?? rows.length)) break
  }
  return rows
}

function send(payload: Record<string, unknown>, userId: string): void {
  spindle.sendToFrontend(payload, userId || undefined)
}

function reply(requestId: string, userId: string, ok: boolean, payload?: unknown, error?: string): void {
  send({ type: 'lkt_reply', requestId, ok, ...(ok ? { payload } : { error: error ?? 'Kesalahan tidak diketahui' }) }, userId)
}

function buildReviewItems(keywords: readonly KeywordItem[], done: Checkpoint['done']): ReviewItem[] {
  return keywords.map(keyword => {
    const result = done[keyword.id]
    const translation = result ? result.id : keyword.text
    return {
      id: keyword.id,
      text: keyword.text,
      translation,
      primary: keyword.primary,
      secondary: keyword.secondary,
      entryCount: keyword.entryCount,
      changed: normalizeKeyword(translation) !== normalizeKeyword(keyword.text),
    }
  })
}

async function translateBatch(batch: readonly KeywordItem[], options: TranslatorOptions, outerSignal: AbortSignal, userId: string, conn: { id: string; name: string; provider: string; model: string }): Promise<string[]> {
  // Host reality check: worker-host builds `provider: input.provider || ""` for
  // raw requests. Without connection_id the generation service receives an
  // empty provider and throws "Unknown provider:" — the exact v1.3.2 bug.
  const connectionId = conn.id
  const connectionName = conn.name
  if (!connectionId) throw new Error('Koneksi AI belum dipilih — pilih koneksi di atelier dulu.')
  if (!conn.model) throw new Error(`Koneksi "${connectionName}" tidak punya model. Isi model di panel Connections Lumiverse.`)
  const timeoutMs = Math.max(15, options.timeoutSec) * 1000
  for (let attempt = 1; ; attempt++) {
    const controller = new AbortController()
    const onAbort = () => controller.abort()
    if (outerSignal.aborted) controller.abort()
    outerSignal.addEventListener('abort', onAbort, { once: true })
    let timer: ReturnType<typeof setTimeout> | undefined
    // Hard deadline: a host that ignores the AbortSignal must not leave the run
    // (and the `runs` lock) hanging forever.
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort()
        reject(Object.assign(new Error(`Model tidak menjawab dalam ${Math.round(timeoutMs / 1000)} detik (koneksi "${connectionName}"). Naikkan Timeout atau kecilkan ukuran batch.`), { timedOut: true }))
      }, timeoutMs)
    })
    try {
      const call = spindle.generate.raw({
        type: 'raw',
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: buildYamlInput(batch) },
        ],
        parameters: { temperature: 0.3 },
        // Routes the call through the user's chosen Lumiverse connection.
        connection_id: connectionId,
        // Host reality check (v1.4.1 bug): with only connection_id the raw path sent an
        // EMPTY model upstream — Gemini answered 404 Not Found, OpenAI-compatible/Ollama
        // answered 400 "unknown provider for model". Name both explicitly.
        provider: conn.provider,
        model: conn.model,
        // Operator-scoped extensions must name the user whose connection the
        // LLM call bills to; the host rejects anonymous requests otherwise.
        userId,
        signal: controller.signal,
      }) as Promise<unknown>
      call.catch(() => { /* losing the race to `deadline` must not become an unhandled rejection */ })
      const result = await Promise.race([call, deadline])
      try {
        return parseYamlTranslations(result, batch)
      } catch (error) {
        if (isInvalidFormat(error)) {
          const finish = (result as { finish_reason?: unknown } | null)?.finish_reason
          log('warn', `Parse gagal (finish_reason=${String(finish ?? '?')}, ${batch.length} item). Awal respons: ${extractResultText(result).slice(0, 200).replace(/\s+/g, ' ')}`, error)
        }
        throw error
      }
    } catch (error) {
      if (outerSignal.aborted || isInvalidFormat(error) || (error as { timedOut?: unknown })?.timedOut) throw error
      if (attempt < 2) {
        log('warn', `Panggilan LLM gagal (percobaan ${attempt}); mencoba lagi sekali.`, error)
        await sleep(1500)
        continue
      }
      // Name the connection and surface the host's own reason — "gagal" alone is undebuggable.
      throw new Error(`Panggilan ke koneksi "${connectionName}" gagal: ${errorMessage(error)}`)
    } finally {
      clearTimeout(timer)
      outerSignal.removeEventListener('abort', onAbort)
    }
  }
}

async function runTranslation(run: RunState, checkpoint: Checkpoint): Promise<void> {
  const options = checkpoint.options
  const pending = checkpoint.keywords.filter(keyword => !checkpoint.done[keyword.id])
  const batches = batchKeywords(pending, options.batchSize)
  const startedAt = checkpoint.startedAt
  try {
    for (let index = 0; index < batches.length; index++) {
      if (run.cancelled) break
      const queue: KeywordItem[][] = [batches[index]]
      while (queue.length > 0) {
        if (run.cancelled) break
        const current = queue.shift() as KeywordItem[]
        try {
          const translations = await translateBatch(current, options, run.controller.signal, run.userId, {
            id: checkpoint.connectionId ?? '',
            name: checkpoint.connectionName ?? checkpoint.connectionId ?? '',
            provider: checkpoint.connectionProvider ?? '',
            model: checkpoint.connectionModel ?? '',
          })
          translations.forEach((translation, position) => {
            checkpoint.done[current[position].id] = { en: current[position].text, id: translation }
          })
          await writeCheckpoint(checkpoint, run.userId)
          send({
            type: 'lkt_progress',
            jobId: run.jobId,
            done: Object.keys(checkpoint.done).length,
            total: checkpoint.keywords.length,
            batchIndex: index + 1,
            batchCount: batches.length,
            elapsedMs: Date.now() - startedAt,
            keyword: current[current.length - 1]?.text ?? '',
          }, run.userId)
        } catch (error) {
          if (run.cancelled || isAbortError(error)) throw error
          if (isInvalidFormat(error) && current.length > 1) {
            log('warn', `Format YAML gagal; batch dipecah dua dan dicoba ulang (${current.length} item).`)
            queue.unshift(...splitBatch(current))
            continue
          }
          if (isInvalidFormat(error)) {
            throw new Error(`Model tidak mengembalikan terjemahan yang valid untuk "${current[0]?.text ?? '?'}" (${errorMessage(error)}). Coba model lain; detail respons ada di log server.`)
          }
          throw error
        }
      }
      if (run.cancelled) break
    }
    if (run.cancelled) {
      send({ type: 'lkt_stopped', jobId: run.jobId }, run.userId)
      return
    }
    send({
      type: 'lkt_review',
      jobId: run.jobId,
      items: buildReviewItems(checkpoint.keywords, checkpoint.done),
      bookId: checkpoint.bookId,
      bookName: checkpoint.bookName,
      options,
    }, run.userId)
  } catch (error) {
    if (!run.cancelled) {
      log('error', 'Proses terjemahan berhenti karena kesalahan.', error)
      send({ type: 'lkt_error', jobId: run.jobId, message: errorMessage(error) }, run.userId)
    } else {
      send({ type: 'lkt_stopped', jobId: run.jobId }, run.userId)
    }
  } finally {
    runs.delete(run.jobId)
  }
}

interface FrontendMessage {
  type?: unknown
  requestId?: unknown
  [key: string]: unknown
}

async function handleScan(message: FrontendMessage, userId: string): Promise<unknown> {
  requirePermission('world_books')
  const bookId = String(message.bookId ?? '')
  if (!bookId) throw new Error('bookId wajib diisi.')
  const book = await spindle.world_books.get(bookId, userId)
  if (!book) throw new Error('Lorebook tidak ditemukan.')
  const options: TranslatorOptions = {
    primary: message.primary !== false,
    secondary: message.secondary !== false,
    preserve: message.preserve !== false,
    batchSize: clampBatchSize(message.batchSize),
    timeoutSec: clampTimeout(message.timeoutSec),
  }
  const entries = await listAllEntries(bookId, userId)
  const scan: ScanResult = scanEntries(entries, options)
  return {
    book: { id: book.id, name: book.name },
    keywords: scan.keywords,
    stats: {
      entriesTotal: scan.entriesTotal,
      candidates: scan.candidates,
      skippedDisabled: scan.skippedDisabled,
      skippedRegex: scan.skippedRegex,
      skippedSecondaryLogic: scan.skippedSecondaryLogic,
    },
  }
}

async function handleStart(message: FrontendMessage, userId: string): Promise<unknown> {
  requirePermission('world_books')
  requirePermission('generation')
  const bookId = String(message.bookId ?? '')
  if (!bookId) throw new Error('bookId wajib diisi.')
  const connectionId = String(message.connectionId ?? '').trim()
  if (!connectionId) throw new Error('Pilih koneksi AI dulu — Atelier tidak tahu harus meminjam model siapa.')
  if (runs.size > 0) throw new Error('Masih ada proses terjemahan yang berjalan.')
  const connection = await getConnectionProfile(connectionId, userId)
  const connectionName = connection.name || connectionId
  const options: TranslatorOptions = {
    primary: message.primary !== false,
    secondary: message.secondary !== false,
    preserve: message.preserve !== false,
    batchSize: clampBatchSize(message.batchSize),
    timeoutSec: clampTimeout(message.timeoutSec),
  }
  const book = await spindle.world_books.get(bookId, userId)
  if (!book) throw new Error('Lorebook tidak ditemukan.')
  const entries = await listAllEntries(bookId, userId)
  const fingerprint = fingerprintEntries(entries)
  let checkpoint: Checkpoint

  if (message.resume === true) {
    const existing = await readCheckpoint(userId)
    if (!existing) throw new Error('Tidak ada checkpoint untuk dilanjutkan.')
    if (existing.bookId !== bookId) throw new Error('Checkpoint milik lorebook lain. Hapus checkpoint dulu.')
    if (existing.fingerprint !== fingerprint) {
      throw new Error('Lorebook berubah sejak checkpoint dibuat. Hapus checkpoint lalu mulai ulang.')
    }
    checkpoint = existing
    checkpoint.options = options
    // Re-resolve the connection on every start: the user may have switched
    // connections since the checkpoint was written, or the checkpoint comes
    // from ≤1.3.2 which had no connection field at all.
    checkpoint.connectionId = connectionId
    checkpoint.connectionName = connectionName
    checkpoint.connectionProvider = connection.provider
    checkpoint.connectionModel = connection.model
    log('info', `Checkpoint dilanjutkan: ${Object.keys(checkpoint.done).length}/${checkpoint.keywords.length} keyword.`)
  } else {
    const scan = scanEntries(entries, options)
    if (!scan.keywords.length) throw new Error('Tidak ada keyword kandidat di lorebook ini.')
    checkpoint = {
      version: 1,
      jobId: String(message.jobId ?? crypto.randomUUID()),
      bookId,
      bookName: book.name,
      fingerprint,
      options,
      connectionId,
      connectionName,
      connectionProvider: connection.provider,
      connectionModel: connection.model,
      keywords: scan.keywords,
      done: {},
      startedAt: Date.now(),
      updatedAt: Date.now(),
    }
    await writeCheckpoint(checkpoint, userId)
  }

  const run: RunState = { jobId: checkpoint.jobId, userId, controller: new AbortController(), cancelled: false }
  runs.set(run.jobId, run)
  // Deferred so the lkt_start reply is sent before any lkt_error/lkt_progress; the
  // other order leaves the UI stuck on the progress screen with the error lost.
  setTimeout(() => { void runTranslation(run, checkpoint) }, 0)
  return {
    jobId: run.jobId,
    total: checkpoint.keywords.length,
    done: Object.keys(checkpoint.done).length,
    bookName: checkpoint.bookName,
    connectionName,
  }
}

async function handleCommit(message: FrontendMessage, userId: string): Promise<unknown> {
  requirePermission('world_books')
  const bookId = String(message.bookId ?? '')
  const items = Array.isArray(message.items) ? message.items as Array<Record<string, unknown>> : []
  if (!bookId || !items.length) throw new Error('Tidak ada perubahan untuk disimpan.')
  const options: TranslatorOptions = {
    primary: message.primary !== false,
    secondary: message.secondary !== false,
    preserve: message.preserve !== false,
    batchSize: DEFAULT_OPTIONS.batchSize,
    timeoutSec: DEFAULT_OPTIONS.timeoutSec,
  }
  const translations = new Map<string, string>()
  for (const item of items) {
    const text = String(item.text ?? '').trim()
    const translation = String(item.translation ?? '').trim()
    if (!text || !translation) continue
    translations.set(normalizeKeyword(text), translation)
  }
  if (!translations.size) throw new Error('Tidak ada terjemahan yang diterima.')

  const entries = await listAllEntries(bookId, userId)
  const plan = planEntryUpdates(entries, translations, options)
  if (!plan.updates.length) {
    await spindle.userStorage.delete(CHECKPOINT_PATH, userId).catch(() => {})
    return {
      undoId: null,
      changedEntries: 0,
      plannedEntries: 0,
      untouchedEntries: plan.stats.untouchedEntries,
      skippedRegex: plan.stats.skippedRegex,
      skippedSecondaryLogic: plan.stats.skippedSecondaryLogic,
    }
  }

  const book = await spindle.world_books.get(bookId, userId)
  const undoRecord: UndoRecord = {
    id: crypto.randomUUID(),
    at: Date.now(),
    bookId,
    bookName: book?.name ?? bookId,
    changes: [],
  }
  let applied = 0
  for (const update of plan.updates) {
    try {
      const after = {
        key: update.key ?? update.before.key,
        keysecondary: update.keysecondary ?? update.before.keysecondary,
      }
      await spindle.world_books.entries.update(update.entryId, {
        ...(update.key ? { key: update.key } : {}),
        ...(update.keysecondary ? { keysecondary: update.keysecondary } : {}),
      }, userId)
      undoRecord.changes.push({ entryId: update.entryId, before: update.before, after })
      applied++
    } catch (error) {
      log('error', `Gagal menyimpan entry ${update.entryId} (${applied}/${plan.updates.length} sudah tersimpan).`, error)
      if (undoRecord.changes.length) await writeUndo([...(await readUndo(userId)), undoRecord], userId)
      throw new Error(`Commit berhenti di tengah: ${errorMessage(error)}. Gunakan Undo untuk memulihkan ${undoRecord.changes.length} entry yang sudah berubah.`)
    }
  }
  if (undoRecord.changes.length) await writeUndo([...(await readUndo(userId)), undoRecord], userId)
  await spindle.userStorage.delete(CHECKPOINT_PATH, userId).catch(error => log('warn', 'Checkpoint tidak dapat dihapus.', error))
  log('info', `Commit selesai: ${applied} entry diperbarui (${undoRecord.bookName}).`)
  return {
    undoId: undoRecord.changes.length ? undoRecord.id : null,
    changedEntries: applied,
    plannedEntries: plan.updates.length,
    untouchedEntries: plan.stats.untouchedEntries,
    skippedRegex: plan.stats.skippedRegex,
    skippedSecondaryLogic: plan.stats.skippedSecondaryLogic,
  }
}

async function handleUndo(message: FrontendMessage, userId: string): Promise<unknown> {
  requirePermission('world_books')
  void message
  const records = await readUndo(userId)
  const record = records.pop()
  if (!record) throw new Error('Belum ada perubahan yang bisa di-undo.')
  let restored = 0
  let skipped = 0
  for (const change of record.changes) {
    try {
      const entry = await spindle.world_books.entries.get(change.entryId, userId)
      if (!entry) { skipped++; continue }
      const current = { key: entry.key ?? [], keysecondary: entry.keysecondary ?? [] }
      if (arraysEqual(current.key, change.after.key) && arraysEqual(current.keysecondary, change.after.keysecondary)) {
        await spindle.world_books.entries.update(change.entryId, { key: change.before.key, keysecondary: change.before.keysecondary }, userId)
        restored++
      } else {
        skipped++
      }
    } catch (error) {
      skipped++
      log('warn', `Undo entry ${change.entryId} gagal; item dilewati.`, error)
    }
  }
  await writeUndo(records, userId)
  return { restored, skipped, bookName: record.bookName, at: record.at }
}

// Host reality check: the SDK declares SpindleAPI.connections fully (list/get
// with an optional userId), but older hosts may not implement the surface.
// Cast defensively and fail loud with an actionable message instead of a TypeError.
async function getConnectionProfile(connectionId: string, userId: string): Promise<{ id: string; name: string; provider: string; model: string }> {
  const api = (spindle as unknown as { connections?: { get?: (id: string, userId?: string) => Promise<unknown> } }).connections
  if (!api || typeof api.get !== 'function') {
    throw new Error('API koneksi tidak tersedia di host Spindle ini — perbarui Lumiverse ke versi terbaru.')
  }
  const row = await api.get(connectionId, userId) as { id?: unknown; name?: unknown; provider?: unknown; model?: unknown } | null
  if (!row || typeof row.id !== 'string' || !row.id) {
    throw new Error('Koneksi AI tidak ditemukan (mungkin sudah dihapus). Muat ulang daftar koneksi di atelier.')
  }
  return {
    id: row.id,
    name: typeof row.name === 'string' && row.name.trim() ? row.name : row.id,
    provider: typeof row.provider === 'string' ? row.provider : '',
    model: typeof row.model === 'string' ? row.model.trim() : '',
  }
}

async function handleConnections(message: FrontendMessage, userId: string): Promise<unknown> {
  void message
  requirePermission('generation')
  const api = (spindle as unknown as { connections?: { list?: (userId?: string) => Promise<unknown> } }).connections
  if (!api || typeof api.list !== 'function') {
    throw new Error('API koneksi tidak tersedia di host Spindle ini — perbarui Lumiverse ke versi terbaru.')
  }
  // Operator-scoped installs must pass userId explicitly (same rule as world_books).
  const raw: unknown = await api.list(userId)
  // Accept both the plain-array host shape and the SDK's {data,total} shape.
  const rows: unknown[] = Array.isArray(raw)
    ? raw
    : Array.isArray((raw as { data?: unknown })?.data) ? (raw as { data: unknown[] }).data : []
  const connections: ConnectionMeta[] = []
  for (const row of rows) {
    const conn = row as { id?: unknown; name?: unknown; provider?: unknown; model?: unknown; is_default?: unknown } | null
    const id = typeof conn?.id === 'string' ? conn.id : ''
    if (!id) continue
    connections.push({
      id,
      name: typeof conn?.name === 'string' && conn.name.trim() ? conn.name : id,
      provider: typeof conn?.provider === 'string' ? conn.provider : '',
      model: typeof conn?.model === 'string' ? conn.model : '',
      is_default: conn?.is_default === true,
    })
  }
  return { connections }
}

async function handleState(message: FrontendMessage, userId: string): Promise<unknown> {
  void message
  const checkpoint = await readCheckpoint(userId)
  const undo = await readUndo(userId)
  let permissions: { world_books: boolean; generation: boolean } = { world_books: false, generation: false }
  try {
    permissions = {
      world_books: spindle.permissions.has('world_books'),
      generation: spindle.permissions.has('generation'),
    }
  } catch (error) {
    log('warn', 'permissions API tidak tersedia; fitur ditampilkan terkunci.', error)
  }
  return {
    checkpoint: checkpoint ? {
      jobId: checkpoint.jobId,
      bookId: checkpoint.bookId,
      bookName: checkpoint.bookName,
      connectionId: checkpoint.connectionId ?? null,
      connectionName: checkpoint.connectionName ?? null,
      done: Object.keys(checkpoint.done).length,
      total: checkpoint.keywords.length,
      startedAt: checkpoint.startedAt,
    } : null,
    undoCount: undo.length,
    lastUndo: undo.length ? { bookName: undo[undo.length - 1].bookName, at: undo[undo.length - 1].at } : null,
    permissions,
  }
}

async function handleExport(message: FrontendMessage, userId: string): Promise<unknown> {
  void message
  const checkpoint = await readCheckpoint(userId)
  const undo = await readUndo(userId)
  return { exportedAt: new Date().toISOString(), checkpoint, undo }
}

async function handleDiscard(message: FrontendMessage, userId: string): Promise<unknown> {
  void message
  await spindle.userStorage.delete(CHECKPOINT_PATH, userId)
  return { discarded: true }
}

async function handleFrontendMessage(payload: unknown, userId: string): Promise<void> {
  const message = (payload && typeof payload === 'object' ? payload : {}) as FrontendMessage
  const type = String(message.type ?? '')
  // Foreign payloads belong to other features; only route the atelier protocol.
  if (!type.startsWith('lkt_')) return
  const requestId = String(message.requestId ?? '')
  try {
    if (!userId) throw new Error('userId tidak diterima dari host. Pastikan extension dijalankan lewat sesi user yang aktif.')
    let result: unknown
    switch (type) {
      case 'lkt_state': result = await handleState(message, userId); break
      case 'lkt_connections': result = await handleConnections(message, userId); break
      case 'lkt_scan': result = await handleScan(message, userId); break
      case 'lkt_start': result = await handleStart(message, userId); break
      case 'lkt_commit': result = await handleCommit(message, userId); break
      case 'lkt_undo': result = await handleUndo(message, userId); break
      case 'lkt_export': result = await handleExport(message, userId); break
      case 'lkt_discard': result = await handleDiscard(message, userId); break
      case 'lkt_cancel': {
        const jobId = String(message.jobId ?? '')
        const run = runs.get(jobId)
        if (run) {
          run.cancelled = true
          run.controller.abort()
        }
        result = { cancelled: Boolean(run) }
        break
      }
      default: throw new Error(`Pesan Atelier tidak dikenal: ${type}`)
    }
    reply(requestId, userId, true, result)
  } catch (error) {
    log('error', `Pesan ${type} gagal.`, error)
    reply(requestId, userId, false, undefined, errorMessage(error))
  }
}

spindle.onFrontendMessage((payload: unknown, userId: string) => {
  void handleFrontendMessage(payload, userId)
})

log('info', 'Lumi Keyword Atelier siap.')
