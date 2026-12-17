// Site registry. Each file in src/sites/ calls InspireSites.register({...}).
//
// A site definition:
//   {
//     id:       "aps",                      // unique, shown as the source of an identifier
//     name:     "APS journals",             // human-readable
//     matches:  (url) => boolean,           // url is a URL object
//     fromUrl:  (url, found, ctx) => ({ doi, arxiv, title }),        // optional; also runs on PDFs
//     fromPage: (doc, url, found, ctx) => ({ doi, arxiv, title }),   // optional; needs page access
//     fallback: true,                       // optional; run after all specific sites
//   }
//
// Every returned field is optional and gets cleaned by InspireIds. fromUrl and fromPage
// may be async (return a Promise), e.g. to ask a web service. `found` holds what earlier
// steps already found, so an expensive step can return {} early when found.doi is set.
// ctx.note("...") adds a line to the lookup log (the popup's "Details" page).
// In the extension, fromPage runs in the page and fromUrl in the background script, so
// put web-service lookups that need only the URL in fromUrl.
// For each field the first site that provides it wins: specific sites before fallbacks,
// and within a site fromPage before fromUrl.
(function (root) {
  "use strict";
  if (root.InspireSites) return; // already loaded in this page; site files re-register by id

  const sites = new Map();
  const FIELDS = ["doi", "arxiv", "title"];

  function register(site) {
    if (!site || !site.id || typeof site.matches !== "function") {
      throw new Error("InspireSites.register: a site needs an id and a matches(url) function");
    }
    sites.set(site.id, site);
  }

  function matching(url) {
    const all = [...sites.values()].filter((s) => {
      try {
        return s.matches(url);
      } catch {
        return false;
      }
    });
    return [...all.filter((s) => !s.fallback), ...all.filter((s) => s.fallback)];
  }

  function clean(raw) {
    const { normalizeDoi, normalizeArxiv, isArxivDoi } = root.InspireIds;
    const out = {};
    let doi = normalizeDoi(raw.doi);
    if (isArxivDoi(doi)) {
      out.arxiv = normalizeArxiv(doi);
      doi = null;
    }
    if (doi) out.doi = doi;
    const arxiv = normalizeArxiv(raw.arxiv);
    if (arxiv) out.arxiv = arxiv;
    const title = typeof raw.title === "string" ? raw.title.replace(/\s+/g, " ").trim() : "";
    if (title) out.title = title;
    return out;
  }

  /**
   * Runs every matching site against the URL (and the document, when given).
   * Options:
   *   urlSteps: false  skip fromUrl steps (the extension runs those in the background)
   *   seed:            identifiers found earlier; they take precedence and are passed on
   * Resolves to { doi?, arxiv?, title?, sources: { doi: "aps", ... }, trace: [...] },
   * where trace has one entry per step that ran: { site, step, ms, got, notes, error }.
   */
  async function extract(href, doc, { urlSteps = true, seed = null } = {}) {
    const found = { sources: { ...((seed && seed.sources) || {}) }, trace: [] };
    for (const field of FIELDS) if (seed && seed[field]) found[field] = seed[field];
    let url;
    try {
      url = new URL(href);
    } catch {
      return found;
    }
    const soFar = () => {
      const ids = {};
      for (const field of FIELDS) if (found[field]) ids[field] = found[field];
      return ids;
    };
    for (const site of matching(url)) {
      const steps = [];
      if (doc && site.fromPage) steps.push(["page", (ctx) => site.fromPage(doc, url, soFar(), ctx)]);
      if (urlSteps && site.fromUrl) steps.push(["url", (ctx) => site.fromUrl(url, soFar(), ctx)]);
      for (const [step, run] of steps) {
        const entry = { site: site.id, step, got: [], notes: [] };
        const ctx = { note: (msg) => entry.notes.push(String(msg)) };
        const t0 = Date.now();
        let result = {};
        try {
          result = clean((await run(ctx)) || {});
        } catch (e) {
          entry.error = (e && e.message) || String(e);
          console.warn(`[inspire-finder] site "${site.id}" (${step}) failed:`, e);
        }
        entry.ms = Date.now() - t0;
        for (const field of FIELDS) {
          if (!result[field]) continue;
          entry.got.push(field);
          if (!found[field]) {
            found[field] = result[field];
            found.sources[field] = site.id;
          }
        }
        found.trace.push(entry);
      }
    }
    return found;
  }

  /** Fills fields missing from `primary` with those of `secondary`, keeping sources.
   *  (The trace of `primary` is kept; the extension merges traces itself.) */
  function merge(primary, secondary) {
    const out = { ...primary, sources: { ...(primary.sources || {}) } };
    for (const field of FIELDS) {
      if (!out[field] && secondary[field]) {
        out[field] = secondary[field];
        if (secondary.sources && secondary.sources[field]) out.sources[field] = secondary.sources[field];
      }
    }
    return out;
  }

  // Helpers for site definitions.
  const helpers = {
    /** Content of the first matching <meta name|property="..."> (case-insensitive). */
    meta(doc, ...names) {
      for (const n of names) {
        const el = doc.querySelector(`meta[name="${n}" i], meta[property="${n}" i]`);
        const v = el && el.getAttribute("content");
        if (v && v.trim()) return v.trim();
      }
      return null;
    },
    /** All values of <meta name="..."> (case-insensitive), in document order. */
    metaAll(doc, name) {
      return [...doc.querySelectorAll(`meta[name="${name}" i]`)]
        .map((el) => (el.getAttribute("content") || "").trim())
        .filter(Boolean);
    },
    /** Trimmed text or attribute of the first element matching a selector. */
    text(doc, selector, attr) {
      const el = doc.querySelector(selector);
      if (!el) return null;
      const v = attr ? el.getAttribute(attr) : el.textContent;
      return v && v.trim() ? v.trim() : null;
    },
    hostIs(url, ...domains) {
      return domains.some((d) => url.hostname === d || url.hostname.endsWith("." + d));
    },
    /**
     * fetch() with a timeout; resolves to null on network errors, timeouts and non-2xx
     * responses. Pass the step's ctx as `ctx` to have failures shown in the lookup log.
     * The timeout is a race rather than an AbortSignal, because a signal from the
     * extension cannot be handed to the page's own fetch (Firefox's content.fetch).
     */
    async fetchOk(resource, { timeoutMs = 8000, fetchImpl, ctx, ...init } = {}) {
      const where = String(resource).replace(/\?.*$/, "");
      let timer;
      const timeout = new Promise((resolve) => {
        timer = setTimeout(() => resolve("timeout"), timeoutMs);
      });
      try {
        const res = await Promise.race([(fetchImpl || fetch)(resource, init), timeout]);
        if (res === "timeout") {
          if (ctx) ctx.note(`${where}: no answer after ${timeoutMs / 1000}s`);
          return null;
        }
        if (!res.ok && ctx) ctx.note(`${where}: HTTP ${res.status}`);
        return res.ok ? res : null;
      } catch (e) {
        if (ctx) ctx.note(`${where}: ${(e && e.message) || e}`);
        return null;
      } finally {
        clearTimeout(timer);
      }
    },
  };

  root.InspireSites = { register, extract, merge, matching, list: () => [...sites.values()], helpers };
})(globalThis);
