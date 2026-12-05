import type { SpindleFrontendContext, SpindleFloatWidgetOptions, SpindleFloatWidgetHandle } from 'lumiverse-spindle-types'
import { ActivationModel, entryLabel, groupEntries, entryActivationType, hydrateActivationTypes, readBookContents } from './model'
import type { ActiveEntry, ActivationType, LorebookGroup } from './model'
import { activationIcons } from './icons'
import { styles } from './styles'
import { watchActiveChat } from './active-chat'
import { mountTranslatorSettings } from './translator-ui'
import { renderMarkdown, renderRaw } from './markdown'

// Lumiverse's native World Info tab uses Lucide Globe (24 × 24, stroke width 2).
const GLOBE = '<svg class="wiv-icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/></svg>'
const EVENTS = ['WORLD_INFO_ACTIVATED', 'GENERATION_STARTED', 'STREAM_TOKEN_RECEIVED', 'GENERATION_ENDED', 'GENERATION_STOPPED']
const CHEVRON = '<svg class="wiv-chevron" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>'
const PAD = 12
const PANEL_MAX_WIDTH = 440
const PANEL_MAX_HEIGHT = 640
// At or below this viewport width the list becomes a full-width sheet docked under the top bar,
// so it stays clear of the on-screen keyboard.
const SHEET_MAX_WIDTH = 600
// Below this many active entries a search box is noise.
const SEARCH_MIN_ENTRIES = 8
const TYPE_ORDER: ActivationType[] = ['constant', 'keyword', 'vector', 'sticky', 'unknown']
const TYPE_LABEL: Record<ActivationType, string> = { constant: 'Always', keyword: 'Keyword', vector: 'Vector', sticky: 'Sticky', unknown: 'Unknown' }

// The list opens in its own host surface so the chat's clipping never cuts it off.
// `persistGeometry`/`resizable` are implemented by Lumiverse 1.2 but not typed in SDK 0.6.31.
type PopupOptions = SpindleFloatWidgetOptions & { persistGeometry: false; resizable: false }

