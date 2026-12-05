export const styles = `
.wiv-root { position: relative; color: var(--lumiverse-text, CanvasText); font-family: inherit; --wiv-constant: #60A5FA; --wiv-keyword: #4ADE80; --wiv-vector: #C084FC; --wiv-sticky: #FBBF24; }
[data-theme-mode="light"] .wiv-root { --wiv-constant: #2563EB; --wiv-keyword: #15803D; --wiv-vector: #7C3AED; --wiv-sticky: #B45309; }
.wiv-root [hidden] { display: none !important; }
.wiv-root.wiv-toolbar { display: inline-flex !important; align-items: center; width: auto !important; height: 28px; min-width: 0 !important; flex: 0 0 auto !important; order: -1; margin-inline-start: 0 !important; margin-inline-end: auto !important; }
.wiv-root.wiv-toolbar[hidden] { display: none !important; }
.wiv-trigger {
  position: relative; display: grid; place-items: center; width: 28px; height: 28px; box-sizing: border-box; padding: 0;
  border: 1px solid transparent; border-radius: 6px; background: transparent; color: var(--lumiverse-text-muted, GrayText);
  cursor: pointer; user-select: none; transition: background 150ms, color 150ms;
}
.wiv-trigger:hover, .wiv-trigger[aria-expanded="true"] { background: var(--lumiverse-bg-hover, Canvas); color: var(--lumiverse-primary, Highlight); }
.wiv-trigger:focus-visible { outline: 2px solid var(--lumiverse-primary, Highlight); outline-offset: 3px; }
.wiv-icon { display: block; width: 14px; height: 14px; pointer-events: none; }
.wiv-badge {
  position: absolute; right: -4px; bottom: -3px; min-width: 14px; height: 14px;
  display: grid; place-items: center; box-sizing: border-box; padding: 0 3px;
  border: 1px solid var(--lumiverse-bg, Canvas); border-radius: 12px;
  background: var(--lumiverse-primary, Highlight); color: var(--lumiverse-primary-contrast, var(--lumiverse-text, HighlightText));
  font-size: 9px; font-weight: 700; line-height: 1; font-variant-numeric: tabular-nums; pointer-events: none;
}
.wiv-root.wiv-popup { width: 100%; height: auto; }
.wiv-panel {
  position: relative; display: flex; flex-direction: column;
  width: 440px; max-width: 100%; max-height: 640px; box-sizing: border-box; overflow: hidden;
  border: 1px solid var(--lumiverse-border-hover, GrayText); border-radius: var(--lumiverse-radius-lg, 12px);
  background: var(--lumiverse-bg-deep, var(--lumiverse-bg, Canvas)); color: var(--lumiverse-text, CanvasText);
  box-shadow: var(--lumiverse-shadow-lg, 0 24px 80px #0008); font-size: calc(15px * var(--lumiverse-font-scale, 1));
  text-align: left; user-select: text; touch-action: auto; cursor: auto;
}
.wiv-panel:focus { outline: none; }
.wiv-head { flex: 0 0 auto; display: flex; flex-direction: column; gap: 8px; padding: 12px 16px 10px; border-bottom: 1px solid var(--lumiverse-border, GrayText); }
.wiv-head:not(:has(> :not([hidden]))) { display: none; }
.wiv-search { box-sizing: border-box; width: 100%; min-height: 38px; padding: 7px 11px; border: 1px solid var(--lumiverse-border-hover, GrayText); border-radius: 10px; background: var(--lumiverse-bg, Canvas); color: inherit; font: inherit; font-size: calc(14px * var(--lumiverse-font-scale, 1)); }
.wiv-search:focus { outline: 2px solid var(--lumiverse-primary, Highlight); outline-offset: 1px; }
.wiv-legend { display: flex; flex-wrap: wrap; gap: 4px 14px; color: var(--lumiverse-text-muted, GrayText); font-size: calc(12px * var(--lumiverse-font-scale, 1)); }
.wiv-legend-item { display: inline-flex; align-items: center; gap: 5px; }
.wiv-legend-item .wiv-entry-icon { margin: 0; width: 14px; height: 14px; flex-basis: 14px; }
.wiv-legend-item .wiv-entry-icon svg { width: 14px; height: 14px; }
.wiv-list { position: relative; padding: 6px 16px 16px; min-height: 0; overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; scrollbar-color: var(--lumiverse-border-hover, GrayText) transparent; }
.wiv-group + .wiv-group { border-top: 1px solid var(--lumiverse-border, GrayText); }
.wiv-group-title { margin: 0; font: inherit; }
.wiv-group-head { display: flex; align-items: center; gap: 8px; width: 100%; min-height: 44px; box-sizing: border-box; padding: 8px 0; background: none; border: 0; color: var(--lumiverse-primary-text, var(--lumiverse-text, CanvasText)); font: inherit; font-weight: 600; text-align: left; cursor: pointer; }
.wiv-group-head:focus-visible { outline: 2px solid var(--lumiverse-primary, Highlight); outline-offset: 1px; border-radius: 6px; }
.wiv-chevron-wrap { display: inline-flex; flex: 0 0 18px; color: var(--lumiverse-text-muted, GrayText); transition: transform 150ms; }
.wiv-chevron { width: 18px; height: 18px; display: block; }
.wiv-group-head[aria-expanded="true"] .wiv-chevron-wrap { transform: rotate(90deg); }
.wiv-book { flex: 1 1 auto; min-width: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
.wiv-count { flex: 0 0 auto; padding: 1px 8px; border: 1px solid var(--lumiverse-border-hover, GrayText); border-radius: 999px; color: var(--lumiverse-text-muted, GrayText); font-size: calc(12px * var(--lumiverse-font-scale, 1)); font-weight: 500; font-variant-numeric: tabular-nums; }
.wiv-entries { margin: 0 0 8px; padding: 0; list-style: none; }
.wiv-entry { display: flex; align-items: flex-start; gap: 9px; padding: 6px 0 6px 26px; line-height: 1.5; }
.wiv-entry-name { min-width: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
.wiv-entry-icon { display: inline-flex; width: 16px; height: 16px; flex: 0 0 16px; margin-top: .18em; color: var(--lumiverse-text-muted, GrayText); }
.wiv-entry-icon svg { width: 16px; height: 16px; }
.wiv-type-constant { color: var(--wiv-constant); }
.wiv-type-keyword { color: var(--wiv-keyword); }
.wiv-type-vector { color: var(--wiv-vector); }
.wiv-type-sticky { color: var(--wiv-sticky); }
.wiv-empty { display: grid; place-items: center; min-height: 80px; color: var(--lumiverse-text-muted, GrayText); font-size: 24px; }
.wiv-nomatch { padding: 18px 0; color: var(--lumiverse-text-muted, GrayText); text-align: center; overflow-wrap: anywhere; }
.wiv-expandable { display: block; padding: 0; }
.wiv-entry-head { display: flex; align-items: flex-start; gap: 9px; width: 100%; min-height: 40px; box-sizing: border-box; padding: 9px 0 9px 26px; background: none; border: 0; border-radius: 6px; color: inherit; font: inherit; line-height: 1.5; text-align: left; cursor: pointer; }
.wiv-entry-head:hover { background: var(--lumiverse-bg-hover, Canvas); }
.wiv-entry-head:focus-visible { outline: 2px solid var(--lumiverse-primary, Highlight); outline-offset: 1px; }
.wiv-entry-name { flex: 1 1 auto; }
.wiv-entry-head[aria-expanded="true"] .wiv-entry-name { color: var(--lumiverse-primary, Highlight); }
/* The list is the only scroller: entry text grows to its full height. */
.wiv-entry-content { margin: 2px 0 12px 26px; padding: 10px 12px; border-left: 2px solid var(--lumiverse-border, GrayText); border-radius: 0 8px 8px 0; background: var(--lumiverse-bg, Canvas); font-size: calc(15px * var(--lumiverse-font-scale, 1)); line-height: 1.65; white-space: pre-wrap; overflow-wrap: anywhere; }
.wiv-entry-content[data-state="loading"], .wiv-entry-content[data-state="error"] { color: var(--lumiverse-text-muted, GrayText); }
/* Per-entry actions: visible only while the content above is open and loaded. */
/* top:-6px cancels .wiv-list's 6px top padding so the bar sits flush and scrolling text cannot show above it. */
.wiv-entry-actions { position: sticky; top: -6px; z-index: 1; display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin: 0 0 4px; padding: 6px 0; background: var(--lumiverse-bg-deep, var(--lumiverse-bg, Canvas)); }
.wiv-entry-actions[hidden] { display: none; }
.wiv-act-collapse { margin-left: auto; min-width: 36px; padding: 6px 0; }
.wiv-act { min-height: 36px; padding: 6px 12px; background: none; border: 1px solid var(--lumiverse-border-hover, GrayText); border-radius: 9px; color: inherit; font: inherit; font-size: calc(13px * var(--lumiverse-font-scale, 1)); cursor: pointer; }
.wiv-act:hover { border-color: var(--lumiverse-primary, Highlight); color: var(--lumiverse-primary, Highlight); }
.wiv-act:disabled { opacity: .4; cursor: not-allowed; }
.wiv-act:disabled:hover { border-color: var(--lumiverse-border-hover, GrayText); color: inherit; }
.wiv-act:focus-visible { outline: 2px solid var(--lumiverse-primary, Highlight); outline-offset: 1px; }
.wiv-panel.wiv-sheet { border-radius: 16px; box-shadow: 0 12px 40px #0008; }
/* Full-content reader (host modal) */
.wiv-reader { --wiv-macro: #C084FC; --wiv-mark: #F59E7B; display: flex; flex-direction: column; gap: 10px; height: min(760px, calc(100dvh - 180px)); min-height: 280px; color: var(--lumiverse-text, CanvasText); }
[data-theme-mode="light"] .wiv-reader { --wiv-macro: #7C3AED; --wiv-mark: #C2410C; }
.wiv-reader-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; flex: 0 0 auto; }
.wiv-reader-book { flex: 0 0 auto; color: var(--lumiverse-text-muted, GrayText); font-size: calc(13px * var(--lumiverse-font-scale, 1)); overflow-wrap: anywhere; }
.wiv-reader-book:empty { display: none; }
.wiv-reader-back { border-color: var(--lumiverse-primary, Highlight); color: var(--lumiverse-primary, Highlight); }
.wiv-reader-nav { display: inline-flex; align-items: center; gap: 4px; }
.wiv-reader-nav .wiv-act { min-width: 36px; padding: 6px 0; font-size: calc(18px * var(--lumiverse-font-scale, 1)); line-height: 1; }
.wiv-reader-count { min-width: 3.6em; text-align: center; color: var(--lumiverse-text-muted, GrayText); font-size: calc(12.5px * var(--lumiverse-font-scale, 1)); font-variant-numeric: tabular-nums; }
.wiv-reader-spacer { flex: 1 1 0; }
.wiv-reader-body.wiv-content-empty { color: var(--lumiverse-text-muted, GrayText); font-style: italic; }
.wiv-reader-body { flex: 1 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding: 4px 4px 24px; font-size: calc(16px * var(--lumiverse-font-scale, 1)); line-height: 1.7; overflow-wrap: anywhere; scrollbar-width: thin; scrollbar-color: var(--lumiverse-border-hover, GrayText) transparent; }
.wiv-reader-body > :first-child { margin-top: 0; }
.wiv-reader-body p { margin: 0 0 .9em; }
.wiv-reader-body h1, .wiv-reader-body h2, .wiv-reader-body h3, .wiv-reader-body h4, .wiv-reader-body h5, .wiv-reader-body h6 { margin: 1.1em 0 .45em; line-height: 1.3; font-weight: 650; }
.wiv-reader-body h1 { font-size: 1.45em; } .wiv-reader-body h2 { font-size: 1.28em; } .wiv-reader-body h3 { font-size: 1.12em; } .wiv-reader-body h4, .wiv-reader-body h5, .wiv-reader-body h6 { font-size: 1em; }
.wiv-reader-body ul, .wiv-reader-body ol { margin: 0 0 .9em; padding-left: 1.4em; }
.wiv-reader-body li { margin: .2em 0; }
.wiv-reader-body blockquote { margin: 0 0 .9em; padding: .1em 0 .1em 12px; border-left: 3px solid var(--lumiverse-border-hover, GrayText); color: var(--lumiverse-text-muted, GrayText); }
.wiv-reader-body blockquote > * { margin-bottom: .4em; }
.wiv-reader-body hr { border: 0; border-top: 1px solid var(--lumiverse-border, GrayText); margin: 1.2em 0; }
.wiv-reader-body code { padding: .1em .35em; border-radius: 5px; background: var(--lumiverse-bg-deep, var(--lumiverse-bg, Canvas)); font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: .9em; }
.wiv-reader-body pre { margin: 0 0 .9em; padding: 10px 12px; overflow-x: auto; border-radius: 9px; background: var(--lumiverse-bg-deep, var(--lumiverse-bg, Canvas)); }
.wiv-reader-body pre code { padding: 0; background: none; }
.wiv-reader-body.wiv-reader-raw { white-space: pre-wrap; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: calc(14.5px * var(--lumiverse-font-scale, 1)); line-height: 1.75; }
.wiv-macro { color: var(--wiv-macro); }
.wiv-macro-sep { opacity: .55; }
.wiv-md-mark { color: var(--wiv-mark); }
.wiv-content-empty { color: var(--lumiverse-text-muted, GrayText); font-style: italic; }
.wiv-content-retry { display: inline-block; margin-left: 8px; padding: 2px 8px; background: none; border: 1px solid var(--lumiverse-border-hover, GrayText); border-radius: 6px; color: inherit; font: inherit; font-size: 12px; cursor: pointer; }
.wiv-content-retry:hover { border-color: var(--lumiverse-primary, Highlight); color: var(--lumiverse-primary, Highlight); }
.wiv-content-retry:focus-visible { outline: 2px solid var(--lumiverse-primary, Highlight); outline-offset: 1px; }
.wiv-settings { padding: 16px; color: var(--lumiverse-text, CanvasText); background: var(--lumiverse-bg, Canvas); border: 1px solid var(--lumiverse-border, GrayText); border-radius: var(--lumiverse-radius-lg, 12px); }
.wiv-settings h3 { margin: 0 0 16px; font: inherit; font-weight: 600; }
.wiv-setting-status { margin: 8px 0 0; color: var(--lumiverse-text-muted, GrayText); font-size: 12px; }
.wiv-setting-status:empty { display: none; }
@media (prefers-reduced-motion: reduce) { .wiv-trigger, .wiv-chevron-wrap { transition: none; } }
/* ── Lumi's Keyword Atelier ─────────────────────────────────────────────── */
.wiv-atelier { display: flex; flex-direction: column; gap: 10px; height: min(560px, max(400px, calc(100vh - 260px))); min-height: 320px; font-size: calc(13.5px * var(--lumiverse-font-scale, 1)); }
.wiv-atelier-brand { display: flex; align-items: center; gap: 10px; flex: 0 0 auto; }
.wiv-atelier-paw { display: inline-flex; width: 34px; height: 34px; flex: 0 0 34px; align-items: center; justify-content: center; border: 1px solid var(--lumiverse-border, GrayText); border-radius: 11px; color: var(--lumiverse-primary, Highlight); background: var(--lumiverse-bg-deep, var(--lumiverse-bg, Canvas)); }
.wiv-atelier-paw svg { width: 18px; height: 18px; display: block; }
.wiv-atelier-name { font-weight: 650; line-height: 1.3; }
.wiv-atelier-tagline { color: var(--lumiverse-text-muted, GrayText); font-size: calc(11px * var(--lumiverse-font-scale, 1)); }
.wiv-atelier-body { flex: 1 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding-right: 4px; scrollbar-width: thin; scrollbar-color: var(--lumiverse-border-hover, GrayText) transparent; }
.wiv-atelier-screen { display: flex; flex-direction: column; gap: 10px; }
.wiv-atelier-footer { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex: 0 0 auto; padding-top: 10px; border-top: 1px solid var(--lumiverse-border, GrayText); }
.wiv-atelier-footer-left, .wiv-atelier-footer-right { display: flex; gap: 8px; align-items: center; min-width: 0; }
.wiv-atelier-btn { min-height: 36px; padding: 7px 13px; border: 1px solid var(--lumiverse-border-hover, GrayText); border-radius: 10px; background: var(--lumiverse-bg-hover, Canvas); color: var(--lumiverse-text, CanvasText); font: inherit; font-size: calc(12.5px * var(--lumiverse-font-scale, 1)); font-weight: 600; cursor: pointer; transition: border-color 140ms, background 140ms; }
.wiv-atelier-btn:hover:not(:disabled) { border-color: var(--lumiverse-primary, Highlight); }
.wiv-atelier-btn:focus-visible { outline: 2px solid var(--lumiverse-primary, Highlight); outline-offset: 1px; }
.wiv-atelier-btn:disabled { opacity: .45; cursor: not-allowed; }
.wiv-atelier-btn.primary { background: var(--lumiverse-primary, Highlight); border-color: var(--lumiverse-primary, Highlight); color: var(--lumiverse-primary-contrast, var(--lumiverse-bg, Canvas)); }
.wiv-atelier-btn.danger { color: var(--lumiverse-danger, #c0392b); border-color: var(--lumiverse-danger, #c0392b); background: none; }
.wiv-atelier-btn.small { min-height: 30px; padding: 4px 10px; font-size: calc(11.5px * var(--lumiverse-font-scale, 1)); }
.wiv-atelier-callout { padding: 9px 11px; border: 1px solid var(--lumiverse-border, GrayText); border-left: 3px solid var(--lumiverse-border-hover, GrayText); border-radius: 10px; font-size: calc(12px * var(--lumiverse-font-scale, 1)); line-height: 1.55; display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.wiv-atelier-callout.warn { border-left-color: #d9a441; }
.wiv-atelier-callout.error { border-left-color: var(--lumiverse-danger, #c0392b); color: var(--lumiverse-danger, #c0392b); }
.wiv-atelier-callout.ok { border-left-color: #4caf7d; }
.wiv-atelier-card { border: 1px solid var(--lumiverse-border, GrayText); border-radius: 12px; padding: 11px 12px; display: flex; flex-direction: column; gap: 8px; background: var(--lumiverse-bg-deep, var(--lumiverse-bg, Canvas)); }
.wiv-atelier-card-title { font-weight: 650; }
.wiv-atelier-muted { color: var(--lumiverse-text-muted, GrayText); font-size: calc(11.5px * var(--lumiverse-font-scale, 1)); line-height: 1.5; overflow-wrap: anywhere; }
.wiv-atelier-check { display: flex; align-items: flex-start; gap: 9px; cursor: pointer; }
.wiv-atelier-check input { width: 16px; height: 16px; flex: 0 0 16px; margin: 2px 0 0; accent-color: var(--lumiverse-primary, Highlight); }
.wiv-atelier-check-label { line-height: 1.4; }
.wiv-atelier-check-hint { color: var(--lumiverse-text-muted, GrayText); font-size: calc(11px * var(--lumiverse-font-scale, 1)); line-height: 1.45; }
.wiv-atelier-field { display: flex; flex-direction: column; gap: 5px; min-width: 0; }
.wiv-atelier-label { font-size: calc(11px * var(--lumiverse-font-scale, 1)); font-weight: 650; color: var(--lumiverse-text-muted, GrayText); letter-spacing: .02em; }
.wiv-atelier-select, .wiv-atelier-input { min-height: 34px; padding: 6px 9px; border: 1px solid var(--lumiverse-border-hover, GrayText); border-radius: 9px; background: var(--lumiverse-bg, Canvas); color: var(--lumiverse-text, CanvasText); font: inherit; font-size: calc(12.5px * var(--lumiverse-font-scale, 1)); }
.wiv-atelier-input:focus, .wiv-atelier-select:focus { outline: 2px solid var(--lumiverse-primary, Highlight); outline-offset: 1px; }
.wiv-atelier-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 9px; }
.wiv-atelier-row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
.wiv-atelier-stats { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
.wiv-atelier-stat { border: 1px solid var(--lumiverse-border, GrayText); border-radius: 11px; padding: 9px 10px; background: var(--lumiverse-bg-deep, var(--lumiverse-bg, Canvas)); min-width: 0; }
.wiv-atelier-stat-n { font-size: calc(17px * var(--lumiverse-font-scale, 1)); font-weight: 700; font-variant-numeric: tabular-nums; line-height: 1.2; }
.wiv-atelier-stat-l { color: var(--lumiverse-text-muted, GrayText); font-size: calc(10px * var(--lumiverse-font-scale, 1)); margin-top: 3px; line-height: 1.4; }
.wiv-atelier-track { height: 8px; border-radius: 999px; background: var(--lumiverse-bg-deep, var(--lumiverse-bg, Canvas)); border: 1px solid var(--lumiverse-border, GrayText); overflow: hidden; }
.wiv-atelier-bar { height: 100%; width: 0; border-radius: 999px; background: var(--lumiverse-primary, Highlight); transition: width 220ms ease; }
.wiv-atelier-status { font-weight: 700; font-size: calc(14px * var(--lumiverse-font-scale, 1)); }
.wiv-atelier-summary { font-weight: 600; }
.wiv-atelier-review-controls { display: grid; grid-template-columns: minmax(0, 1fr) minmax(120px, auto); gap: 8px; }
.wiv-atelier-review-list { display: flex; flex-direction: column; gap: 8px; }
.wiv-atelier-review-item { display: flex; gap: 9px; align-items: flex-start; border: 1px solid var(--lumiverse-border, GrayText); border-radius: 11px; padding: 9px 10px; }
.wiv-atelier-review-item.accepted { border-color: var(--lumiverse-primary, Highlight); }
.wiv-atelier-review-item input[type="checkbox"] { width: 16px; height: 16px; flex: 0 0 16px; margin: 3px 0 0; accent-color: var(--lumiverse-primary, Highlight); }
.wiv-atelier-review-main { display: flex; flex-direction: column; gap: 6px; min-width: 0; flex: 1 1 auto; }
.wiv-atelier-review-head { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; }
.wiv-atelier-review-source { font-weight: 650; overflow-wrap: anywhere; }
.wiv-atelier-review-meta { color: var(--lumiverse-text-muted, GrayText); font-size: calc(10.5px * var(--lumiverse-font-scale, 1)); }
.wiv-atelier-chip { border: 1px solid var(--lumiverse-border-hover, GrayText); border-radius: 999px; padding: 1px 7px; font-size: calc(9.5px * var(--lumiverse-font-scale, 1)); color: var(--lumiverse-text-muted, GrayText); }
.wiv-atelier-pagination { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.wiv-atelier-settings .wiv-atelier-desc { margin: -6px 0 10px; color: var(--lumiverse-text-muted, GrayText); font-size: calc(12px * var(--lumiverse-font-scale, 1)); line-height: 1.55; }
.wiv-atelier-settings h3 { display: flex; align-items: center; gap: 8px; }
.wiv-atelier-settings .wiv-atelier-paw { width: 26px; height: 26px; flex-basis: 26px; border-radius: 8px; }
.wiv-atelier-settings .wiv-atelier-paw svg { width: 15px; height: 15px; }
@media (max-width: 560px) { .wiv-atelier-grid, .wiv-atelier-stats, .wiv-atelier-review-controls { grid-template-columns: 1fr; } .wiv-atelier { height: min(520px, calc(100vh - 200px)); } }
@media (prefers-reduced-motion: reduce) { .wiv-atelier-bar, .wiv-atelier-btn { transition: none; } }
`
