# 青空 Reader

A personal reader for [Aozora Bunko](https://www.aozora.gr.jp/) texts. You paste a link to a work, and the app saves it on your phone and shows it in a clean reading view. Every kanji word gets furigana, and tapping a word shows its English dictionary entry.

**App:** https://drewsz.github.io/aozora-reader/

On iPhone, open it in Safari, tap Share, then **Add to Home Screen**. The app is a PWA: there's no App Store, no account and no analytics.

## Using it

1. On first run, tap **Download reading and dictionary data**. This fetches the tokeniser dictionary (kuromoji / IPADIC) and JMdict, and is needed once.
2. Tap **+** and paste a work's XHTML link, for example
   `https://www.aozora.gr.jp/cards/000879/files/127_15260.html`. This is the 「いますぐXHTML版で読む」 link on a work's card page. Prefer 新字新仮名 editions: automatic readings are much more reliable on modern orthography.
3. In the reader, tap a word for its dictionary entry. Long-press still gives the iOS text selection, so Look Up and Translate keep working. The **Aa** button opens font size, spacing, theme, furigana mode and text direction.

Saved works, furigana and word lookup all work offline. Only importing a new work needs a connection.

## How texts are fetched

A web page can't read `www.aozora.gr.jp` directly because that site sends no CORS headers. The app tries these routes in order:

1. **GitHub mirror** (default): [`takahashim/aozorabunko_html`](https://github.com/takahashim/aozorabunko_html) has the same `cards/<author>/files/<work>.html` paths as Aozora Bunko and is served with `Access-Control-Allow-Origin: *` from `raw.githubusercontent.com`. It was last updated in 2023, so newer works aren't there. (The `aozorabunko/aozorabunko` mirror mentioned in older notes no longer exists.)
2. **Optional proxy**: [`worker/`](worker/) contains a small Cloudflare Worker that fetches only `www.aozora.gr.jp/cards/…` files and adds a CORS header for this app's origin. Deploy it and paste its URL in **Settings → Fetching**.

Files are Shift_JIS XHTML. They're decoded in the browser, parsed into blocks, tokenised once at import, and stored fully processed in IndexedDB.

## Development

```sh
npm install
npm run dev      # copies kuromoji dict + builds JMdict data into public/, then starts Vite
npm test         # vitest
npm run build    # production build into dist/
npm run deploy   # test, build, and publish dist/ to the gh-pages branch (live in ~1 min)
```

`npm run prepare-data` downloads the pinned [jmdict-simplified](https://github.com/scriptin/jmdict-simplified) release into `.dict-cache/` and writes compact, gzipped dictionary chunks to `public/dict/`. Both folders are gitignored.

Deploys are local: `npm run deploy` force-pushes the built site as a single commit to the `gh-pages` branch, which GitHub Pages serves directly. There's no CI workflow, and pushing to `main` doesn't deploy.

| Path | What |
| --- | --- |
| `src/lib/aozora/` | link validation, fetch (mirror → proxy), Shift_JIS decoding, XHTML parser |
| `src/lib/tokenize*.ts`, `src/lib/furigana.ts` | kuromoji in a Web Worker, furigana alignment, source-ruby merging |
| `src/lib/dict/` | JMdict / KANJIDIC import into IndexedDB (worker) and the lookup chain |
| `src/lib/storage.ts` | library database (works, blocks, positions, corrections) |
| `src/screens/`, `src/components/` | Library, Add work, Reader, Settings, About |
| `scripts/` | build-time data preparation |
| `worker/` | optional Cloudflare Worker fetch proxy |

## Credits and licences

- Texts: [Aozora Bunko](https://www.aozora.gr.jp/). Most works are in the public domain in Japan; some are published with permission. This app is for personal reading. Each saved work keeps its bibliographic notes, and the app doesn't republish texts.
- This application uses the [JMdict/EDICT](https://www.edrdg.org/wiki/index.php/JMdict-EDICT_Dictionary_Project) and [KANJIDIC](https://www.edrdg.org/wiki/index.php/KANJIDIC_Project) dictionary files. These files are the property of the [Electronic Dictionary Research and Development Group](https://www.edrdg.org/), and are used in conformance with the Group's [licence](https://www.edrdg.org/edrdg/licence.html). JSON conversion: [jmdict-simplified](https://github.com/scriptin/jmdict-simplified).
- Tokeniser: [kuromoji.js](https://github.com/takuyaa/kuromoji.js) (Apache-2.0) with the IPADIC dictionary.
