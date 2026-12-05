// Lumi's Keyword Atelier — frontend UI.
// A settings-menu launcher plus a host modal that walks the four screens:
// setup → progress → review → result. All lorebook reads/writes and LLM work
// happen in the backend worker; this file only renders state and routes it.

import type { SpindleFrontendContext } from 'lumiverse-spindle-types'
import { DEFAULT_OPTIONS, clampBatchSize, clampTimeout } from './translator-core'
import type { KeywordItem, TranslatorOptions } from './translator-core'

// Lucide PawPrint marks the atelier; see THIRD_PARTY_NOTICES.md.
const PAW = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="4" r="2"/><circle cx="18" cy="8" r="2"/><circle cx="20" cy="16" r="2"/><path d="M9 10a5 5 0 0 1 5 5v3.5a3.5 3.5 0 0 1-6.84 1.045Q6.52 17.48 4.46 16.84A3.5 3.5 0 0 1 5.5 10Z"/></svg>'
const REVIEW_PAGE_SIZE = 20
const CALL_TIMEOUT_MS = 180_000

interface BookMeta { id: string; name: string }
interface ConnectionMeta { id: string; name: string; provider: string; model: string; is_default: boolean }
interface ScanStats { entriesTotal: number; candidates: number; skippedDisabled: number; skippedRegex: number; skippedSecondaryLogic: number }
interface CheckpointInfo { jobId: string; bookId: string; bookName: string; connectionId: string | null; connectionName: string | null; done: number; total: number; startedAt: number }
interface StateInfo {
  checkpoint: CheckpointInfo | null
  undoCount: number
  lastUndo: { bookName: string; at: number } | null
  permissions: { world_books: boolean; generation: boolean }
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
interface CommitResult {
  undoId: string | null
  changedEntries: number
  plannedEntries: number
  untouchedEntries: number
  skippedRegex: number
  skippedSecondaryLogic: number
}
interface UndoResult { restored: number; skipped: number; bookName: string; at: number }

interface PendingCall {
  resolve: (payload: unknown) => void
  reject: (error: Error) => void
  timer: ReturnType<typeof setTimeout>
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

function button(label: string, ...variants: Array<'primary' | 'danger' | 'small'>): HTMLButtonElement {
  const suffix = variants.length ? ` ${variants.join(' ')}` : ''
  const node = el('button', `wiv-atelier-btn${suffix}`, label)
  node.type = 'button'
  return node
}

function callout(message: string, variant?: 'warn' | 'error' | 'ok'): HTMLDivElement {
  return el('div', `wiv-atelier-callout${variant ? ` ${variant}` : ''}`, message)
}

function option(text: string, value: string, selected = false): HTMLOptionElement {
  const node = document.createElement('option')
  node.value = value
  node.textContent = text
  node.selected = selected
  // The attribute mirrors the property so tests can assert the preselection
  // deterministically (linkedom's select.value getter is not writable).
  if (selected) node.setAttribute('selected', '')
  return node
}

function formatClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const minutes = Math.floor(total / 60)
  const seconds = total % 60
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
}

function formatWhen(at: number): string {
  try { return new Date(at).toLocaleString() } catch { return String(at) }
}

// Host reality check (staging): worldBooks.list() resolves to a plain WorldBook[]
// and ignores {limit,offset} — the SDK's paginated {data,total} shape is ahead of
// the host. Accept both shapes so the picker works on either host generation.
async function listAllBooks(ctx: SpindleFrontendContext): Promise<BookMeta[]> {
  const api = ctx.worldBooks as { list?: (options?: unknown) => Promise<unknown> } | undefined
  if (!api || typeof api.list !== 'function') throw new Error('API lorebook frontend tidak tersedia di host ini.')
  const raw: unknown = await api.list()
  const rows: unknown[] = Array.isArray(raw)
    ? raw
    : Array.isArray((raw as { data?: unknown })?.data) ? (raw as { data: unknown[] }).data : []
  const books: BookMeta[] = []
  for (const row of rows) {
    const book = row as { id?: unknown; name?: unknown } | null
    const id = typeof book?.id === 'string' ? book.id : ''
    if (!id) continue
    const name = typeof book?.name === 'string' && book.name.trim() ? book.name : id
    books.push({ id, name })
  }
  return books.sort((a, b) => a.name.localeCompare(b.name))
}

export function mountTranslatorSettings(
  ctx: SpindleFrontendContext,
  hooks: { activeBookIds: () => ReadonlySet<string> },
): () => void {
  if (typeof ctx.ui?.mount !== 'function') return () => {}
  const root = ctx.ui.mount('settings_extensions') as HTMLElement
  root.classList.add('wiv-settings', 'wiv-atelier-settings')
  root.setAttribute('lang', 'id')
  const heading = el('h3')
  heading.append(
    Object.assign(el('span', 'wiv-atelier-paw'), { innerHTML: PAW }),
    document.createTextNode("Lumi's Keyword Atelier"),
  )
  const description = el('p', 'wiv-atelier-desc', 'Terjemahan keyword lorebook EN → ID, diracik Lumi lewat koneksi aktifmu. Hanya array keyword yang disentuh.')
  const actions = el('div', 'wiv-atelier-actions')
  const openButton = button('Buka Atelier', 'primary')
  actions.append(openButton)
  const status = el('p', 'wiv-setting-status')
  status.setAttribute('role', 'status')
  root.append(heading, description, actions, status)

  let closeOpen: (() => void) | null = null
  openButton.addEventListener('click', () => {
    if (closeOpen) return
    status.textContent = ''
    try {
      closeOpen = openAtelier(ctx, hooks, () => { closeOpen = null })
    } catch (error) {
      console.warn('[World Info Visualizer] Atelier gagal dibuka:', error)
      status.textContent = 'Atelier gagal dibuka. Lihat konsol untuk detail.'
      closeOpen = null
    }
  })
  return () => {
    closeOpen?.()
    root.replaceChildren()
  }
}

function openAtelier(
  ctx: SpindleFrontendContext,
  hooks: { activeBookIds: () => ReadonlySet<string> },
  onClosed: () => void,
): () => void {
  const modal = ctx.ui.showModal({ title: "Lumi's Keyword Atelier", width: 620, maxHeight: 720, persistent: true })
  const root = modal.root
  root.classList.add('wiv-atelier')
  root.lang = 'id'

  // ── State ────────────────────────────────────────────────────────────────
  let disposed = false
  let screen: 'setup' | 'progress' | 'review' | 'result' = 'setup'
  const pending = new Map<string, PendingCall>()
  let state: StateInfo = {
    checkpoint: null, undoCount: 0, lastUndo: null,
    permissions: { world_books: false, generation: false },
  }
  let books: BookMeta[] = []
  let bookId = ''
  let connections: ConnectionMeta[] = []
  let connectionId = ''
  let scan: { keywords: KeywordItem[]; stats: ScanStats } | null = null
  const options: TranslatorOptions = { ...DEFAULT_OPTIONS }
  let run: {
    jobId: string; total: number; done: number; batchIndex: number; batchCount: number
    elapsedMs: number; lastKeyword: string; startedAt: number
  } | null = null
  let timer: ReturnType<typeof setInterval> | null = null
  let review: {
    items: ReviewItem[]; bookId: string; bookName: string; options: TranslatorOptions
    accepted: Set<string>; edits: Map<string, string>
    page: number; filter: 'all' | 'changed' | 'accepted' | 'skipped'; search: string
    saving: boolean
  } | null = null
  let report: CommitResult | null = null

  // ── Messaging ────────────────────────────────────────────────────────────
  const unsubscribe = ctx.onBackendMessage(payload => {
    if (disposed || !payload || typeof payload !== 'object') return
    const message = payload as Record<string, unknown>
    const type = String(message.type ?? '')
    if (type === 'lkt_reply') {
      const requestId = String(message.requestId ?? '')
      const waiting = pending.get(requestId)
      if (!waiting) return
      pending.delete(requestId)
      clearTimeout(waiting.timer)
      if (message.ok === true) waiting.resolve(message.payload)
      else waiting.reject(new Error(String(message.error ?? 'Permintaan gagal.')))
      return
    }
    if (type === 'lkt_progress') {
      if (!run || String(message.jobId ?? '') !== run.jobId) return
      run.done = Number(message.done ?? run.done)
      run.batchIndex = Number(message.batchIndex ?? run.batchIndex)
      run.batchCount = Number(message.batchCount ?? run.batchCount)
      run.elapsedMs = Number(message.elapsedMs ?? run.elapsedMs)
      run.lastKeyword = String(message.keyword ?? run.lastKeyword)
      render()
      return
    }
    if (type === 'lkt_review') {
      run = null
      stopTimer()
      review = {
        items: Array.isArray(message.items) ? message.items as ReviewItem[] : [],
        bookId: String(message.bookId ?? ''),
        bookName: String(message.bookName ?? ''),
        options: { ...(message.options as TranslatorOptions | undefined ?? options) },
        accepted: new Set(), edits: new Map(), page: 0, filter: 'all', search: '', saving: false,
      }
      for (const item of review.items) if (item.changed) review.accepted.add(item.id)
      screen = 'review'
      render()
      return
    }
    if (type === 'lkt_stopped') {
      run = null
      stopTimer()
      void refreshState()
      screen = 'setup'
      render()
      return
    }
    if (type === 'lkt_error') {
      run = null
      stopTimer()
      void refreshState()
      screen = 'setup'
      setupError = String(message.message ?? 'Proses gagal.')
      render()
    }
  })

  function call(payload: Record<string, unknown>): Promise<unknown> {
    const requestId = `lkt-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`
    return new Promise((resolve, reject) => {
      const timerId = setTimeout(() => {
        pending.delete(requestId)
        reject(new Error('Waktu tunggu backend habis.'))
      }, CALL_TIMEOUT_MS)
      pending.set(requestId, { resolve, reject, timer: timerId })
      try {
        ctx.sendToBackend({ ...payload, requestId })
      } catch (error) {
        clearTimeout(timerId)
        pending.delete(requestId)
        reject(error instanceof Error ? error : new Error(String(error)))
      }
    })
  }

  // ── Chrome ───────────────────────────────────────────────────────────────
  const brand = el('div', 'wiv-atelier-brand')
  brand.append(
    Object.assign(el('span', 'wiv-atelier-paw'), { innerHTML: PAW }),
    (() => {
      const wrap = el('div')
      wrap.append(
        el('div', 'wiv-atelier-name', "Lumi's Keyword Atelier"),
        el('div', 'wiv-atelier-tagline', 'Lorebook Keyword Translator · EN → ID'),
      )
      return wrap
    })(),
  )
  const body = el('div', 'wiv-atelier-body')
  const footer = el('div', 'wiv-atelier-footer')
  const footerLeft = el('div', 'wiv-atelier-footer-left')
  const footerRight = el('div', 'wiv-atelier-footer-right')
  footer.append(footerLeft, footerRight)
  root.append(brand, body, footer)

  let setupError = ''
  let stateError = ''
  let booksError = ''
  let booksLoaded = false
  let connectionsError = ''
  let connectionsLoaded = false
  let resultNote = ''

  function stopTimer(): void {
    if (timer !== null) { clearInterval(timer); timer = null }
  }

  // All three loads are independent: a failing one must surface in the UI, never
  // silently blank out a picker (that exact silence shipped as v1.3.0's bug, and
  // the missing connection pick shipped as v1.3.2's "Unknown provider:" error).
  function pickConnection(): string {
    // Keep an explicit user choice when it still exists, then the checkpoint's
    // connection, then the host default, then the first entry.
    if (connectionId && connections.some(conn => conn.id === connectionId)) return connectionId
    const remembered = state.checkpoint?.connectionId
    if (remembered && connections.some(conn => conn.id === remembered)) return remembered
    const fallback = connections.find(conn => conn.is_default) ?? connections[0]
    return fallback?.id ?? ''
  }

  async function refreshState(): Promise<void> {
    stateError = ''
    booksError = ''
    connectionsError = ''
    const [stateResult, booksResult, connectionsResult] = await Promise.allSettled([
      call({ type: 'lkt_state' }) as Promise<StateInfo>,
      listAllBooks(ctx),
      call({ type: 'lkt_connections' }) as Promise<{ connections: ConnectionMeta[] }>,
    ])
    if (stateResult.status === 'fulfilled') state = stateResult.value
    else {
      stateError = stateResult.reason instanceof Error ? stateResult.reason.message : String(stateResult.reason)
      console.warn('[World Info Visualizer] Status Atelier tidak dapat dimuat:', stateResult.reason)
    }
    if (booksResult.status === 'fulfilled') books = booksResult.value
    else {
      booksError = booksResult.reason instanceof Error ? booksResult.reason.message : String(booksResult.reason)
      console.warn('[World Info Visualizer] Daftar lorebook gagal dimuat:', booksResult.reason)
    }
    if (connectionsResult.status === 'fulfilled') {
      const payload = connectionsResult.value as { connections?: unknown }
      const rows = Array.isArray(payload?.connections) ? payload.connections as unknown[] : []
      connections = []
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
      connectionsError = ''
    } else {
      connectionsError = connectionsResult.reason instanceof Error ? connectionsResult.reason.message : String(connectionsResult.reason)
      connections = []
      console.warn('[World Info Visualizer] Daftar koneksi gagal dimuat:', connectionsResult.reason)
    }
    connectionId = pickConnection()
    booksLoaded = true
    connectionsLoaded = true
  }

  async function scanBook(): Promise<void> {
    const sequence = ++scanSequence
    scan = null
    if (!bookId) { render(); return }
    render()
    try {
      const result = await call({
        type: 'lkt_scan', bookId,
        primary: options.primary, secondary: options.secondary,
        batchSize: options.batchSize, timeoutSec: options.timeoutSec,
      }) as { book: { id: string; name: string }; keywords: KeywordItem[]; stats: ScanStats }
      // A stale response (book changed again mid-flight) must not win.
      if (sequence === scanSequence && result.book?.id === bookId) {
        scan = { keywords: result.keywords, stats: result.stats }
        scanError = ''
      }
    } catch (error) {
      if (sequence === scanSequence) scanError = error instanceof Error ? error.message : String(error)
    }
    if (sequence === scanSequence) render()
  }

  let runConnectionName = ''
  let scanError = ''
  let scanSequence = 0

  // ── Screen builders ──────────────────────────────────────────────────────
  function render(): void {
    footerLeft.replaceChildren()
    footerRight.replaceChildren()
    body.replaceChildren()
    if (screen === 'setup') renderSetup()
    else if (screen === 'progress') renderProgress()
    else if (screen === 'review') renderReview()
    else renderResult()
  }

  function checkboxRow(label: string, hint: string, checked: boolean, onChange: (next: boolean) => void): HTMLLabelElement {
    const row = el('label', 'wiv-atelier-check')
    const input = el('input')
    input.type = 'checkbox'
    input.checked = checked
    input.addEventListener('change', () => onChange(input.checked))
    const text = el('span')
    text.append(el('div', 'wiv-atelier-check-label', label), el('div', 'wiv-atelier-check-hint', hint))
    row.append(input, text)
    return row
  }

  function selectField(label: string, values: Array<{ value: string; label: string }>, current: string, onChange: (value: string) => void): HTMLLabelElement {
    const field = el('label', 'wiv-atelier-field')
    field.append(el('span', 'wiv-atelier-label', label))
    const select = el('select', 'wiv-atelier-select')
    for (const entry of values) select.append(option(entry.label, entry.value, entry.value === current))
    select.addEventListener('change', () => onChange(select.value))
    field.append(select)
    return field
  }

  function renderSetup(): void {
    const screenEl = el('div', 'wiv-atelier-screen')
    if (!state.permissions.world_books) {
      const warn = callout('Izin world_books belum diberikan. Berikan lewat dialog izin, lalu Atelier bisa membuka lorebook.', 'warn')
      const ask = button('Minta izin world_books', 'small')
      ask.addEventListener('click', () => {
        void ctx.permissions.request(['world_books'], {
          reason: 'Atelier membaca dan memperbarui array keyword lorebook untuk terjemahan EN → ID.',
        }).then(async () => {
          await refreshState()
          render()
        }).catch(error => console.warn('[World Info Visualizer] Permintaan izin ditolak:', error))
      })
      warn.append(ask)
      screenEl.append(warn)
    }
    if (!state.permissions.generation) {
      screenEl.append(callout('Izin generation belum diberikan — Lumi tidak bisa memanggil model. Berikan di panel Spindle.', 'warn'))
    }
    if (setupError) screenEl.append(callout(setupError, 'error'))
    if (stateError) screenEl.append(callout(stateError, 'error'))

    if (state.checkpoint) {
      const card = el('div', 'wiv-atelier-card')
      card.append(el('div', 'wiv-atelier-card-title', `Checkpoint tersedia — ${state.checkpoint.bookName}`))
      card.append(el('div', 'wiv-atelier-muted', `${state.checkpoint.done}/${state.checkpoint.total} keyword selesai · dimulai ${formatWhen(state.checkpoint.startedAt)}`))
      const row = el('div', 'wiv-atelier-row')
      const resume = button('Lanjutkan', 'primary')
      resume.addEventListener('click', () => {
        void startRun({ resume: true, bookId: state.checkpoint!.bookId })
      })
      const discard = button('Hapus checkpoint', 'danger', 'small')
      discard.addEventListener('click', () => {
        void call({ type: 'lkt_discard' }).then(async () => {
          await refreshState()
          render()
        }).catch(error => { setupError = error instanceof Error ? error.message : String(error); render() })
      })
      row.append(resume, discard)
      card.append(row)
      screenEl.append(card)
    }

    if (booksError) {
      screenEl.append(callout(`Daftar lorebook gagal dimuat — ${booksError}`, 'error'))
    } else if (!books.length && booksLoaded) {
      const empty = callout('Lumi tidak menemukan lorebook apa pun di host ini. Buat atau pasang lorebook dulu, lalu muat ulang daftarnya.', 'warn')
      const reload = button('Muat ulang daftar', 'small')
      reload.addEventListener('click', () => {
        reload.disabled = true
        reload.textContent = 'Memuat…'
        void refreshState().then(render)
      })
      empty.append(reload)
      screenEl.append(empty)
    }

    // Connection failures stay quiet while generation itself is ungranted —
    // the generation warning above already explains the root cause; anything
    // else must be loud (an unusable picker is how v1.3.0 shipped broken).
    const connectionsUsable = state.permissions.generation
    if (connectionsError && connectionsUsable) {
      const failed = callout(`Daftar koneksi gagal dimuat — ${connectionsError}`, 'error')
      const reload = button('Muat ulang koneksi', 'small')
      reload.addEventListener('click', () => {
        reload.disabled = true
        reload.textContent = 'Memuat…'
        void refreshState().then(render)
      })
      failed.append(reload)
      screenEl.append(failed)
    } else if (connectionsLoaded && connectionsUsable && !connections.length) {
      const empty = callout('Lumi tidak menemukan koneksi AI apa pun. Buat dulu koneksi LLM di panel Connections Lumiverse, lalu muat ulang.', 'warn')
      const reload = button('Muat ulang koneksi', 'small')
      reload.addEventListener('click', () => {
        reload.disabled = true
        reload.textContent = 'Memuat…'
        void refreshState().then(render)
      })
      empty.append(reload)
      screenEl.append(empty)
    }

    const picker = el('label', 'wiv-atelier-field')
    picker.append(el('span', 'wiv-atelier-label', 'Lorebook'))
    const select = el('select', 'wiv-atelier-select')
    select.append(option('— Pilih lorebook —', '', bookId === ''))
    const activeIds = hooks.activeBookIds()
    for (const book of books) {
      const suffix = activeIds.has(book.id) ? '  ·  aktif di chat' : ''
      select.append(option(`${book.name}${suffix}`, book.id, book.id === bookId))
    }
    select.addEventListener('change', () => {
      bookId = select.value
      scanError = ''
      void scanBook()
    })
    picker.append(select)
    screenEl.append(picker)

    // Connection manager — the model that actually performs the translation.
    // Without a choice the backend cannot build a valid generation request
    // (host turns a missing provider into "Unknown provider:").
    const connField = el('label', 'wiv-atelier-field')
    connField.append(el('span', 'wiv-atelier-label', 'Koneksi AI'))
    const connSelect = el('select', 'wiv-atelier-select')
    connSelect.append(option(connections.length ? '— Pilih koneksi AI —' : '— Belum ada koneksi AI —', '', connectionId === ''))
    for (const conn of connections) {
      const model = conn.model ? ` · ${conn.model}` : ''
      const badge = conn.is_default ? '  ·  bawaan' : ''
      connSelect.append(option(`${conn.name} · ${conn.provider}${model}${badge}`, conn.id, conn.id === connectionId))
    }
    connSelect.addEventListener('change', () => { connectionId = connSelect.value })
    connField.append(connSelect)
    screenEl.append(connField)
    const connHint = el('div', 'wiv-atelier-muted')
    connHint.dataset.role = 'conn-hint'
    if (state.checkpoint?.connectionName && state.checkpoint.connectionId === connectionId && connectionId) {
      connHint.textContent = `Checkpoint ini terakhir memakai "${state.checkpoint.connectionName}" — koneksi aktif dipakai untuk batch berikutnya.`
    } else {
      connHint.textContent = 'Koneksi menentukan model yang menerjemahkan keyword; hanya nama koneksi yang dibaca, API key tetap tersembunyi.'
    }
    screenEl.append(connHint)

    const scanLine = el('div', 'wiv-atelier-muted')
    if (scanError) {
      scanLine.textContent = scanError
    } else if (scan) {
      scanLine.textContent = `${scan.keywords.length} keyword kandidat dari ${scan.stats.entriesTotal} entry — regex: ${scan.stats.skippedRegex} dilewati, secondary NOT_ALL: ${scan.stats.skippedSecondaryLogic} dilewati.`
    } else if (bookId) {
      scanLine.textContent = 'Menghitung keyword kandidat…'
    } else {
      scanLine.textContent = 'Pilih lorebook untuk menghitung keyword kandidat.'
    }
    screenEl.append(scanLine)

    const optionCard = el('div', 'wiv-atelier-card')
    optionCard.append(
      checkboxRow('Keyword utama', 'Terjemahkan key utama tiap entry.', options.primary, next => {
        options.primary = next
        void scanBook()
      }),
      checkboxRow('Secondary keywords', 'Hanya logika AND ANY / NOT ANY; entry regex, disabled, dan NOT_ALL dilewati.', options.secondary, next => {
        options.secondary = next
        void scanBook()
      }),
      checkboxRow('Pertahankan keyword Inggris', 'EN tetap ada, alias ID ditambahkan (disarankan). Matikan untuk menggantikan.', options.preserve, next => { options.preserve = next }),
    )
    const selects = el('div', 'wiv-atelier-grid')
    selects.append(
      selectField('Keyword per request', [
        { value: '4', label: '4 — stabil untuk model lokal' },
        { value: '8', label: '8 (default)' },
        { value: '16', label: '16' },
        { value: '32', label: '32' },
        { value: '0', label: 'Semua dalam 1 request' },
      ], String(options.batchSize), value => {
        options.batchSize = clampBatchSize(value)
        void scanBook()
      }),
      selectField('Batas tunggu per request', [
        { value: '60', label: '60 detik' }, { value: '120', label: '2 menit' },
        { value: '180', label: '3 menit (default)' }, { value: '300', label: '5 menit' },
        { value: '600', label: '10 menit' },
      ], String(options.timeoutSec), value => { options.timeoutSec = clampTimeout(value) }),
    )
    optionCard.append(selects)
    screenEl.append(optionCard)

    if (state.undoCount > 0) {
      const history = el('div', 'wiv-atelier-card')
      history.append(el('div', 'wiv-atelier-card-title', `Undo persisten — ${state.undoCount} catatan`))
      if (state.lastUndo) history.append(el('div', 'wiv-atelier-muted', `Terakhir: ${state.lastUndo.bookName} · ${formatWhen(state.lastUndo.at)}`))
      const row = el('div', 'wiv-atelier-row')
      const undo = button('Undo perubahan terakhir', 'danger', 'small')
      undo.addEventListener('click', () => {
        void call({ type: 'lkt_undo' }).then(async result => {
          const undoResult = result as UndoResult
          setupError = ''
          await refreshState()
          screen = 'result'
          report = {
            undoId: null, changedEntries: undoResult.restored, plannedEntries: undoResult.restored,
            untouchedEntries: 0, skippedRegex: 0, skippedSecondaryLogic: 0,
          }
          resultNote = `Undo ${undoResult.bookName}: ${undoResult.restored} entry dipulihkan, ${undoResult.skipped} dilewati (entry sudah berubah lagi).`
          render()
        }).catch(error => { setupError = error instanceof Error ? error.message : String(error); render() })
      })
      const exportButton = button('Ekspor backup JSON', 'small')
      exportButton.addEventListener('click', () => { void exportBackup() })
      row.append(undo, exportButton)
      history.append(row)
      screenEl.append(history)
    }

    body.append(screenEl)
    const start = button(scan?.keywords.length ? `Mulai meracik (${scan.keywords.length} keyword)` : 'Mulai meracik', 'primary')
    if (!scan?.keywords.length || !state.permissions.world_books || !state.permissions.generation || !connectionId) start.disabled = true
    if (!connectionId) start.title = 'Pilih koneksi AI dulu di daftar di atas.'
    start.addEventListener('click', () => { void startRun({ resume: false, bookId }) })
    footerRight.append(start)
    const close = button('Tutup')
    close.addEventListener('click', () => modal.dismiss())
    footerLeft.append(close)
  }

  async function startRun(payload: { resume: boolean; bookId: string }): Promise<void> {
    setupError = ''
    if (!connectionId) {
      setupError = 'Pilih koneksi AI dulu — Atelier perlu tahu model mana yang memanggil terjemahan.'
      render()
      return
    }
    try {
      const result = await call({
        type: 'lkt_start', bookId: payload.bookId, resume: payload.resume, connectionId,
        jobId: `lkt-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
        primary: options.primary, secondary: options.secondary, preserve: options.preserve,
        batchSize: options.batchSize, timeoutSec: options.timeoutSec,
      }) as { jobId: string; total: number; done: number; bookName: string; connectionName?: string }
      run = {
        jobId: result.jobId, total: result.total, done: result.done,
        batchIndex: 0, batchCount: 0, elapsedMs: 0, lastKeyword: '', startedAt: Date.now(),
      }
      runConnectionName = result.connectionName ?? connections.find(conn => conn.id === connectionId)?.name ?? ''
      screen = 'progress'
      stopTimer()
      timer = setInterval(() => { if (run) { run.elapsedMs += 1000; updateProgressLive() } }, 1000)
      render()
    } catch (error) {
      setupError = error instanceof Error ? error.message : String(error)
      render()
    }
  }

  function renderProgress(): void {
    const screenEl = el('div', 'wiv-atelier-screen')
    if (!run) { body.append(screenEl); return }
    const statusLine = el('div', 'wiv-atelier-status', 'Lumi sedang meracik…')
    screenEl.append(statusLine)
    screenEl.append(el('div', 'wiv-atelier-muted', run.lastKeyword ? `Keyword terakhir: ${run.lastKeyword}` : 'Menyiapkan request pertama.'))
    if (runConnectionName) screenEl.append(el('div', 'wiv-atelier-muted', `Koneksi: ${runConnectionName}`))
    const stats = el('div', 'wiv-atelier-stats')
    const elapsedStat = el('div', 'wiv-atelier-stat')
    const elapsedValue = el('div', 'wiv-atelier-stat-n', formatClock(run.elapsedMs))
    elapsedValue.dataset.role = 'elapsed'
    elapsedStat.append(elapsedValue, el('div', 'wiv-atelier-stat-l', 'Waktu berjalan'))
    const batchStat = el('div', 'wiv-atelier-stat')
    batchStat.append(el('div', 'wiv-atelier-stat-l', 'Batch'))
    batchStat.append(el('div', 'wiv-atelier-stat-n', `${run.batchIndex}/${run.batchCount || '…'}`))
    const keywordStat = el('div', 'wiv-atelier-stat')
    keywordStat.append(el('div', 'wiv-atelier-stat-l', 'Keyword selesai'))
    keywordStat.append(el('div', 'wiv-atelier-stat-n', `${run.done}/${run.total}`))
    stats.append(elapsedStat, batchStat, keywordStat)
    screenEl.append(stats)
    const track = el('div', 'wiv-atelier-track')
    const bar = el('div', 'wiv-atelier-bar')
    const percent = run.total ? Math.round((run.done / run.total) * 100) : 0
    bar.style.width = `${percent}%`
    track.append(bar)
    screenEl.append(track)
    const eta = el('div', 'wiv-atelier-muted', percent ? `${percent}% selesai` : 'Belum ada batch selesai.')
    eta.dataset.role = 'eta'
    screenEl.append(eta)
    body.append(screenEl)
    const cancel = button('Batalkan', 'danger')
    cancel.addEventListener('click', () => {
      if (!run) return
      void call({ type: 'lkt_cancel', jobId: run.jobId }).catch(error => {
        console.warn('[World Info Visualizer] Pembatalan gagal:', error)
      })
      cancel.disabled = true
      cancel.textContent = 'Membatalkan…'
    })
    footerRight.append(cancel)
  }

  function updateProgressLive(): void {
    const elapsed = body.querySelector('[data-role="elapsed"]')
    if (elapsed) elapsed.textContent = formatClock(run?.elapsedMs ?? 0)
    const eta = body.querySelector('[data-role="eta"]')
    if (eta && run && run.batchCount > 0) {
      const percent = run.total ? Math.round((run.done / run.total) * 100) : 0
      const remaining = Math.max(0, run.batchCount - run.batchIndex)
      const perBatch = run.batchIndex > 0 ? run.elapsedMs / run.batchIndex : 0
      const etaText = remaining > 0 && perBatch > 0 ? ` · sisa ±${formatClock(perBatch * remaining)}` : ''
      eta.textContent = `${percent}% selesai${etaText}`
    }
  }

  function renderReview(): void {
    const current = review
    if (!current) { screen = 'setup'; render(); return }
    const screenEl = el('div', 'wiv-atelier-screen')
    const changedCount = current.items.filter(item => item.changed).length
    const summary = el('div', 'wiv-atelier-summary', `${current.items.length} keyword · ${changedCount} terjemahan berubah · ${current.accepted.size} diterima`)
    screenEl.append(summary, el('div', 'wiv-atelier-muted', `Lorebook: ${current.bookName}. Centang yang mau diterapkan; edit langsung di kotak input. Hanya array keyword yang diubah.`))

    const controls = el('div', 'wiv-atelier-review-controls')
    const search = el('input', 'wiv-atelier-input')
    search.type = 'search'
    search.placeholder = 'Cari keyword…'
    search.value = current.search
    search.addEventListener('input', () => { current.search = search.value; current.page = 0; renderList() })
    const filter = el('select', 'wiv-atelier-select')
    for (const [value, label] of [['all', 'Semua'], ['changed', 'Berubah'], ['accepted', 'Diterima'], ['skipped', 'Dilewati']] as const) {
      filter.append(option(label, value, current.filter === value))
    }
    filter.addEventListener('change', () => { current.filter = filter.value as typeof current.filter; current.page = 0; renderList() })
    controls.append(search, filter)
    screenEl.append(controls)

    const bulk = el('div', 'wiv-atelier-row')
    const acceptChanged = button('Terima semua yang berubah', 'small')
    acceptChanged.addEventListener('click', () => {
      for (const item of current.items) if (item.changed) current.accepted.add(item.id)
      render()
    })
    const rejectAll = button('Tolak semua', 'small')
    rejectAll.addEventListener('click', () => { current.accepted.clear(); render() })
    bulk.append(acceptChanged, rejectAll)
    screenEl.append(bulk)

    const list = el('div', 'wiv-atelier-review-list')
    screenEl.append(list)

    const pagination = el('div', 'wiv-atelier-pagination')
    const prev = button('‹ Sebelumnya', 'small')
    const pageLabel = el('div', 'wiv-atelier-muted')
    pageLabel.dataset.role = 'page'
    const next = button('Berikutnya ›', 'small')
    prev.addEventListener('click', () => { current.page = Math.max(0, current.page - 1); renderList() })
    next.addEventListener('click', () => { current.page++; renderList() })
    pagination.append(prev, pageLabel, next)
    screenEl.append(pagination)
    body.append(screenEl)

    function matches(item: ReviewItem): boolean {
      const acceptedNow = current!.accepted.has(item.id)
      if (current!.filter === 'changed' && !item.changed) return false
      if (current!.filter === 'accepted' && !acceptedNow) return false
      if (current!.filter === 'skipped' && acceptedNow) return false
      const needle = current!.search.trim().toLocaleLowerCase()
      if (needle && !`${item.text} ${item.translation}`.toLocaleLowerCase().includes(needle)) return false
      return true
    }

    function renderList(): void {
      const visible = current!.items.filter(matches)
      const pageCount = Math.max(1, Math.ceil(visible.length / REVIEW_PAGE_SIZE))
      current!.page = Math.min(current!.page, pageCount - 1)
      const slice = visible.slice(current!.page * REVIEW_PAGE_SIZE, (current!.page + 1) * REVIEW_PAGE_SIZE)
      list.replaceChildren()
      if (!slice.length) {
        list.append(el('div', 'wiv-atelier-muted', 'Tidak ada keyword yang cocok dengan filter ini.'))
      }
      for (const item of slice) {
        const row = el('div', 'wiv-atelier-review-item')
        const check = el('input')
        check.type = 'checkbox'
        check.checked = current!.accepted.has(item.id)
        check.setAttribute('aria-label', `Terapkan terjemahan untuk ${item.text}`)
        check.addEventListener('change', () => {
          if (check.checked) current!.accepted.add(item.id)
          else current!.accepted.delete(item.id)
          row.classList.toggle('accepted', check.checked)
          refreshSummary()
        })
        const main = el('div', 'wiv-atelier-review-main')
        const head = el('div', 'wiv-atelier-review-head')
        head.append(el('span', 'wiv-atelier-review-source', item.text))
        const meta = [item.primary ? 'utama' : null, item.secondary ? 'sekunder' : null, `${item.entryCount} entry`].filter(Boolean).join(' · ')
        head.append(el('span', 'wiv-atelier-review-meta', meta))
        if (!item.changed) head.append(el('span', 'wiv-atelier-chip', 'tidak berubah'))
        const input = el('input', 'wiv-atelier-input')
        input.type = 'text'
        input.value = current!.edits.get(item.id) ?? item.translation
        input.addEventListener('input', () => {
          current!.edits.set(item.id, input.value)
          const normalizedChanged = input.value.trim().toLocaleLowerCase() !== item.text.trim().toLocaleLowerCase()
          item.changed = normalizedChanged
          if (normalizedChanged) current!.accepted.add(item.id)
          else current!.accepted.delete(item.id)
          row.classList.toggle('accepted', current!.accepted.has(item.id))
          refreshSummary()
        })
        main.append(head, input)
        row.classList.toggle('accepted', current!.accepted.has(item.id))
        row.append(check, main)
        list.append(row)
      }
      if (pageLabel) pageLabel.textContent = `Halaman ${current!.page + 1} dari ${pageCount}`
      if (prev) prev.disabled = current!.page === 0
      if (next) next.disabled = current!.page >= pageCount - 1
    }

    function refreshSummary(): void {
      if (!current) return
      summary.textContent = `${current.items.length} keyword · ${current.items.filter(item => item.changed).length} terjemahan berubah · ${current.accepted.size} diterima`
    }

    renderList()

    const save = button('Simpan perubahan', 'primary')
    save.disabled = current.accepted.size === 0 || current.saving
    save.addEventListener('click', () => {
      if (!current || current.saving) return
      const items = current.items
        .filter(item => current!.accepted.has(item.id))
        .map(item => ({
          id: item.id, text: item.text,
          translation: (current!.edits.get(item.id) ?? item.translation).trim(),
        }))
        .filter(item => item.translation.length > 0)
      if (!items.length) return
      current.saving = true
      save.disabled = true
      save.textContent = 'Menyimpan…'
      void call({
        type: 'lkt_commit', bookId: current.bookId, items,
        primary: current.options.primary, secondary: current.options.secondary, preserve: current.options.preserve,
      }).then(result => {
        report = result as CommitResult
        resultNote = ''
        review = null
        screen = 'result'
        void refreshState()
        render()
      }).catch(error => {
        current.saving = false
        save.disabled = false
        save.textContent = 'Simpan perubahan'
        screenEl.prepend(callout(error instanceof Error ? error.message : String(error), 'error'))
      })
    })
    footerRight.append(save)
    const close = button('Tutup')
    close.addEventListener('click', () => modal.dismiss())
    footerLeft.append(close)
  }

  function renderResult(): void {
    const screenEl = el('div', 'wiv-atelier-screen')
    screenEl.append(el('div', 'wiv-atelier-status', 'Racikan selesai!'))
    if (resultNote) screenEl.append(callout(resultNote, 'ok'))
    if (report) {
      const lines: Array<[string, string | number]> = [
        ['Entry diperbarui', report.changedEntries],
        ['Entry direncanakan', report.plannedEntries],
        ['Entry tanpa perubahan', report.untouchedEntries],
        ['Entry regex dilewati', report.skippedRegex],
        ['Secondary NOT_ALL dilewati', report.skippedSecondaryLogic],
      ]
      const stats = el('div', 'wiv-atelier-stats')
      for (const [label, value] of lines) {
        const stat = el('div', 'wiv-atelier-stat')
        stat.append(el('div', 'wiv-atelier-stat-n', String(value)), el('div', 'wiv-atelier-stat-l', label))
        stats.append(stat)
      }
      screenEl.append(stats)
      screenEl.append(el('div', 'wiv-atelier-muted', report.undoId
        ? 'Undo tersimpan persisten — bisa dipulihkan kapan saja dari layar utama Atelier.'
        : 'Tidak ada entry yang berubah, jadi tidak ada catatan undo.'))
    }
    body.append(screenEl)
    const again = button('Kembali ke Atelier', 'primary')
    again.addEventListener('click', () => {
      report = null
      resultNote = ''
      screen = 'setup'
      void refreshState().then(render)
      render()
    })
    footerRight.append(again)
  }

  async function exportBackup(): Promise<void> {
    try {
      const payload = await call({ type: 'lkt_export' }) as Record<string, unknown>
      const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = `lumi-atelier-backup-${stamp}.json`
      anchor.style.display = 'none'
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1500)
    } catch (error) {
      setupError = error instanceof Error ? error.message : String(error)
      if (screen === 'setup') render()
    }
  }

  // ── Boot ─────────────────────────────────────────────────────────────────
  const dismissUnsubscribe = modal.onDismiss(() => {
    // Host-initiated close (extension teardown): cancel the run and detach.
    disposed = true
    stopTimer()
    if (run) void call({ type: 'lkt_cancel', jobId: run.jobId }).catch(() => { /* backend may already be gone during teardown */ })
    for (const waiting of pending.values()) {
      clearTimeout(waiting.timer)
      waiting.reject(new Error('Atelier ditutup.'))
    }
    pending.clear()
    unsubscribe()
    onClosed()
  })
  void dismissUnsubscribe

  void refreshState().then(render)
  render()
  return () => {
    if (!disposed) {
      disposed = true
      stopTimer()
      if (run) void call({ type: 'lkt_cancel', jobId: run.jobId }).catch(() => { /* same as above */ })
      for (const waiting of pending.values()) {
        clearTimeout(waiting.timer)
        waiting.reject(new Error('Atelier ditutup.'))
      }
      pending.clear()
      unsubscribe()
    }
    modal.dismiss()
  }
}
