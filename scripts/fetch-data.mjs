#!/usr/bin/env node
/**
 * Fetch build-time data:
 *   1. PKF data from the se-regional-data GitHub release
 *   2. Language catalog from cdn.bibel.wiki
 *   3. The list of languages with any text (catalog/index.json) from cdn.bibel.wiki
 *
 * English/BSB text now comes live from helloAO (see src/lib/reader/helloaoCatalog.ts
 * and helloaoChapterRender.ts) — this script no longer fetches/generates any local
 * BSB data.
 *
 * Run via: pnpm fetch:data   (or automatically as prebuild)
 *
 * Environment variables:
 *   DATA_REPO          — GitHub repo for PKF (default: larsgson/se-regional-data)
 *   DATA_RELEASE_TAG   — Release tag (default: "latest")
 *   SKIP_DATA_FETCH    — Set to "1" to skip (useful in CI when data is cached)
 */

import { execSync } from "node:child_process"
import { existsSync, mkdirSync, rmSync, writeFileSync, readFileSync, symlinkSync, lstatSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { createHash } from "node:crypto"

// Read .env too (Node's own loader; variables already set in the environment
// win), so a local build finds PUBLIC_PKF_BASE_URL without exporting it.
try {
  process.loadEnvFile()
} catch {
  // no .env
}

const REPO = process.env.DATA_REPO ?? "larsgson/se-regional-data"
const TAG = process.env.DATA_RELEASE_TAG ?? "latest"
const SKIP = process.env.SKIP_DATA_FETCH === "1"
const DATA_DIR = "data/pkf"
const PUBLIC_DIR = "public"

if (SKIP) {
  console.log("SKIP_DATA_FETCH=1 — skipping data fetch.")
  process.exit(0)
}

// ── 1. PKF data ──
//
// Two modes:
//   • PUBLIC_PKF_BASE_URL set → the browser fetches .pkf data from the CDN, so
//     the build only needs the small manifest.json (regions.ts imports it at
//     build time). The ~732 MB tar is NOT downloaded.
//   • unset → serve .pkf from the in-deploy /pkf, so download + extract the tar.
//
// In BOTH modes we must ensure data/pkf/manifest.json exists, because the
// global tar does NOT contain it (it's a separate release asset).

const PKF_BASE = (process.env.PUBLIC_PKF_BASE_URL ?? "").trim().replace(/\/+$/, "")
const manifestPath = join(DATA_DIR, "manifest.json")

function hasFullPkfData() {
  if (!existsSync(DATA_DIR)) return false
  // Any entry besides manifest.json / dotfiles means the tree is extracted.
  return readdirSync(DATA_DIR).some((n) => n !== "manifest.json" && !n.startsWith("."))
}

const needManifest = !existsSync(manifestPath)
const needFullData = !PKF_BASE && !hasFullPkfData()

if (!needManifest && !needFullData) {
  console.log(`PKF data already present — skipping.`)
} else {
  console.log(`\n── Fetching PKF data from ${REPO} (tag: ${TAG}) ──\n`)
  mkdirSync(DATA_DIR, { recursive: true })

  // Lazily fetched only when we actually need the GitHub release (full data, or
  // manifest fallback). Avoids an API call when the CDN can serve the manifest.
  let releaseInfo = null
  async function getReleaseInfo() {
    if (releaseInfo) return releaseInfo
    const releaseApi =
      TAG === "latest"
        ? `https://api.github.com/repos/${REPO}/releases/latest`
        : `https://api.github.com/repos/${REPO}/releases/tags/${TAG}`
    const res = await fetch(releaseApi, { headers: { Accept: "application/vnd.github+json" } })
    if (!res.ok) throw new Error(`GitHub API ${res.status}: ${res.statusText}`)
    releaseInfo = await res.json()
    console.log(`Release: ${releaseInfo.tag_name} (${releaseInfo.name ?? ""})`)
    return releaseInfo
  }

  // 1a. Ensure manifest.json (build-time dependency of regions.ts).
  if (needManifest) {
    let manifestText = null
    // Prefer the CDN when externalized — single source of truth.
    if (PKF_BASE) {
      try {
        const r = await fetch(`${PKF_BASE}/pkf/manifest.json`)
        if (r.ok) { manifestText = await r.text(); console.log("  ✓ manifest.json (from CDN)") }
      } catch { /* fall through to GitHub */ }
    }
    // Fallback: the standalone manifest asset on the GitHub release.
    if (!manifestText) {
      const info = await getReleaseInfo()
      const a = info.assets?.find((x) => x.name.startsWith("manifest-global") && x.name.endsWith(".json"))
      if (!a) { console.error("No standalone manifest-global-*.json asset found."); process.exit(1) }
      const r = await fetch(a.browser_download_url)
      if (!r.ok) { console.error(`Failed to fetch manifest: ${r.status}`); process.exit(1) }
      manifestText = await r.text()
      console.log(`  ✓ manifest.json (from release asset ${a.name})`)
    }
    writeFileSync(manifestPath, manifestText)
  }

  // 1b. Full data — only when serving from the in-deploy /pkf (no CDN).
  if (needFullData) {
    const info = await getReleaseInfo()
    const asset = info.assets?.find((a) => a.name.endsWith(".tar.zstd") || a.name.endsWith(".tar.zst"))
    if (!asset) {
      console.error("No .tar.zstd asset found in release. Available assets:")
      for (const a of info.assets ?? []) console.error(`  - ${a.name}`)
      process.exit(1)
    }

    console.log(`Downloading ${asset.name} (${(asset.size / 1e6).toFixed(1)} MB)...`)
    const tmpDir = join("data", ".fetch-tmp")
    mkdirSync(tmpDir, { recursive: true })
    const archivePath = join(tmpDir, asset.name)

    try {
      execSync(`curl -fSL -o "${archivePath}" "${asset.browser_download_url}"`, { stdio: "inherit" })
    } catch {
      console.error("Download failed.")
      rmSync(tmpDir, { recursive: true, force: true })
      process.exit(1)
    }

    const checksumAsset = info.assets?.find(
      (a) => a.name === asset.name + ".sha256" || a.name === "checksums.txt"
    )
    if (checksumAsset) {
      console.log("Verifying checksum...")
      try {
        const res = await fetch(checksumAsset.browser_download_url)
        const checksumText = await res.text()
        const expected = checksumText.split("\n").find((l) => l.includes(asset.name))
        if (expected) {
          const hash = createHash("sha256").update(readFileSync(archivePath)).digest("hex")
          const expectedHash = expected.split(/\s+/)[0]
          if (hash !== expectedHash) {
            console.error(`Checksum mismatch! Expected ${expectedHash}, got ${hash}`)
            rmSync(tmpDir, { recursive: true, force: true })
            process.exit(1)
          }
          console.log("  ✓ Checksum verified")
        }
      } catch (err) {
        console.warn(`  ⚠ Could not verify checksum: ${err.message}`)
      }
    }

    console.log(`Extracting to ${DATA_DIR}/...`)
    try {
      execSync(`tar --use-compress-program=unzstd --warning=no-unknown-keyword -xf "${archivePath}" -C "${DATA_DIR}"`, { stdio: "inherit" })
    } catch {
      try {
        execSync(`zstd -d "${archivePath}" --stdout | tar --warning=no-unknown-keyword -xf - -C "${DATA_DIR}"`, { stdio: "inherit" })
      } catch {
        console.error("Extraction failed. Ensure zstd is installed: brew install zstd")
        rmSync(tmpDir, { recursive: true, force: true })
        process.exit(1)
      }
    }
    rmSync(tmpDir, { recursive: true, force: true })
    console.log(`  ✓ PKF data ready`)
  } else if (PKF_BASE) {
    console.log(`  PUBLIC_PKF_BASE_URL=${PKF_BASE} — serving .pkf from CDN; skipped the ~732 MB data download.`)
  }
}

// Ensure public/pkf symlink
ensureSymlink("../data/pkf", "public/pkf")

// ── 2. Language catalog (from cdn.bibel.wiki) ──
//
// Browser-fetched at runtime from public/:
//   • ALL-langs-compact.json / ALL-langs-mini.json  — language names + catalog
// Story CONTENT (markdown/locales) is committed in this repo, so it is NOT fetched.
//
// This — and the per-language fileset resolution now done live via
// src/lib/bw/dbt-media.ts's loadLanguageMedia() (see language-store.ts's
// loadLanguageData()) — used to come from bible-story-builder's GitHub
// releases/raw main-branch export/ (ALL-langs-compact.json, ALL-langs-mini.json,
// and a separately-downloaded ALL-langs-data.zip per-language fileset index).
// Retired 2026-09 once that repo went private, breaking both the
// unauthenticated raw-file fetch and the release-asset download on Netlify
// (no GitHub auth available there for a private repo). cdn.bibel.wiki
// already aggregates this same per-language data live across DBT/PKF/
// helloao — a better source of truth than a second, separately-built repo
// — so this repo no longer depends on bible-story-builder for anything.
//
// (Per-template audio TIMING was retired the same way, earlier: it was a
// frozen, periodically-stale duplicate of data cdn.bibel.wiki already
// serves live — see loadBookTiming()/fetchTimingData() in dbt-media.ts /
// StoryReaderIsland.tsx.)

if (existsSync(join(PUBLIC_DIR, "ALL-langs-compact.json")) && existsSync(join(PUBLIC_DIR, "ALL-langs-mini.json"))) {
  console.log(`Language catalog already present at ${PUBLIC_DIR}/ — skipping.`)
} else {
  console.log(`\n── Fetching language catalog from cdn.bibel.wiki ──\n`)

  const langsCatalogSources = {
    "ALL-langs-compact.json": "https://cdn.bibel.wiki/catalog/langs.json",
    "ALL-langs-mini.json": "https://cdn.bibel.wiki/catalog/langs-mini.json",
  }
  for (const [f, url] of Object.entries(langsCatalogSources)) {
    const r = await fetch(url)
    if (!r.ok) { console.error(`Failed to fetch ${f} from ${url}: ${r.status}`); process.exit(1) }
    writeFileSync(join(PUBLIC_DIR, f), await r.text())
    console.log(`  ✓ ${f} (from cdn.bibel.wiki)`)
  }
}

// bibles' canonical iso -> {name, vernacular} catalog (doc/language-
// names.md), unioning DBT/PKF/OBS name sources — published 2026-09-15
// specifically to replace the multi-tier local name-fallback logic this
// app used to maintain (src/lib/bw/language-name-catalog.ts). Baked into
// public/ as a build-time snapshot for languageNames.ts's synchronous,
// server-side use (page titles); the client-side consumers (language-
// store.ts, language-list.ts) fetch the live endpoint directly instead,
// same freshness tradeoff ALL-langs-compact.json above already accepts.
if (existsSync(join(PUBLIC_DIR, "language-names-catalog.json"))) {
  console.log(`Language-names catalog already present at ${PUBLIC_DIR}/ — skipping.`)
} else {
  console.log(`\n── Fetching language-names catalog from cdn.bibel.wiki ──\n`)
  const url = "https://cdn.bibel.wiki/dbt/_app/language-names.json"
  const r = await fetch(url)
  if (!r.ok) { console.error(`Failed to fetch language-names-catalog.json from ${url}: ${r.status}`); process.exit(1) }
  writeFileSync(join(PUBLIC_DIR, "language-names-catalog.json"), await r.text())
  console.log(`  ✓ language-names-catalog.json (from cdn.bibel.wiki)`)
}

// ── 3. Languages with text (from cdn.bibel.wiki/catalog/index.json) ──
//
// bcv-commons/bibles' existence index (doc/catalog-index.md): one row per
// (iso, canon, source) that has text anywhere. The build only needs the set
// of languages with any text, for each region's "available languages"
// (src/lib/data/regions.ts). Which edition to read is worked out in the
// browser, from the language's own small catalog files
// (src/lib/bw/default-text-source.ts, text-edition.ts).
//
// Only a non-empty cached list counts as fetched: a failed fetch writes []
// so the build still has a JSON module to import, and must be retried.
const TEXT_ISOS_PATH = "data/text-isos.json"
const hasCachedTextIsos = (() => {
  try {
    return JSON.parse(readFileSync(TEXT_ISOS_PATH, "utf8")).length > 0
  } catch {
    return false
  }
})()
if (hasCachedTextIsos) {
  console.log(`Language text index already present at ${TEXT_ISOS_PATH} — skipping.`)
} else {
  console.log(`\n── Fetching language text index from cdn.bibel.wiki ──\n`)
  mkdirSync("data", { recursive: true })
  try {
    const res = await fetch("https://cdn.bibel.wiki/catalog/index.json")
    if (!res.ok) throw new Error(`fetch catalog/index.json: ${res.status}`)
    const index = await res.json()
    if (index.schema_version != null && index.schema_version > 1) {
      console.warn(`  ⚠ catalog/index.json schema_version is ${index.schema_version}; this script was written for 1.`)
    }
    // Only sources the reader can read: DBT, helloAO, PKF, and our published
    // editions (eBible, CrossWire, Door43); openbible only where an edition
    // is allow-listed (src/data/openbible-editions.json). Not inScript ("s").
    const READABLE = new Set(["d", "h", "p", "e", "c", "g"])
    const openbibleIsos = new Set(
      (JSON.parse(readFileSync("src/data/openbible-editions.json", "utf8")).enabled ?? []).map((x) => x.split("/")[0]),
    )
    const isos = [
      ...new Set(
        (index.entries ?? [])
          .filter(([iso, , src]) => READABLE.has(src) || (src === "o" && openbibleIsos.has(iso)))
          .map((row) => row[0]),
      ),
    ].sort()
    writeFileSync(TEXT_ISOS_PATH, JSON.stringify(isos))
    console.log(`  ✓ text-isos.json ready (${isos.length} languages)`)
  } catch (err) {
    console.warn(`  ⚠ Could not fetch the language text index: ${err.message}`)
    writeFileSync(TEXT_ISOS_PATH, "[]")
  }
}

function ensureSymlink(target, linkPath) {
  try {
    if (existsSync(linkPath)) {
      const stat = lstatSync(linkPath)
      if (stat.isSymbolicLink() || stat.isDirectory()) return
    }
    if (!existsSync(linkPath)) {
      symlinkSync(target, linkPath)
      console.log(`  ✓ Symlinked ${linkPath} → ${target}`)
    }
  } catch (err) {
    console.warn(`  ⚠ Could not create symlink ${linkPath}: ${err.message}`)
  }
}