export function setup(ctx: SpindleFrontendContext): () => void {
  const model = new ActivationModel()
  const disposers: Array<() => void> = []
  // Book ids observed in the current chat; the translator marks them "aktif".
  const activeBookIds = new Set<string>()
  let disposed = false
  let open = false
  let positionFrame = 0
  let syncActiveChat = () => {}
  let toolbarRoot: HTMLElement | null = null
  let popup: SpindleFloatWidgetHandle | null = null
  let popupRect = ''
  // Browsing: group open/closed choices. Searching: every matching group opens, with its own close set.
  let query = ''
  const groupState = new Map<string, boolean>()
  const searchClosed = new Set<string>()
  // Inline content viewer: expansion is keyed by bookId + entry id; lorebook rows
  // are fetched once per book and shared with activation-type hydration.
  const expandedKeys = new Set<string>()
  const contentBoxes = new Map<string, HTMLElement>()
  const bookRowsCache = new Map<string, Promise<readonly unknown[]>>()
  const bookContents = new Map<string, Map<string, string>>()
  let contentSeq = 0
  const panelId = `wiv-panel-${Math.random().toString(36).slice(2, 9)}`
  // Re-read the entries function on every use: the original code does the same,
  // so a host that swaps its API binding is always picked up.
  const bookEntriesApi = (): ((id: string) => Promise<readonly unknown[]>) | null => {
    const api: unknown = ctx.worldBooks?.entries
    return typeof api === 'function' ? (api as (id: string) => Promise<readonly unknown[]>).bind(ctx.worldBooks) : null
  }
  const canFetchBooks = (): boolean => bookEntriesApi() !== null
  const fetchBookRows = (bookId: string): Promise<readonly unknown[]> => {
    let pending = bookRowsCache.get(bookId)
    if (!pending) {
      const fetchEntries = bookEntriesApi()
      if (!fetchEntries) return Promise.reject(new Error('WORLD_BOOK_ENTRIES_UNAVAILABLE'))
      pending = fetchEntries(bookId)
      bookRowsCache.set(bookId, pending)
      // A failed fetch must not poison the cache; the next expand retries.
      pending.catch(() => { bookRowsCache.delete(bookId) })
    }
    return pending
  }
  const geometry = ctx.ui.geometry
  const viewport = () => geometry?.layoutViewportSize() ?? { width: window.innerWidth, height: window.innerHeight }
  const layoutPx = (value: number) => geometry?.toLayoutPx(value) ?? value
  const rect = (element: Element) => geometry?.layoutElementRect(element) ?? element.getBoundingClientRect()

  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'wiv-trigger'
  button.innerHTML = GLOBE
  button.setAttribute('aria-expanded', 'false')
  button.setAttribute('aria-controls', panelId)
  const badge = document.createElement('span')
  badge.className = 'wiv-badge'
  badge.setAttribute('aria-hidden', 'true')
  badge.hidden = true
  button.append(badge)

  const panel = document.createElement('section')
  panel.className = 'wiv-panel'
  panel.id = panelId
  panel.hidden = true
  panel.tabIndex = -1
  panel.setAttribute('aria-label', 'Active World Info entries')
  const head = document.createElement('div')
  head.className = 'wiv-head'
  const search = document.createElement('input')
  search.type = 'search'
  search.className = 'wiv-search'
  search.placeholder = 'Search entries…'
  search.setAttribute('aria-label', 'Search active entries')
  search.autocomplete = 'off'
  search.hidden = true
  const legend = document.createElement('div')
  legend.className = 'wiv-legend'
  legend.hidden = true
  head.append(search, legend)
  const list = document.createElement('div')
  list.className = 'wiv-list'
  panel.append(head, list)

  function listen(target: EventTarget, event: string, handler: EventListener, options?: AddEventListenerOptions) {
    target.addEventListener(event, handler, options)
    disposers.push(() => target.removeEventListener(event, handler, options))
  }

  function positionPanel() {
    if (disposed || !open) return
    if (!button.isConnected) { setOpen(false); return }
    const view = viewport()
    const anchor = rect(button)
    const sheet = view.width <= SHEET_MAX_WIDTH
    // The visual viewport shrinks when the on-screen keyboard opens (search box);
    // the sheet's height is capped to the space between the top bar and the keyboard.
    const visual = window.visualViewport
    const visibleBottom = visual ? Math.min(view.height, layoutPx(visual.offsetTop + visual.height)) : view.height
    const width = Math.max(1, Math.min(sheet ? SHEET_MAX_WIDTH : PANEL_MAX_WIDTH, view.width - PAD * 2))
    const availableHeight = sheet
      ? visibleBottom - (anchor.y + anchor.height + PAD) - PAD
      : Math.max(view.height - anchor.y - anchor.height - PAD * 2, anchor.y - PAD * 2)
    const maxHeight = Math.max(1, Math.min(PANEL_MAX_HEIGHT, availableHeight))
    panel.classList.toggle('wiv-sheet', sheet)
    panel.style.width = `${width}px`
    panel.style.maxHeight = `${maxHeight}px`
    const height = Math.max(1, Math.min(rect(panel).height, maxHeight))
    let x: number
    let y: number
    if (sheet) {
      x = Math.max(PAD, (view.width - width) / 2)
      y = Math.max(PAD, anchor.y + anchor.height + PAD)
    } else {
      x = Math.max(PAD, Math.min(anchor.x, view.width - width - PAD))
      const above = anchor.y - height - PAD
      const below = anchor.y + anchor.height + PAD
      y = Math.max(PAD, Math.min(below + height <= view.height - PAD ? below : above, view.height - height - PAD))
    }
    if (popup) {
      const nextRect = `${x},${y},${width},${height}`
      if (popupRect !== nextRect) {
        popup.setSize(width, height)
        popup.moveTo(x, y)
        popupRect = nextRect
      }
    }
    // Follow host layout changes only while the list is open.
    positionFrame = requestAnimationFrame(() => {
      if (!button.isConnected) setOpen(false)
      else positionPanel()
    })
  }

  function schedulePosition() {
    cancelAnimationFrame(positionFrame)
    positionFrame = requestAnimationFrame(positionPanel)
  }

  function setOpen(next: boolean, restoreFocus = false) {
    open = next && model.chatId !== null && button.isConnected
    cancelAnimationFrame(positionFrame)
    if (open) {
      if (!popup) {
        const popupOptions: PopupOptions = {
          width: PANEL_MAX_WIDTH, height: 120, chromeless: true, snapToEdge: false,
          persistGeometry: false, resizable: false,
        }
        popup = ctx.ui.createFloatWidget(popupOptions)
        popup.root.classList.add('wiv-root', 'wiv-popup')
        popup.root.lang = 'en'
      }
      panel.style.left = '0px'
      panel.style.top = '0px'
      popup.root.append(panel)
      popupRect = ''
    }
    popup?.setVisible(open)
    panel.hidden = !open
    button.setAttribute('aria-expanded', String(open))
    if (open) {
      schedulePosition()
      panel.focus({ preventScroll: true })
    } else if (restoreFocus && button.isConnected) button.focus({ preventScroll: true })
  }

  function entryKey(entry: ActiveEntry): string | null {
    return entry.bookId ? `${entry.bookId}::${entry.id}` : null
  }

  function showContent(box: HTMLElement, content: string): void {
    box.dataset.state = 'ready'
    box.className = 'wiv-entry-content'
    if (content) {
      box.textContent = content
    } else {
      box.classList.add('wiv-content-empty')
      box.textContent = 'No content.'
    }
  }

  const cachedContent = (entry: ActiveEntry): string | undefined =>
    entry.bookId ? bookContents.get(entry.bookId)?.get(entry.id) : undefined

  /** Content of one entry; the lorebook is fetched once and shared by the list, Copy and the reader. */
  async function loadContent(entry: ActiveEntry): Promise<string> {
    const bookId = entry.bookId
    if (!bookId) return ''
    let contents = bookContents.get(bookId)
    if (!contents) {
      contents = readBookContents(await fetchBookRows(bookId))
      bookContents.set(bookId, contents)
    }
    return contents.get(entry.id) ?? ''
  }

  function fillContentBox(box: HTMLElement, entry: ActiveEntry, key: string): void {
    if (!entry.bookId) return
    const cached = cachedContent(entry)
    if (cached !== undefined) { showContent(box, cached); return }
    box.dataset.state = 'loading'
    box.className = 'wiv-entry-content'
    box.textContent = 'Loading…'
    // Only a box the user can still see may be written to.
    const visible = () => !disposed && contentBoxes.get(key) === box && box.isConnected && !box.hidden
    void loadContent(entry).then(content => {
      if (visible()) showContent(box, content)
    }).catch(() => {
      if (visible()) {
        box.dataset.state = 'error'
        box.className = 'wiv-entry-content'
        const message = document.createElement('span')
        message.textContent = 'Could not load entry content.'
        const retry = document.createElement('button')
        retry.type = 'button'
        retry.className = 'wiv-content-retry'
        retry.textContent = 'Retry'
        retry.addEventListener('click', () => fillContentBox(box, entry, key))
        box.replaceChildren(message, retry)
      }
    })
  }

  // The list is the only scroller. Bring `target` to the top of it (when it is off-screen
  // or, if `onlyIfFar` is false, always). Rects come from the geometry helper so UI scaling
  // cannot skew the arithmetic.
  function scrollRowIntoView(target: HTMLElement, onlyIfFar = true): void {
    const delta = rect(target).y - rect(list).y
    if (!onlyIfFar || delta < 0 || delta > list.clientHeight * 0.4) list.scrollTo({ top: Math.max(0, list.scrollTop + delta - 8) })
  }

  function revealHead(entryHead: HTMLElement): void {
    requestAnimationFrame(() => { if (!disposed && entryHead.isConnected) scrollRowIntoView(entryHead) })
  }

  async function copyText(text: string): Promise<boolean> {
    try { await navigator.clipboard.writeText(text); return true } catch { /* insecure context or denied: fall back below */ }
    const area = document.createElement('textarea')
    area.value = text
    area.setAttribute('readonly', '')
    area.style.cssText = 'position:fixed;top:0;left:0;opacity:0'
    document.body.append(area)
    area.select()
    try { return document.execCommand('copy') } catch { return false } finally { area.remove() }
  }

  function actionButton(label: string, extraClass: string, title: string): HTMLButtonElement {
    const action = document.createElement('button')
    action.type = 'button'
    action.className = `wiv-act ${extraClass}`
    action.textContent = label
    action.title = title
    return action
  }

  const readers = new Set<{ dismiss: () => void }>()

  function flash(target: HTMLElement, label: string, restore: string): void {
    target.textContent = label
    window.setTimeout(() => { if (target.isConnected) target.textContent = restore }, 1500)
  }

  function copyEntry(entry: ActiveEntry, target: HTMLElement): void {
    // Prefer the cached text so the clipboard write stays inside the tap's user activation.
    const write = (text: string) => {
      if (!text) { flash(target, 'Empty', 'Copy'); return }
      void copyText(text).then(ok => flash(target, ok ? 'Copied' : 'Copy failed', 'Copy'))
    }
    const cached = cachedContent(entry)
    if (cached !== undefined) write(cached)
    else void loadContent(entry).then(write).catch(() => flash(target, 'Load failed', 'Copy'))
  }

  // Entries as the list currently shows them (search included), collapsed groups too.
  function visibleGroups(): Array<{ group: LorebookGroup; shown: ActiveEntry[] }> {
    const result: Array<{ group: LorebookGroup; shown: ActiveEntry[] }> = []
    for (const group of groupEntries(model.entries)) {
      const bookMatch = query !== '' && group.name.toLowerCase().includes(query)
      const shown = query && !bookMatch ? group.entries.filter(entry => entryLabel(entry).toLowerCase().includes(query)) : group.entries
      if (query && !shown.length) continue
      result.push({ group, shown })
    }
    return result
  }

  // Back from the reader: reopen the list where the reader was launched, or at the entry
  // the reader ended on (its group is opened so the row exists).
  function returnToList(startKey: string | null, endKey: string | null, scrollTop: number): void {
    if (disposed || model.chatId === null) return
    const target = endKey ? model.entries.find(entry => entryKey(entry) === endKey) : undefined
    if (target) {
      const groupKey = groupEntries([target])[0]?.key
      if (groupKey) { if (query) searchClosed.delete(groupKey); else groupState.set(groupKey, true) }
    }
    render()
    setOpen(true)
    requestAnimationFrame(() => {
      if (disposed) return
      const row = endKey && endKey !== startKey
        ? [...list.querySelectorAll<HTMLElement>('li[data-key]')].find(li => li.dataset.key === endKey)
        : undefined
      const head = row?.querySelector<HTMLElement>('.wiv-entry-head')
      if (head) scrollRowIntoView(head, false)
      else list.scrollTop = scrollTop
    })
  }

  // Full-size reader in the host's modal: rendered markdown, or the raw source with macro
  // highlighting (as in Lumiverse's editor). Previous/Next walk the list's own order, and
  // however the reader closes (Back, the host's X) the list comes back.
  function openReader(start: ActiveEntry): void {
    if (typeof ctx.ui.showModal !== 'function') return
    const startKey = entryKey(start)
    const order = visibleGroups().flatMap(({ shown }) => shown).filter(entry => entry.bookId)
    if (!order.some(entry => entryKey(entry) === startKey)) order.push(start)
    let index = Math.max(0, order.findIndex(entry => entryKey(entry) === startKey))
    const returnScroll = list.scrollTop
    setOpen(false)
    const modal = ctx.ui.showModal({ title: entryLabel(order[index]), width: 760, maxHeight: 900 })
    readers.add(modal)
    const forget = modal.onDismiss(() => {
      forget?.()
      readers.delete(modal)
      returnToList(startKey, entryKey(order[index]), returnScroll)
    })
    const root = modal.root
    root.classList.add('wiv-reader')
    const book = document.createElement('div')
    book.className = 'wiv-reader-book'
    const bar = document.createElement('div')
    bar.className = 'wiv-reader-bar'
    const back = actionButton('\u2190 List', 'wiv-reader-back', 'Back to the entry list')
    const previous = actionButton('\u2039', 'wiv-reader-prev', 'Previous entry')
    const next = actionButton('\u203A', 'wiv-reader-next', 'Next entry')
    const counter = document.createElement('span')
    counter.className = 'wiv-reader-count'
    const spacer = document.createElement('span')
    spacer.className = 'wiv-reader-spacer'
    const mode = actionButton('Raw', 'wiv-reader-mode', 'Switch between rendered markdown and the highlighted source')
    const copy = actionButton('Copy', 'wiv-reader-copy', 'Copy the entry content')
    previous.setAttribute('aria-label', 'Previous entry')
    next.setAttribute('aria-label', 'Next entry')
    const body = document.createElement('div')
    body.className = 'wiv-reader-body'
    let raw = false
    let seq = 0
    const paint = (text: string) => {
      body.classList.toggle('wiv-reader-raw', raw)
      mode.textContent = raw ? 'Rendered' : 'Raw'
      if (!text) { body.textContent = 'No content.'; body.classList.add('wiv-content-empty'); return }
      body.classList.remove('wiv-content-empty')
      body.replaceChildren(raw ? renderRaw(text) : renderMarkdown(text))
    }
    let current = ''
    const show = (target: number) => {
      index = target
      const entry = order[index]
      const mine = ++seq
      modal.setTitle(entryLabel(entry))
      book.textContent = entry.bookName ?? ''
      counter.textContent = `${index + 1} / ${order.length}`
      previous.disabled = index === 0
      next.disabled = index === order.length - 1
      body.scrollTop = 0
      const cached = cachedContent(entry)
      if (cached !== undefined) { current = cached; paint(current); return }
      current = ''
      body.classList.remove('wiv-reader-raw', 'wiv-content-empty')
      body.textContent = 'Loading\u2026'
      void loadContent(entry).then(text => {
        if (mine === seq) { current = text; paint(text) }
      }).catch(() => { if (mine === seq) body.textContent = 'Could not load entry content.' })
    }
    back.addEventListener('click', () => modal.dismiss())
    previous.addEventListener('click', () => { if (index > 0) show(index - 1) })
    next.addEventListener('click', () => { if (index < order.length - 1) show(index + 1) })
    mode.addEventListener('click', () => { raw = !raw; paint(current) })
    copy.addEventListener('click', () => copyEntry(order[index], copy))
    const nav = document.createElement('span')
    nav.className = 'wiv-reader-nav'
    nav.append(previous, counter, next)
    bar.append(back, nav, spacer, mode, copy)
    root.append(book, bar, body)
    show(index)
  }

  // Sticky at the top of an open entry, so the actions stay in reach while its text is long.
  function buildActions(entry: ActiveEntry, collapse: () => void): HTMLElement {
    const actions = document.createElement('div')
    actions.className = 'wiv-entry-actions'
    const full = actionButton('Open full content', 'wiv-act-full', 'Read this entry in a full-size view with markdown rendering')
    full.addEventListener('click', () => openReader(entry))
    const copy = actionButton('Copy', 'wiv-act-copy', 'Copy this entry\u2019s content')
    copy.addEventListener('click', () => copyEntry(entry, copy))
    const close = actionButton('\u2715', 'wiv-act-collapse', 'Collapse this entry')
    close.setAttribute('aria-label', 'Collapse this entry')
    close.addEventListener('click', collapse)
    actions.append(full, copy, close)
    return actions
  }

  function buildEntryRow(entry: ActiveEntry): HTMLElement {
    const type = entryActivationType(entry)
    const icon = document.createElement('span')
    icon.className = `wiv-entry-icon wiv-type-${type}`
    icon.title = activationIcons[type].label
    icon.setAttribute('role', 'img')
    icon.setAttribute('aria-label', activationIcons[type].label)
    icon.innerHTML = activationIcons[type].svg
    const name = document.createElement('span')
    name.className = 'wiv-entry-name'
    name.textContent = entryLabel(entry)
    const row = document.createElement('li')
    const key = entryKey(entry)
    if (!canFetchBooks() || !key) {
      row.className = 'wiv-entry'
      row.append(icon, name)
      row.title = entryLabel(entry)
      return row
    }
    const expanded = expandedKeys.has(key)
    row.className = 'wiv-entry wiv-expandable'
    row.dataset.key = key
    const entryHead = document.createElement('button')
    entryHead.type = 'button'
    entryHead.className = 'wiv-entry-head'
    entryHead.setAttribute('aria-expanded', String(expanded))
    entryHead.title = `${entryLabel(entry)} — click to ${expanded ? 'hide' : 'view'} content`
    entryHead.append(icon, name)
    const box = document.createElement('div')
    box.className = 'wiv-entry-content'
    box.id = `${panelId}-c${++contentSeq}`
    box.hidden = true
    entryHead.setAttribute('aria-controls', box.id)
    const actions = buildActions(entry, () => {
      entryHead.click()
      requestAnimationFrame(() => { if (!disposed && entryHead.isConnected) scrollRowIntoView(entryHead) })
    })
    actions.hidden = !expanded
    entryHead.addEventListener('click', () => {
      const next = !expandedKeys.has(key)
      if (next) {
        expandedKeys.add(key)
        box.hidden = false
        actions.hidden = false
        entryHead.setAttribute('aria-expanded', 'true')
        entryHead.title = `${entryLabel(entry)} — click to hide content`
        contentBoxes.set(key, box)
        fillContentBox(box, entry, key)
        revealHead(entryHead)
      } else {
        expandedKeys.delete(key)
        contentBoxes.delete(key)
        box.hidden = true
        actions.hidden = true
        entryHead.setAttribute('aria-expanded', 'false')
        entryHead.title = `${entryLabel(entry)} — click to view content`
      }
      if (open) schedulePosition()
    })
    row.append(entryHead, actions, box)
    if (expanded) {
      box.hidden = false
      contentBoxes.set(key, box)
      fillContentBox(box, entry, key)
    }
    return row
  }

  let groupSeq = 0
  function buildGroup(group: LorebookGroup, shown: readonly ActiveEntry[], isOpen: boolean): HTMLElement {
    const section = document.createElement('section')
    section.className = 'wiv-group'
    const title = document.createElement('h2')
    title.className = 'wiv-group-title'
    const toggle = document.createElement('button')
    toggle.type = 'button'
    toggle.className = 'wiv-group-head'
    toggle.setAttribute('aria-expanded', String(isOpen))
    const bodyId = `${panelId}-g${++groupSeq}`
    toggle.setAttribute('aria-controls', bodyId)
    const chevron = document.createElement('span')
    chevron.className = 'wiv-chevron-wrap'
    chevron.innerHTML = CHEVRON
    const name = document.createElement('span')
    name.className = 'wiv-book'
    name.textContent = group.name
    const count = document.createElement('span')
    count.className = 'wiv-count'
    count.textContent = shown.length === group.entries.length ? String(group.entries.length) : `${shown.length}/${group.entries.length}`
    toggle.append(chevron, name, count)
    toggle.addEventListener('click', () => {
      if (query) { if (isOpen) searchClosed.add(group.key); else searchClosed.delete(group.key) }
      else groupState.set(group.key, !isOpen)
      render()
    })
    title.append(toggle)
    section.append(title)
    if (isOpen) {
      const entries = document.createElement('ul')
      entries.className = 'wiv-entries'
      entries.id = bodyId
      for (const entry of shown) entries.append(buildEntryRow(entry))
      section.append(entries)
    }
    return section
  }

  function renderLegend(): void {
    legend.replaceChildren()
    const present = new Set(model.entries.map(entryActivationType))
    for (const type of TYPE_ORDER) {
      if (!present.has(type)) continue
      const item = document.createElement('span')
      item.className = 'wiv-legend-item'
      const icon = document.createElement('span')
      icon.className = `wiv-entry-icon wiv-type-${type}`
      icon.innerHTML = activationIcons[type].svg
      item.append(icon, document.createTextNode(TYPE_LABEL[type]))
      item.title = activationIcons[type].label
      legend.append(item)
    }
    legend.hidden = present.size === 0
  }

  function render() {
    // Entries that are no longer active must not stay expanded across generations.
    if (expandedKeys.size) {
      const present = new Set(model.entries.map(entryKey).filter((key): key is string => key !== null))
      for (const key of expandedKeys) if (!present.has(key)) expandedKeys.delete(key)
    }
    activeBookIds.clear()
    for (const entry of model.entries) if (entry.bookId) activeBookIds.add(entry.bookId)
    const count = model.entries.length
    badge.hidden = count === 0
    badge.textContent = count ? String(count) : ''
    const label = count ? `World Info: ${count} active ${count === 1 ? 'entry' : 'entries'}` : 'World Info'
    button.setAttribute('aria-label', label)
    button.title = `${label} — click to view`
    search.hidden = count < SEARCH_MIN_ENTRIES
    if (search.hidden && query) { query = ''; search.value = ''; searchClosed.clear() }
    renderLegend()
    const scrollTop = list.scrollTop
    contentBoxes.clear()
    list.replaceChildren()
    if (!count) {
      const empty = document.createElement('div')
      empty.className = 'wiv-empty'
      empty.textContent = '?'
      empty.setAttribute('aria-label', 'No active entries recorded')
      list.append(empty)
    } else {
      const groupCount = groupEntries(model.entries).length
      let matched = 0
      for (const { group, shown } of visibleGroups()) {
        matched += shown.length
        const isOpen = query ? !searchClosed.has(group.key) : (groupState.get(group.key) ?? groupCount === 1)
        list.append(buildGroup(group, shown, isOpen))
      }
      if (query && !matched) {
        const none = document.createElement('div')
        none.className = 'wiv-nomatch'
        none.textContent = `No entries match “${search.value.trim()}”.`
        list.append(none)
      }
    }
    list.scrollTop = scrollTop
    if (toolbarRoot) toolbarRoot.hidden = model.chatId === null
    if (!model.chatId) setOpen(false)
    if (open) schedulePosition()
  }

  listen(search, 'input', () => {
    query = search.value.trim().toLowerCase()
    searchClosed.clear()
    render()
    list.scrollTop = 0
  })
  listen(button, 'click', event => {
    event.stopPropagation()
    syncActiveChat()
    setOpen(!open)
  })
  // The panel lives in a host float widget whose chrome handles pointer drags.
  listen(panel, 'pointerdown', event => event.stopPropagation())
  listen(panel, 'pointerup', event => event.stopPropagation())
  listen(panel, 'click', event => event.stopPropagation())
  listen(document, 'pointerdown', event => {
    const path = event.composedPath()
    if (open && !path.includes(button) && !path.includes(panel)) setOpen(false)
  }, { capture: true })
  listen(document, 'keydown', event => {
    if (open && (event as KeyboardEvent).key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      setOpen(false, true)
    }
  }, { capture: true })
  listen(window, 'resize', schedulePosition)
  if (window.visualViewport) {
    listen(window.visualViewport, 'resize', schedulePosition)
    listen(window.visualViewport, 'scroll', schedulePosition)
  }

  const cleanup = () => {
    if (disposed) return
    disposed = true
    cancelAnimationFrame(positionFrame)
    for (const reader of [...readers]) { try { reader.dismiss() } catch { /* host handle already closed */ } }
    readers.clear()
    for (const dispose of disposers.reverse()) {
      try { dispose() } catch { /* Permission revocation can close host handles first. */ }
    }
    toolbarRoot?.replaceChildren()
    toolbarRoot?.classList.remove('wiv-root', 'wiv-toolbar')
    if (toolbarRoot) toolbarRoot.hidden = false
    popup?.root.replaceChildren()
    popup?.destroy()
    expandedKeys.clear()
    bookRowsCache.clear()
    bookContents.clear()
    contentBoxes.clear()
  }

  try {
    disposers.push(ctx.dom.addStyle(styles))
    toolbarRoot = ctx.ui.mount('chat_top_dock') as HTMLElement
    toolbarRoot.classList.add('wiv-root', 'wiv-toolbar')
    toolbarRoot.lang = 'en'
    toolbarRoot.append(button)
    disposers.push(mountTranslatorSettings(ctx, { activeBookIds: () => activeBookIds }))
    const changeChat = (value: unknown) => {
      const chatId = value && typeof value === 'object' ? (value as { chatId?: unknown }).chatId : null
      if (model.switchChat(typeof chatId === 'string' ? chatId : null)) {
        expandedKeys.clear()
        groupState.clear()
        searchClosed.clear()
        query = ''
        search.value = ''
        setOpen(false)
        render()
      }
    }
    const activeChat = watchActiveChat(ctx, changeChat)
    syncActiveChat = activeChat.sync
    disposers.push(activeChat.dispose)
    for (const event of EVENTS) {
      disposers.push(ctx.events.on(event, payload => {
        if (disposed) return
        syncActiveChat()
        if (!model.event(event, payload)) return
        render()
        if (event === 'WORLD_INFO_ACTIVATED' && canFetchBooks()) {
          const snapshot = model.entries
          void hydrateActivationTypes(snapshot, fetchBookRows).then(enriched => {
            // A late response cannot repopulate an empty result or a different chat.
            if (disposed || model.entries !== snapshot || !enriched.some((entry, index) => entry !== snapshot[index])) return
            model.entries = enriched
            render()
          }).catch(() => { /* Keep the observed snapshot if the host API becomes unavailable. */ })
        }
      }))
    }
    const teardown = ctx.onTeardown?.(cleanup)
    if (teardown) disposers.push(teardown)
    render()
    return cleanup
  } catch (error) {
    cleanup()
    throw error
  }
}
