// Compares src/lib/bw/musical-bible.ts with Bible Hub's folder of recordings:
// node scripts/check-musical-bible.mjs  (by hand, now and then)
import { musicalAudioUrl } from "../src/lib/bw/musical-bible.ts"

const CODES = (
  "GEN EXO LEV NUM DEU JOS JDG RUT 1SA 2SA 1KI 2KI 1CH 2CH EZR NEH EST JOB PSA PRO ECC SNG ISA JER LAM EZK DAN HOS " +
  "JOL AMO OBA JON MIC NAM HAB ZEP HAG ZEC MAL MAT MRK LUK JHN ACT ROM 1CO 2CO GAL EPH PHP COL 1TH 2TH 1TI 2TI TIT " +
  "PHM HEB JAS 1PE 2PE 1JN 2JN 3JN JUD REV"
).split(" ")
const list = await fetch("https://openbible.com/audio/bsb_musical/")
if (!list.ok) throw new Error(`bsb_musical: HTTP ${list.status}`)
const files = new Set([...(await list.text()).matchAll(/href="([^"/]+\.mp3)"/g)].map((x) => x[1]))
const named = new Set()
for (const book of CODES) for (let c = 1, u; (u = musicalAudioUrl("eng", book, c)); c++) named.add(u.split("/").pop())
const wrong = [...named].filter((f) => !files.has(f))
const more = [...files].filter((f) => !named.has(f))
console.log(`Musical Bible: ${named.size} chapters here, ${files.size} in their folder`)
if (wrong.length) console.log(`not in their folder: ${wrong.slice(0, 20).join(", ")}`)
if (more.length) console.log(`not here: ${more.slice(0, 20).join(", ")}`)
process.exitCode = wrong.length || more.length ? 1 : 0
