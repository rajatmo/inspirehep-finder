# INSPIRE-HEP Finder (Firefox)

Click the toolbar button on a paper's page to open its [INSPIRE-HEP](https://inspirehep.net) record.

The extension reads a **DOI** (and an arXiv ID and title as fallbacks) from the page and looks it up through INSPIRE's REST API:

```
page ──site extractors──▶ { doi, arxiv, title }
     ──INSPIRE──▶ DOI match → arXiv match → title candidates
```

The popup shows the record (title, authors, journal, citations) with **Open in INSPIRE**, **Copy BibTeX** and **Copy texkey** buttons. It also has a box where you can type or paste a DOI, arXiv ID or title.

## Try it

1. Open `about:debugging#/runtime/this-firefox` in Firefox.
2. Click **Load Temporary Add-on…** and pick `extension/manifest.json`.
3. Open e.g. <https://journals.aps.org/prl/abstract/10.1103/PhysRevLett.116.061102> or <https://arxiv.org/abs/1602.03837> and click the toolbar icon.

Temporary add-ons are removed when Firefox restarts.

## Build and install permanently

```powershell
python build.py
```

This writes `dist/inspirehep-finder-<version>.xpi` from the `extension/` folder. GitHub Actions also builds it on every push (see [Releases and CI](#releases-and-ci)). Release Firefox installs only extensions signed by Mozilla, so sign the file once per version:

1. Sign in at <https://addons.mozilla.org/developers/> (any Firefox account).
2. Choose **Submit a New Add-on**, then **On your own**. This makes it an unlisted, private add-on, signed automatically within minutes and not shown on the store.
3. Upload the `.xpi`. When it is approved, download the signed `.xpi` from the version's page.
4. Drag the signed file onto a Firefox window (or use `about:addons` → gear → **Install Add-on From File…**) and confirm.

Firefox checks for updates only for listed add-ons. For a new version, bump `version` in `extension/manifest.json`, rebuild, and upload it as a new version of the same add-on.

Without signing, the unsigned `.xpi` installs only in Firefox Developer Edition, Nightly or ESR, after setting `xpinstall.signatures.required` to `false` in `about:config`.

Manifest details that matter for signing:

- `gecko.id` (`{1e352eda-…}`) identifies the add-on on AMO. Keep it, or updates become a different add-on.
- `data_collection_permissions` declares `websiteContent`: the extension sends the DOI, arXiv ID or title of the page you click on to inspirehep.net and, on ScienceDirect, the article's PII to api.crossref.org.
- `strict_min_version` is 140, the first Firefox that understands `data_collection_permissions`.

## Layout

```
extension/                         the extension itself; exactly what goes into the .xpi
  manifest.json                    permissions, and the list of scripts (incl. every site file)
  icons/icon.svg
  src/lib/ids.js                   DOI / arXiv ID clean-up (normalizeDoi, normalizeArxiv, parseQuery)
  src/sites/registry.js            site registry + extract(url, document)
  src/sites/*.js                   one file per site: arxiv.js, aps.js, sciencedirect.js,
                                   generic.js (fallback), and publishers.js (a table of
                                   publishers that need only URL rules)
  src/inspire.js                   INSPIRE API client: resolve(ids), bibtex(id)
  src/background.js                runs extractors in the tab, calls INSPIRE, caches, sets the badge
  src/popup/                       the toolbar popup
  src/log/                         the "Details" lookup log page
test/test.html, test/tests.js      browser test page
test/run_headless.py               runs the test page in headless Chrome/Edge (used by CI)
build.py                           packages dist/inspirehep-finder-<version>.xpi
.github/workflows/build.yml        CI: lint, test, build, release
```

Paths inside the extension (in the manifest and below) are relative to `extension/`.

How a click works:

1. The popup asks the background script to look up the active tab.
2. The background injects `src/lib/` and `src/sites/` into the page (allowed by `activeTab`, so the extension needs no access to all sites) and runs every site's `fromPage` there.
3. The background then runs every site's `fromUrl` itself, starting from what the page gave. Web-service lookups (Crossref) therefore never run inside the page, where its security policy could block them. If the page can't be scripted (Firefox's PDF viewer, `about:` pages, AMO), this URL pass is all there is. It still works for arXiv, APS and ScienceDirect PDFs, since the ID is in the URL.
4. `Inspire.resolve()` tries `doi:"…"`, then `arxiv:…`, then a title search. Title matches are shown as possible matches and never auto-picked.
5. Results are cached in `storage.session`: hits for 6 h, misses for 10 min.

**Debugging a site:** the popup's **Details (lookup log)** link opens a page listing the last 25 lookups. For each one it shows the URL, the identifiers found and which site found them, and a row per site step with its time, what it found, notes (failed requests, timeouts) and errors. A site adds its own notes with `ctx.note("…")`.

## Supported sites

| Site | Article page | PDF / URL only |
|---|---|---|
| arXiv | ✓ arXiv ID, journal DOI if published | ✓ |
| APS (PRL, PRD, …) | ✓ | ✓ |
| ScienceDirect (PLB, NPB, …) | ✓ DOI tag/link or citation export | ✓ via Crossref |
| Springer (JHEP, EPJ C, …) | ✓ | ✓ |
| Nature Portfolio | ✓ | ✓ `10.1038/<article id>` |
| IOP (JCAP, CQG, J. Phys. A, …) | ✓ | ✓ |
| SciPost | ✓ | ✓ `10.21468/<paper id>` |
| Proceedings of Science | ✓ | ✓ `10.22323/1.<vol>.<nnnn>` |
| AIP, Wiley, World Scientific | ✓ if the page has DOI tags | ✓ DOI cut out of the URL |
| Any other page | ✓ if it has standard DOI/arXiv tags | ✓ if the DOI is in the URL |

Springer, Nature, IOP, SciPost and PoS were checked against their live article pages, and the URL-to-DOI rules against Crossref. OUP, AIP, Wiley and World Scientific block automated checks, so their article pages rely on the standard tags; OUP PDFs have no DOI in the URL and are not recognised, so use the article page.

## Adding a site

The generic extractor already handles any page with standard scholarly meta tags (`citation_doi`, `dc.identifier`, `prism.doi`, `citation_arxiv_id`, `citation_title`) or a DOI in the URL. Most publishers work without a site file. Add one only when a site hides its DOI somewhere else.

**If only the URL needs a rule** (for PDF links), add a row to `src/sites/publishers.js`: its hosts and DOI prefixes, `oneSegment: true` when the publisher's DOI suffixes never contain `/`, or a `fromPath` function when the URL holds the DOI in another form. Add a URL test in `test/tests.js`. No manifest change is needed.

**Otherwise**, add a file:

1. Create `src/sites/<name>.js`:

   ```js
   InspireSites.register({
     id: "example",                 // shown in the popup as the source of an identifier
     name: "Example Publisher",
     matches: (url) => InspireSites.helpers.hostIs(url, "example.org"),

     // Optional. Runs on the URL alone, so it also works in the PDF viewer.
     fromUrl(url) {
       const m = url.pathname.match(/\/article\/(10\.\d+\/[^/]+)/);
       return { doi: m && m[1] };
     },

     // Optional. Runs in the page with its DOM.
     fromPage(doc, url) {
       const { meta, text } = InspireSites.helpers;
       return {
         doi: text(doc, "a.article-doi", "href"),   // any DOI form is fine: cleaned for you
         title: meta(doc, "og:title"),
       };
     },
   });
   ```

   Return any of `doi`, `arxiv` or `title`. Values are normalised: `https://doi.org/…`, `doi:…`, URL-encoded DOIs, `arXiv:…v2` and arXiv's own `10.48550/arXiv.…` DOIs are all accepted.

   Both functions may be `async`, for example to ask a web service. They are called as `fromPage(doc, url, found, ctx)` and `fromUrl(url, found, ctx)`, where `found` holds what earlier steps already found, so an expensive step can return `{}` when `found.doi` is set, and `ctx.note("…")` adds a line to the lookup log. `InspireSites.helpers.fetchOk(url, { ctx })` gives you a fetch with a timeout that returns `null` on failure. `fromPage` runs in the page and `fromUrl` in the extension's background, so put web-service lookups that need only the URL in `fromUrl`. `src/sites/sciencedirect.js` is the example to copy for this.

2. Add the file to `background.scripts` in `extension/manifest.json`, before `src/sites/generic.js`. The same list is used for page injection and by the test page.
3. Write a test case in `test/tests.js`.

Precedence: for each field, the first site that provides it wins. Specific sites run before `fallback: true` sites, and within a site `fromPage` runs before `fromUrl`. A site that throws is skipped.

Helpers on `InspireSites.helpers`: `meta(doc, ...names)`, `metaAll(doc, name)`, `text(doc, selector, attr?)`, `hostIs(url, ...domains)` and `fetchOk(url, opts?)`.

### ScienceDirect

ScienceDirect URLs carry Elsevier's PII (`/pii/S0370269312008581`), not the DOI. `sciencedirect.js` tries, in order:

1. a DOI meta tag on the page, or the DOI link shown under the article title;
2. in the page, the site's own citation export (`/sdfe/arp/cite?pii=…`, RIS), sent as the page with your ScienceDirect session. This is the method Zotero's ScienceDirect translator uses;
3. from the URL alone, a Crossref lookup by PII (`api.crossref.org/works?filter=alternative-id:<PII>`). This covers the PDF viewer (`pdf.sciencedirectassets.com/…/1-s2.0-<PII>/main.pdf`) and bot-check pages.

Steps 1 and 3 are tested against real data. Step 2 is tested only with a stubbed response, because ScienceDirect shows automated browsers a CAPTCHA. If it ever stops working, step 3 still finds the DOI. Crossref allows about 1 unauthenticated request per second, plenty for one click.

## Tests

In a browser: start a server in the repository folder,

```powershell
python -m http.server 8765 --bind 127.0.0.1
```

then open <http://127.0.0.1:8765/test/test.html>. Add `?offline` to skip the live INSPIRE and Crossref lookups. The page loads the scripts listed in `extension/manifest.json`, so new site files are picked up automatically.

Headless, as CI runs them (needs Chrome, Chromium or Edge; set `BROWSER` to choose one):

```powershell
python test/run_headless.py
```

Add `--live` to include the live lookups. The tests cover ID clean-up, URL- and meta-tag extraction (with tags copied from real publisher pages), the page/background passes, registry behaviour, and real lookups (DOI, arXiv fallback, title candidates, BibTeX, Crossref).

## Releases and CI

`.github/workflows/build.yml` runs on every push to `main` and every pull request:

1. **Lint** with `web-ext lint`, Mozilla's add-on linter: the same checks addons.mozilla.org runs on upload.
2. **Test**: `python test/run_headless.py` in the runner's Chrome (offline tests only, so external services can't make it flaky).
3. **Build**: `python build.py`. The `.xpi` is attached to the workflow run as the `xpi` artifact.

To release a version:

1. Set `version` in `extension/manifest.json`, for example `0.1.4`, and commit.
2. Tag and push:

   ```powershell
   git tag v0.1.4
   ```

   ```powershell
   git push origin main v0.1.4
   ```

3. The workflow checks that the tag matches the manifest version, builds, and publishes a GitHub release with the `.xpi` attached.
4. Upload that `.xpi` to addons.mozilla.org to have it signed (and listed, if the add-on is public). Signing needs your AMO account, so it is not automated.

## Notes

- INSPIRE allows roughly 15 requests per 5 s per IP. A lookup makes 1–3 requests, and a rate-limit response is shown as a message.
- Minimum Firefox version is 140 (see above).
- INSPIRE Finder is not affiliated with INSPIRE-HEP.

## License

[MIT](LICENSE)
