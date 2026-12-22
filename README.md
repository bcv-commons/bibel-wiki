# bibel-wiki

A Bible reading, listening and story PWA for thousands of languages, live at
[bibel.wiki](https://bibel.wiki/).

## Built on bcv-commons

This repo is a good example of what can be built on top of the various repos
under **[bcv-commons](https://github.com/bcv-commons)**, a data commons for
Bible tools keyed on Book, Chapter and Verse. It is early days, and it will show more of bcv-commons'
features as we continue.

What it uses from there:

| bcv-commons repo | What this app takes from it |
|---|---|
| **[bibles](https://github.com/bcv-commons/bibles)** | The discovery layer for all Bible content: which languages and editions exist across DBT, PKF, helloAO and openbible, how they overlap, where the text and audio are, verse timing, book names, language names, OBS media. Published at `cdn.bibel.wiki`; start at its [`doc/README.md`](https://github.com/bcv-commons/bibles/blob/main/doc/README.md). We also vendor its Sofria renderer and verse-text tools (see below). |
| **[anaf](https://github.com/bcv-commons/anaf)** (formerly lexeme-aligner) | Word alignments between translations and the Hebrew/Greek original (Hugging Face datasets `bcv-commons/part-alignments`, `full-alignments-*`; MACULA, Clear Bible), used to link words in the parallel view and to place Gilyon notes on their words. An edition is matched to the text on screen by its chapter fingerprint, never guessed. |
| **[geza](https://github.com/bcv-commons/geza)** | `bcv-commons/bsb-poetry-lines` (Hugging Face): the BSB's poetry lines as ranges of Hebrew/Greek words, used to lay out poetry in the draft texts through their word alignment. |
| **[Gilyon](https://gilyon.org)** | Annotation collections on the Hebrew/Greek text (study and translation notes, cross-references, people and places), shown inside the Bible text where a collection covers the chapter. |
| **[global-tanakh](https://github.com/global-tanakh)** | Draft translations of the Hebrew Bible, one repository per language (Bernese and Palatine German, Danish), with their own word alignments and notes. Shown as draft editions; reviewed at [review.bibel.wiki](https://review.bibel.wiki). |
| **[audio-sync](https://github.com/bcv-commons/audio-sync)** | Verse timing for Bible and OBS audio, published through bibles' CDN. |
| **[video-sync](https://github.com/bcv-commons/video-sync)** | Timing for OBS videos, worked out from the video frames: when each story picture is on screen. Published through bibles' CDN as `obs-video/<iso>/<story>_timing.json` and used to sync the YouTube videos in OBS stories. |
| **[bible-story-builder](https://github.com/bcv-commons/bible-story-builder)** | Where the story templates (OBS, John, TGS…) come from. They're now kept in this repo under `src/lib/templates/content/`. |

Other live apps built on the same commons: [demo.bibel.wiki](https://demo.bibel.wiki/)
(the app this one was rebuilt from) and [duo.bibel.wiki](https://duo.bibel.wiki/) (language
training). See the [bcv-commons overview](https://github.com/bcv-commons) for the full set.

## Features

- **Bible reader**: chapter by chapter, for every language with text from any
  source. Audio with verse-synced highlighting, footnotes, cross-references and
  glossary popovers, figures and placement videos.
- **Views**: each chapter can be shown as text only, with notes (the presets
  Reading, Study and Translator, or Custom on `/settings/notes`), or in the
  parallel view.
- **Parallel view**: the Hebrew/Greek original (or another language) beside
  the translation, with word alignment: hovering a word shows its
  counterpart, and the alignment's source is credited under the text.
- **Notes (Gilyon)**: study notes, cross-references, people, places and
  speakers in the text, placed on their words where an alignment allows.
  Collections that ask for it (e.g. Swedish, Danish and German svk) are
  written into the text itself, as on karnbibeln.se. A Bible with no notes
  in its own language can get them in a close one (`[near_languages]` in
  `config/gilyon.toml`: Danish for Norwegian, German for Bernese,
  Palatine and Viennese). The Aquifer Open Study Notes (in English, Arabic,
  French, Hindi, Indonesian, Portuguese, Russian, Spanish, Swahili and
  Chinese) are read from Bible Aquifer's own files and converted in the
  browser by Gilyon's adapter (`[adapted]` in `config/gilyon.toml`,
  `src/lib/gilyon/vendor/aquifer.mjs`). Cross-references for every book
  (OpenBible.info, the five best per verse) are read the same way from the
  Free Use Bible API, in every choice but Reading; the Tyndale Open Study Notes too, off unless chosen in
  Custom (they are the original of the Aquifer notes). unfoldingWord's
  Translation Notes (English, for Translator) come from its latest release.
- **Word meanings** (a button in the reader's top bar, off unless turned
  on): the words that have one are underlined; tap a word for the Hebrew or
  Greek word behind it, its meanings from STEPBible's lexicon (in English)
  and how Bibles in the same language usually translate it, and step to the
  word before or after it with the arrows of the card, which stays at the
  foot of the screen. Needs a word alignment of
  the text (`src/lib/gilyon/wordcard.ts`). The parallel view shows the same
  in its word popover, without a switch.
- **The chapter sung**: a player card below the text (`src/lib/bw/sung.ts`).
  Finnish John (1938 text, CC0, AI-made, from our CDN), with the verse being
  sung marked; and Bible Hub's Musical Bible (English; public domain), which
  is off until `MUSICAL_BIBLE_ENABLED` in `src/lib/bw/musical-bible.ts` is
  true: until then `?sung=1` on an address shows it for that visit. No song is
  fetched before play is pressed. `node scripts/check-musical-bible.mjs`
  compares our list with Bible Hub's.
- **Draft texts**: Tanakh drafts from global-tanakh, each its own entry in
  the language picker. They are shown on a grey background under a warning,
  with the chapter's status, a button to review it on review.bibel.wiki,
  the draft's own notes at the end of the chapter, poetry set as poetry, and
  their own word alignment in the parallel view and for notes.
  A draft can be joined with a published text of its language in one entry
  (`[draft.published]` in `config/drafts.toml`, USFM or USX files on GitHub,
  pinned): its books are shown as published, white and with their credit,
  the draft's on grey; where both have a chapter, the published one is
  shown. Palatine German joins the ELW (Hosea–Malachi and the New
  Testament) with the Tanakh draft.
- **Bible stories**: OBS, John, TGS and DBS templates with text, pictures and
  verse-synced audio in many languages. OBS and John stories also have a video
  toggle (YouTube, or the Jesus Film Project's Arclight streams for John). Audio
  is the default.
- **Language picker**: search across all known languages, with primary and
  secondary languages, and languages suggested from the visitor's browser and
  country (`config/country-languages.json`, from Unicode CLDR).
- **Regions**: landing pages and subdomains per region (`config/regions/*.toml`:
  Mexico, India and its states, Indonesia, Kenya, Tanzania, Zambia, South
  Africa, Mali and more).
- **Web addresses**: one deploy serves several addresses; `config/sites.toml`
  sets what each shows (a region, which story collections, stories only, a
  fixed interface level). Try one locally with `?site=<host>`.
- **UI levels**: Simple, Standard and Study. Study mode is limited to 10 languages.

## Where the data comes from

The app does not decide on its own which source a language uses. It reads
bibles' catalogs from `cdn.bibel.wiki` (see bibles'
[`doc/sources.md`](https://github.com/bcv-commons/bibles/blob/main/doc/sources.md)):

| Source | What | Key needed |
|---|---|---|
| **PKF** | Scripture Earth's packaged Bibles (text, audio, timing, styles, fonts) at `cdn.bibel.wiki/pkf/` | no |
| **helloAO** | [bible.helloao.org](https://bible.helloao.org/) free Bible API (text, and BSB audio) | no |
| **DBT** | Digital Bible Platform / Bible Brain (text and the widest audio coverage), via `netlify/functions/dbt-proxy.cjs` | `DBT_API_KEY`, server side |
| **openbible** | Biblica's Open Bible, as Sofria chapters on `cdn.bibel.wiki/openbible/` | no |
| **door43** | Open Bible Stories text, pictures and audio (`cdn.bibel.wiki/obs/<iso>/media.json`) | no |
| **Arclight** | Jesus Film Project film streams for John, via `netlify/functions/arclight-proxy.cjs` | optional `ARCLIGHT_API_KEY` |

The bibles files the app reads:

- `catalog/index.json`, `catalog/langs.json`, `catalog/langs-mini.json`, read at
  build time by `scripts/fetch-data.mjs`: which languages have text, and the
  language list.
- `catalog/<iso[0]>/<iso>/text-route.json` and `overlap.json`, read in the
  browser per language: which edition and source to read for each testament,
  and how (`src/lib/bw/text-route.ts`, `text-edition.ts`).
- `dbt/_app/language-names.json`, `dbt/_app/audio-only.json`, `catalog/langs.json`:
  language names and the language picker.
- `dbt/<iso>/availability.json`, `dbt/<iso>/media.json`, `dbt/_app/media-index.json`:
  per-language editions and audio filesets.
- `dbt/<iso>/timing/<BOOK>.json`: verse timing for DBT audio. Story audio needs it.
- `catalog/<iso[0]>/<iso>/books.json`: vernacular book names.
- `obs/<iso>/media.json`, `catalog/obs-index.json`, `obs-video/<iso>/<story>_timing.json`:
  OBS text, audio, YouTube videos and timing.

Every chapter, whatever its source, becomes one Sofria document and is rendered
by bibles' own renderer into SAB's DOM and stylesheets.

Other data the reader reads in the browser:

| Data | From | Used for |
|---|---|---|
| Word alignments | `huggingface.co/datasets/bcv-commons/part-alignments` (per language `_editions.json`, `_fingerprints.txt`; per book `_index/<BOOK>.json`) and `full-alignments-*` | parallel view, placing notes on words (`src/lib/reader/partAlignments.ts`, `wordAlignment.ts`) |
| Original text | `PUBLIC_SHORESH_API_URL` (interlinear) | the Hebrew/Greek panel of the parallel view |
| Notes | `gilyon.org/collections/index.json` and the collections it lists | notes in the text (`src/lib/gilyon/`) |
| Study notes | `raw.githubusercontent.com/BibleAquifer/AquiferOpenStudyNotes` (`<lang>/json/<NN>.content.json`, one file per book and language) | the Aquifer study notes, converted by Gilyon's adapter |
| Cross-references, Tyndale study notes | `bible.helloao.org/api/d/open-cross-ref/<BOOK>/<chapter>.json`, `/api/c/tyndale/<BOOK>/<chapter>.json` | converted by Gilyon's adapter (`vendor/helloao.mjs`) |
| Chapters sung | `openbible.com/audio/bsb_musical/BSB_<NN>_<Abc>_<CCC>_M.mp3` | played, never copied (`src/lib/reader/singing-audio.ts`) |
| Word meanings | `bible.helloao.org/api/d/stepbible-lexicon/lexicon/<number>.json`, `huggingface.co/datasets/bcv-commons/lexeme-alignments` (`iso=<iso>/top.json`) | the word card; the lexicon through Gilyon's adapter (`vendor/helloao.mjs`) |
| Translation notes | `git.door43.org/unfoldingWord/en_tn` (latest release), with the Hebrew words from `Clear-Bible/macula-hebrew` and the Greek from `bcv-commons/greek-nt-clauses` | converted by Gilyon's adapter (`vendor/unfoldingword.mjs`) |
| Speakers, hearers, people and places | `huggingface.co/datasets/bcv-commons/hebrew-speaker-layer` (`quotations.tsv`), `addressees` (`data/quotations/<BOOK>.jsonl`), `entity-mentions` (`data/mentions/<BOOK>.jsonl`, `data/entities.jsonl`) | who speaks which words, to whom, and who or what a word refers to, in all 39 Old Testament books (people and places also in the New Testament), converted by Gilyon's adapter (`src/lib/gilyon/vendor/bcv.mjs`) |
| Names in a language | `huggingface.co/datasets/bcv-commons/lexeme-alignments` (`iso=<iso>/top.json`) | the commonest rendering of a Hebrew or Greek word in a language's Bibles: a speaker's or place's name where the Bible on screen has no alignment for it (`src/lib/gilyon/anchor.ts`) |
| Draft texts | `raw.githubusercontent.com/global-tanakh/<repo>`: `<BOOK>/<BOOK>_<CCC>.md`, `.align`, `.notes` | draft editions (`src/lib/bw/drafts.ts`) |
| Draft alignment index | `bcv-commons/compact-alignments` `_index/<BOOK>_keys.json`, `_fn_keys.json` (pinned) | reading a draft's `.align` |
| Poetry lines | `bcv-commons/bsb-poetry-lines` (pinned) | poetry layout in drafts |

A draft's alignment is used only when its checksum matches the chapter's
text, and per verse only where the text on screen is the one aligned.

## Vendored code from bibles

`src/lib/sofria/vendor/` holds unmodified copies of bibles'
`tools/sofria-render`, `tools/verse-text` and its helloAO→USJ→Sofria
converter. The pinned commit and checksums are in `VENDOR.json`, and
`vendor-integrity.test.ts` fails if a file is edited. To update or check:

```bash
pnpm sync:sofria            # fetch the latest upstream files
pnpm sync:sofria --check    # verify the vendored copies
```

Our own code imports only `src/lib/sofria/index.ts`, which wraps them.

## Stack

- **Astro**: static site, islands architecture
- **Svelte**: the Bible reader (`src/lib/reader/Reader.svelte`)
- **React**: stories, language picker, audio UI
- **nanostores**: shared state (language, audio, video, UI level)
- **Tailwind CSS**: app chrome. Scripture uses SAB's stylesheets.
- **Netlify**: hosting and functions (`dbt-proxy`, `arclight-proxy`)
- **vitest**: tests

## Routing

- ISOs listed in `config/prerender-isos.json` get static pages under `src/pages/[iso]/`.
- Every other ISO is served by the `src/pages/l/` fallback pages through Netlify
  rewrites (and a matching Vite middleware in dev). This scales to thousands of
  languages without build cost.
- Regions are at `/r/<code>/` and on their own subdomains (`netlify.toml`).

## Configuration

Everything a maintainer is expected to change is in `config/`:

| File | What |
|---|---|
| `sites.toml` | what each web address shows |
| `site-themes/<name>.css` | the look of one address (`theme` in `sites.toml`), e.g. `laulettu.css` |
| `regions/*.toml` | regions: their languages, landing pages and subdomains |
| `gilyon.toml` | notes: the default preset, the presets, close languages, collections read by an adapter, collections to hide |
| `drafts.toml` | the draft repositories, and the review site's address |
| `prerender-isos.json` | languages with pre-rendered pages |
| `country-languages.json` | languages per country, for suggestions (`pnpm update-country-languages`) |
| `pkf-langs.json` | PKF languages (`pnpm update-pkf-langs`) |
| `licenses.json`, `figure_captions.json`, `icons/` | licence texts, figure captions, icons |

`scripts/update-drafts.mjs` (run before every build, or `pnpm update-drafts`)
reads each draft repository's books, chapters, language and names, and writes
`src/data/draft-editions.json`. To add a draft language, add its repository
to `config/drafts.toml`.

## Setup

```bash
pnpm install
cp .env.example .env   # API hosts; see the comments in it
pnpm fetch:data         # catalogs from cdn.bibel.wiki (also runs before every build)
pnpm update-drafts      # draft editions from global-tanakh (also runs before every build)
```

Set `PUBLIC_PKF_BASE_URL=https://cdn.bibel.wiki` to read PKF data from the CDN
instead of downloading it. `SKIP_DATA_FETCH=1` skips the fetch. `PUBLIC_SHORESH_API_URL` (in `.env.example`
and `netlify.toml`) gives the parallel view its Hebrew/Greek text.

## Development

```bash
netlify dev             # Astro + Netlify functions at localhost:8888
pnpm dev                # Astro only at localhost:4321 (no DBT or Arclight proxy)
pnpm test               # vitest
```

## Build

```bash
pnpm build              # runs fetch:data and update-drafts first; outputs to dist/
```

## Project structure

```
src/
  pages/             # Astro routes: [iso]/ (pre-rendered), l/ (fallback), r/ (regions),
                     # settings/notes, and generated JSON (suggested languages, chapter stories)
  components/        # React islands (stories, language picker)
  data/              # generated at build time (draft-editions.json)
  lib/
    sofria/          # one Sofria pipeline for all text; vendor/ = bibles' code
    reader/          # Svelte reader, parallel view, word alignment
    gilyon/          # notes: loading, placing on words, showing in the text
    bw/              # sources, text routes, drafts, audio, timing, OBS, story video, Arclight
    data/            # sites and regions
    templates/       # story templates (OBS, John, TGS, DBS, test)
  stores/            # nanostores (language, audio, video, UI level, …)
  layouts/           # BaseLayout with the audio/video UI (focus panel, mini player)
  styles/            # global and feature CSS
config/              # sites, regions, notes, drafts, prerender ISOs, licenses, PKF languages
scripts/             # data fetch, drafts, country languages, PKF language list, Sofria vendor sync
netlify/functions/   # dbt-proxy, arclight-proxy
public/              # static assets, manifest
```
