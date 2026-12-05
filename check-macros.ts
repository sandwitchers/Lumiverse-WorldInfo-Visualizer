// Pure check for the reader's macro splitter. Run: bun check-macros.ts (or: npx tsx check-macros.ts)
import { splitMacros } from './src/markdown'
const show = (t: string) => splitMacros(t).map(p => (p.macro ? `[${p.text}]` : p.text)).join('|')
const cases: Array<[string, string]> = [
  ['# Setting {{user}}{{if::{{var::user}}!=3}}(PC){{/if}}', '# Setting |[{{user}}]|[{{if::{{var::user}}!=3}}]|(PC)|[{{/if}}]'],
  ['{{persona}}', '[{{persona}}]'],
  ['plain text', 'plain text'],
  ['broken {{user and more', 'broken {{user and more'],
  ['a {{x}}}', 'a |[{{x}}]|}'],
]
for (const [input, expected] of cases) {
  const got = show(input)
  if (got !== expected) throw new Error(`splitMacros(${JSON.stringify(input)}): expected ${expected}, got ${got}`)
}
console.log('macros OK:', cases.length, 'cases')
