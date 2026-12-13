#!/usr/bin/env node
/**
 * Update src/data/draft-editions.json: for every draft repository listed in
 * config/drafts.toml, its language, names, books and chapters.
 *
 * Run via: pnpm update-drafts   (and automatically before every build)
 *
 * Why at build time: a repository has no index of its own, and listing its
 * files needs the GitHub API, which a visitor's browser may not call often
 * enough (60 requests an hour per address). The chapters themselves are
 * fetched live when read (raw.githubusercontent.com), so an edit shows at
 * once; only a NEW chapter or book waits for the next build.
 *
 * A repository that can't be read keeps its entry from the file as it is
 * (the committed one), so a build never loses a draft over a network error.
 * The file is rewritten only when something changed. Set GITHUB_TOKEN to
 * raise the API limit.
 *
 * A draft joined with a published text ([draft.published]): the published
 * text's books, their names (\h) and chapters (\c), read from its USFM
 * files at the pinned commit.
 */

import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { parse } from "smol-toml"

const OUT = "src/data/draft-editions.json"
const BOOKS = "GEN EXO LEV NUM DEU JOS JDG RUT 1SA 2SA 1KI 2KI 1CH 2CH EZR NEH EST JOB PSA PRO ECC SNG ISA JER LAM EZK DAN HOS JOL AMO OBA JON MIC NAM HAB ZEP HAG ZEC MAL MAT MRK LUK JHN ACT ROM 1CO 2CO GAL EPH PHP COL 1TH 2TH 1TI 2TI TIT PHM HEB JAS 1PE 2PE 1JN 2JN 3JN JUD REV".split(" ")

const headers = process.env.GITHUB_TOKEN ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}

async function get(url, as = "json") {
  const res = await fetch(url, { headers: url.includes("api.github.com") ? headers : {} })
  if (!res.ok) throw new Error(`${url}: ${res.status}`)
  return as === "json" ? res.json() : res.text()
}

/** "# 1 Mosebog, kapitel 20" → "1 Mosebog"; "# Psalm 23" → "Psalm". */
export function bookNameOf(title) {
  const t = title.replace(/^#\s*/, "").trim()
  return (t.includes(",") ? t.replace(/,[^,]*$/, "") : t.replace(/\s+\d+\s*$/, "")).trim()
}

async function readPublished({ name, short, credit, licence, repo, commit, path, pattern, format = "usfm" }) {
  if (format !== "usfm" && format !== "usx") throw new Error(`published text: format ${format} is not read`)
  const re = new RegExp(pattern)
  const list = await get(`https://api.github.com/repos/${repo}/contents/${path}?ref=${commit}`)
  const base = `https://raw.githubusercontent.com/${repo}/${commit}/${path}/`
  const books = {}
  for (const { name: file } of list) {
    const book = re.exec(file)?.[1]
    if (!book || !BOOKS.includes(book)) continue
    const usfm = await get(base + file, "text")
    const chapters =
      format === "usx"
        ? [...usfm.matchAll(/<chapter\b[^>]*\bnumber="(\d+)"[^>]*\bsid=/g)].map((m) => Number(m[1]))
        : [...usfm.matchAll(/^\\c\s+(\d+)/gm)].map((m) => Number(m[1]))
    const h =
      format === "usx"
        ? /<para\b[^>]*\bstyle="h"[^>]*>([^<]+)</.exec(usfm)?.[1]?.trim()
        : /^\\h\s+(.+?)\s*$/m.exec(usfm)?.[1]
    if (chapters.length) books[book] = { file, name: h ?? book, chapters }
  }
  return { name, short, credit, licence, format, base, books }
}

async function readDraft({ repo, branch = "main", code, review, published }) {
  const name = repo.split("/")[1]
  const raw = `https://raw.githubusercontent.com/${repo}/${branch}`
  const [tree, language] = await Promise.all([
    get(`https://api.github.com/repos/${repo}/git/trees/${branch}?recursive=1`),
    get(`${raw}/.tanakh/language.json`),
  ])
  if (tree.truncated) throw new Error(`${repo}: file list truncated`)
  const chapters = {}
  for (const { path } of tree.tree) {
    const m = /^([1-3A-Z]{3})\/\1_(\d{3})\.md$/.exec(path)
    if (m && BOOKS.includes(m[1])) (chapters[m[1]] ??= []).push(Number(m[2]))
  }
  const books = {}
  let draftWord = null
  for (const book of BOOKS) {
    const list = chapters[book]?.sort((a, b) => a - b)
    if (!list?.length) continue
    // The book's name in the language, from its first chapter's title.
    const md = await get(`${raw}/${book}/${book}_${String(list[0]).padStart(3, "0")}.md`, "text")
    const title = md.split("\n").find((l) => l.startsWith("# "))
    draftWord ??= /^\s*maturity:\s*"(.*)"\s*$/m.exec(md)?.[1] ?? null
    books[book] = { name: title ? bookNameOf(title) : book, chapters: list }
  }
  return [
    code ?? `${name}-x-tanakh`,
    {
      repo,
      branch,
      language: language.code,
      bcp47: language.bcp47 ?? language.code,
      name: language.name,
      native: language.native ?? language.name,
      draftWord,
      review: review ? review.replaceAll("{repo}", name) : null,
      ...(published ? { published: await readPublished(published) } : {}),
      books,
    },
  ]
}

if (import.meta.url === `file://${process.argv[1]}`) {
  console.log(`\n── Updating draft editions (config/drafts.toml) ──\n`)
  const config = parse(readFileSync("config/drafts.toml", "utf8"))
  const before = existsSync(OUT) ? JSON.parse(readFileSync(OUT, "utf8")) : { editions: {} }
  const editions = {}
  for (const d of config.draft ?? []) {
    try {
      const [code, entry] = await readDraft({ review: config.review, ...d })
      editions[code] = entry
      const n = Object.values(entry.books).reduce((s, b) => s + b.chapters.length, 0)
      console.log(`  ✓ ${code}: ${Object.keys(entry.books).length} books, ${n} chapters`)
      if (entry.published) {
        const p = Object.values(entry.published.books).reduce((s, b) => s + b.chapters.length, 0)
        console.log(`    + ${entry.published.short}: ${Object.keys(entry.published.books).length} books, ${p} chapters published`)
      }
    } catch (e) {
      const kept = Object.entries(before.editions ?? {}).find(([, v]) => v.repo === d.repo)
      if (kept && config.review) kept[1].review = (d.review ?? config.review).replaceAll("{repo}", d.repo.split("/")[1])
      if (kept) editions[kept[0]] = kept[1]
      console.warn(`  ! ${d.repo}: ${e.message}${kept ? " (kept as it was)" : " (left out)"}`)
    }
  }
  const lines = Object.entries(editions).map(([code, e]) => {
    const { books, ...rest } = e
    const bookLines = Object.entries(books)
      .map(([b, v]) => `        ${JSON.stringify(b)}: ${JSON.stringify(v)}`)
      .join(",\n")
    return `    ${JSON.stringify(code)}: ${JSON.stringify(rest).slice(0, -1)},\n      "books": {\n${bookLines}\n      }\n    }`
  })
  const text =
    `{\n  "note": "Generated by scripts/update-drafts.mjs from config/drafts.toml. Do not edit by hand.",\n` +
    `  "editions": {\n${lines.join(",\n")}\n  }\n}\n`
  if (existsSync(OUT) && readFileSync(OUT, "utf8") === text) console.log(`\n  ${OUT}: no change\n`)
  else {
    writeFileSync(OUT, text)
    console.log(`\n  ✓ ${OUT} written\n`)
  }
}
