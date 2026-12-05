// Smallest check that fails if the lenient YAML parser regresses.
// Run: bun check-parser.ts   (or: npx tsx check-parser.ts)
import { parseYamlTranslations } from './src/translator-core'

const batch = [
  { id: '001', text: 'dark forest', primary: true, secondary: false, entryCount: 1 },
  { id: '002', text: 'Elara', primary: true, secondary: false, entryCount: 1 },
]
const ok = ['hutan gelap', 'Elara']
const y = 'translations:\n  - id: "001"\n    text: "hutan gelap"\n  - id: "002"\n    text: "Elara"'
const good: Record<string, unknown> = {
  clean: y,
  fenced: '```yaml\n' + y + '\n```',
  trailingNote: y + '\n\nCatatan: nama dipertahankan.',
  prefaceFence: 'Berikut hasilnya:\n```yaml\n' + y + '\n```\nSemoga membantu!',
  unpaddedUnquoted: 'translations:\n  - id: 1\n    text: hutan gelap\n  - id: 2\n    text: Elara',
  noIndent: '- id: "001"\n  text: "hutan gelap"\n- id: "002"\n  text: "Elara"',
  trailingComment: 'translations:\n  - id: "001"\n    text: "hutan gelap" # ok\n  - id: "002"\n    text: "Elara"',
  thinkTag: '<think>- id: x</think>\n' + y,
  json: '{"translations":[{"id":"001","text":"hutan gelap"},{"id":"002","text":"Elara"}]}',
  objectContent: { content: y, finish_reason: 'stop' },
}
for (const [name, input] of Object.entries(good)) {
  const got = JSON.stringify(parseYamlTranslations(input, batch))
  if (got !== JSON.stringify(ok)) throw new Error(`${name}: expected ${JSON.stringify(ok)}, got ${got}`)
}
for (const [name, input] of Object.entries({ empty: '', prose: 'Maaf, saya tidak bisa.', missingOne: '- id: "001"\n  text: "hutan gelap"' })) {
  try { parseYamlTranslations(input, batch) } catch (error) {
    if (!(error as { invalidFormat?: boolean }).invalidFormat) throw new Error(`${name}: error must carry invalidFormat so the batch splits`)
    continue
  }
  throw new Error(`${name}: should have thrown`)
}
console.log('parser OK:', Object.keys(good).length, 'good cases,', 3, 'bad cases')
