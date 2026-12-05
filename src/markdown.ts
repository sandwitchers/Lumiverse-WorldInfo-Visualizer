/**
 * Minimal markdown → DOM for the full-content reader. Every node is built with
 * textContent/createElement, so lorebook text can never inject markup.
 * ponytail: no tables, links, images or true nested lists (indent only shifts the
 * bullet); upgrade path is a vetted markdown library if the lore needs them.
 */

export interface MacroPart { text: string; macro: boolean }

/** Splits text into plain and `{{macro}}` parts; nested macros stay in one part, unterminated `{{` stays plain. */
export function splitMacros(text: string): MacroPart[] {
  const parts: MacroPart[] = []
  let plain = ''
  let i = 0
  while (i < text.length) {
    if (text.startsWith('{{', i)) {
      let depth = 0
      let j = i
      for (; j < text.length; j++) {
        if (text.startsWith('{{', j)) { depth++; j++ }
        else if (text.startsWith('}}', j)) { depth--; j++; if (depth === 0) break }
      }
      if (depth === 0 && j < text.length) {
        if (plain) { parts.push({ text: plain, macro: false }); plain = '' }
        parts.push({ text: text.slice(i, j + 1), macro: true })
        i = j + 1
        continue
      }
    }
    plain += text[i++]
  }
  if (plain) parts.push({ text: plain, macro: false })
  return parts
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag)
  if (className) node.className = className
  return node
}

function appendMacroText(parent: Node, text: string): void {
  for (const part of splitMacros(text)) {
    if (!part.macro) { parent.append(document.createTextNode(part.text)); continue }
    const span = el('span', 'wiv-macro')
    for (const piece of part.text.split(/(::)/)) {
      if (piece === '::') { const sep = el('span', 'wiv-macro-sep'); sep.textContent = piece; span.append(sep) }
      else if (piece) span.append(document.createTextNode(piece))
    }
    parent.append(span)
  }
}

// Groups: 1 `code`, 2 **bold**, 3 __bold__, 4 ~~strike~~, 5 *italic*, 6 _italic_ (never mid-word, so {{var::user_name}} survives).
const INLINE = /`([^`\n]+)`|\*\*([^*\n]+?)\*\*|__([^_\n]+?)__|~~([^~\n]+?)~~|\*([^*\s][^*\n]*?)\*|(?<![A-Za-z0-9_])_([^_\n]+?)_(?![A-Za-z0-9_])/g

function appendInline(parent: Node, text: string): void {
  let last = 0
  for (const m of text.matchAll(INLINE)) {
    const index = m.index ?? 0
    if (index > last) appendMacroText(parent, text.slice(last, index))
    let node: HTMLElement
    if (m[1] !== undefined) { node = el('code'); appendMacroText(node, m[1]) }
    else if (m[2] !== undefined || m[3] !== undefined) { node = el('strong'); appendInline(node, m[2] ?? m[3]) }
    else if (m[4] !== undefined) { node = el('del'); appendInline(node, m[4]) }
    else { node = el('em'); appendInline(node, m[5] ?? m[6]) }
    parent.append(node)
    last = index + m[0].length
  }
  if (last < text.length) appendMacroText(parent, text.slice(last))
}

const LIST_LINE = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/

export function renderMarkdown(text: string): DocumentFragment {
  const out = document.createDocumentFragment()
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  let paragraph: string[] = []
  const flush = () => {
    if (!paragraph.length) return
    const p = el('p')
    paragraph.forEach((line, index) => { if (index) p.append(el('br')); appendInline(p, line) })
    out.append(p)
    paragraph = []
  }
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    const fence = line.match(/^\s*(```|~~~)/)
    if (fence) {
      flush()
      const buffer: string[] = []
      for (i++; i < lines.length && !lines[i].trim().startsWith(fence[1]); i++) buffer.push(lines[i])
      i++
      const pre = el('pre')
      const code = el('code')
      appendMacroText(code, buffer.join('\n'))
      pre.append(code)
      out.append(pre)
      continue
    }
    const heading = line.match(/^(#{1,6})\s+(.*?)\s*#*\s*$/)
    if (heading) { flush(); const h = el(`h${heading[1].length}` as 'h1'); appendInline(h, heading[2]); out.append(h); i++; continue }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { flush(); out.append(el('hr')); i++; continue }
    if (/^\s*>/.test(line)) {
      flush()
      const buffer: string[] = []
      for (; i < lines.length && /^\s*>/.test(lines[i]); i++) buffer.push(lines[i].replace(/^\s*>\s?/, ''))
      const quote = el('blockquote')
      quote.append(renderMarkdown(buffer.join('\n')))
      out.append(quote)
      continue
    }
    const first = line.match(LIST_LINE)
    if (first) {
      flush()
      const ordered = /\d/.test(first[2])
      const list = el(ordered ? 'ol' : 'ul')
      for (; i < lines.length; i++) {
        const m = lines[i].match(LIST_LINE)
        if (!m || /\d/.test(m[2]) !== ordered) break
        const item = el('li')
        item.style.marginLeft = `${Math.min(3, Math.floor(m[1].length / 2)) * 18}px`
        appendInline(item, m[3])
        list.append(item)
      }
      out.append(list)
      continue
    }
    if (!line.trim()) { flush(); i++; continue }
    paragraph.push(line)
    i++
  }
  flush()
  return out
}

/** Source view: monospace, macros and heading markers highlighted (like the Lumiverse editor). */
export function renderRaw(text: string): DocumentFragment {
  const out = document.createDocumentFragment()
  text.replace(/\r\n?/g, '\n').split('\n').forEach((line, index) => {
    if (index) out.append(document.createTextNode('\n'))
    const heading = line.match(/^(#{1,6})(\s.*)?$/)
    if (heading) {
      const mark = el('span', 'wiv-md-mark')
      mark.textContent = heading[1]
      out.append(mark)
      if (heading[2]) appendMacroText(out, heading[2])
    } else appendMacroText(out, line)
  })
  return out
}
