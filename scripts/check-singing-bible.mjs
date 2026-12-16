// Compares src/lib/bw/singing-bible.ts with TheSinging.Bible's own catalogue:
// node scripts/check-singing-bible.mjs  (by hand, now and then; they add styles)
import { SUNG, sungAudioUrl, sungOptions } from "../src/lib/bw/singing-bible.ts"

const res = await fetch("https://thesinging.bible/manifest.json")
if (!res.ok) throw new Error(`manifest.json: HTTP ${res.status}`)
const m = await res.json()
const CODES = (
  "GEN EXO LEV NUM DEU JOS JDG RUT 1SA 2SA 1KI 2KI 1CH 2CH EZR NEH EST JOB PSA PRO ECC SNG ISA JER LAM EZK DAN HOS " +
  "JOL AMO OBA JON MIC NAM HAB ZEP HAG ZEC MAL MAT MRK LUK JHN ACT ROM 1CO 2CO GAL EPH PHP COL 1TH 2TH 1TI 2TI TIT " +
  "PHM HEB JAS 1PE 2PE 1JN 2JN 3JN JUD REV"
).split(" ")
const theirs = new Set()
for (const [recording, books] of Object.entries(m.availability))
  for (const [book, chapters] of Object.entries(books))
    for (const c of chapters) theirs.add(`${recording}/${book}/${String(c).padStart(3, "0")}`)

const ours = new Set()
for (const [iso, e] of Object.entries(SUNG))
  for (const { id: style } of e.styles)
    for (const voice of e.voices)
      for (const book of CODES)
        for (let c = 1; sungOptions(iso, book, c); c++)
          ours.add(new URL(sungAudioUrl(iso, book, c, { style, voice })).pathname.slice(1, -4))

const recordings = (set) => [...new Set([...set].map((p) => p.split("/").slice(0, 4).join("/")))]
const gone = [...ours].filter((p) => !theirs.has(p))
const extra = [...theirs].filter((p) => !ours.has(p))
console.log(`${ours.size} chapters here, ${theirs.size} in their catalogue`)
if (gone.length) console.log(`${gone.length} here that they do not have: ${recordings(gone).join(", ")}`)
if (extra.length) console.log(`${extra.length} of theirs not here: ${recordings(extra).join(", ")}`)
// (The catalogue gives English names; their site words the others' itself.)
for (const e of [SUNG.eng])
  for (const s of e.styles) {
    const t = m.styles.find((x) => x.id === s.id)
    if (t && t.name !== s.name) console.log(`name of ${s.id}: "${t.name}" there, "${s.name}" here`)
  }
process.exitCode = gone.length || extra.length ? 1 : 0
