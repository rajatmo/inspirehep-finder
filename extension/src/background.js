// Background script: extracts identifiers from a tab, asks INSPIRE, caches the answer.
"use strict";

const CACHE_TTL_MS = 6 * 60 * 60 * 1000; // hits
const MISS_TTL_MS = 10 * 60 * 1000; // misses: new papers reach INSPIRE within hours

// Scripts injected into pages to run the site extractors. Taken from the manifest's
// background list so that adding a site means touching only the manifest.
const PAGE_SCRIPTS = browser.runtime
  .getManifest()
  .background.scripts.filter((f) => f.startsWith("src/lib/") || f.startsWith("src/sites/"));

/** Identifiers for a tab, in two passes:
 *   1. in the page: each site's fromPage (needs the DOM);
 *   2. here in the background: each site's fromUrl. Web-service lookups (Crossref) live
 *      there, because requests made from a page can be blocked by its security policy,
 *      and because the page may not be scriptable at all (Firefox PDF viewer, about:
 *      pages, addons.mozilla.org).
 *  Returns the identifiers plus pageRead and a trace of every step, for the log. */
async function extractFromTab(tab) {
  let fromPage = null;
  let pageError = null;
  try {
    await browser.scripting.executeScript({ target: { tabId: tab.id }, files: PAGE_SCRIPTS });
    // extract() is async; executeScript waits for the returned promise.
    const [res] = await browser.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => InspireSites.extract(location.href, document, { urlSteps: false }),
    });
    if (res && res.error) pageError = String(res.error.message || res.error);
    if (res && res.result) fromPage = res.result;
    else if (!pageError) pageError = "the page script returned nothing";
  } catch (e) {
    pageError = `page not readable: ${e.message || e}`;
  }

  const ids = await InspireSites.extract(tab.url || "", null, { seed: fromPage });
  const trace = [...((fromPage && fromPage.trace) || []), ...ids.trace];
  return { ...ids, trace, pageRead: !!fromPage, pageError };
}

// ---------------------------------------------------------------------------
// Lookup log, shown by src/log/log.html (the popup's "Details" link).
const LOG_KEY = "log";
const LOG_SIZE = 25;

async function addLog(entry) {
  const { [LOG_KEY]: log = [] } = await browser.storage.session.get(LOG_KEY);
  log.unshift(entry);
  await browser.storage.session.set({ [LOG_KEY]: log.slice(0, LOG_SIZE) });
  console.info("[inspire-finder]", entry);
}

function cacheKey(ids) {
  return "lookup:" + JSON.stringify([ids.doi || "", ids.arxiv || "", ids.title || ""]);
}

async function lookupIds(ids) {
  const key = cacheKey(ids);
  const cached = (await browser.storage.session.get(key))[key];
  if (cached) {
    const ttl = cached.result.status === "found" ? CACHE_TTL_MS : MISS_TTL_MS;
    if (Date.now() - cached.at < ttl) return cached.result;
  }

  const result = await Inspire.resolve(ids);
  await browser.storage.session.set({ [key]: { at: Date.now(), result } });
  return result;
}

async function setBadge(tabId, result) {
  const found = result.status === "found";
  const maybe = result.status === "candidates";
  await browser.action.setBadgeText({ tabId, text: found ? "✓" : maybe ? "?" : "" });
  await browser.action.setBadgeBackgroundColor({ tabId, color: found ? "#2e7d32" : "#9e6a00" });
}

async function lookupTab(tabId) {
  const t0 = Date.now();
  const tab = await browser.tabs.get(tabId);
  const entry = { at: new Date().toISOString(), url: tab.url, version: browser.runtime.getManifest().version };
  try {
    const ids = await extractFromTab(tab);
    entry.ids = { doi: ids.doi, arxiv: ids.arxiv, title: ids.title, sources: ids.sources };
    entry.pageRead = ids.pageRead;
    entry.pageError = ids.pageError;
    entry.trace = ids.trace;
    const result = await lookupIds(ids);
    entry.status = result.status;
    entry.via = result.via;
    entry.recordId = result.record && result.record.id;
    setBadge(tabId, result).catch(() => {});
    return { ids, result };
  } catch (e) {
    entry.status = "error";
    entry.error = e.message || String(e);
    throw e;
  } finally {
    entry.ms = Date.now() - t0;
    addLog(entry).catch((e) => console.error("[inspire-finder] could not write log", e));
  }
}

// Errors are returned as values: a rejected promise loses its fields on the way to the popup.
async function handle(fn) {
  try {
    return { ok: true, value: await fn() };
  } catch (e) {
    return { ok: false, error: e.message || String(e), code: e.code || "error" };
  }
}

browser.runtime.onMessage.addListener((msg) => {
  switch (msg && msg.type) {
    case "lookup-tab":
      return handle(() => lookupTab(msg.tabId));
    case "lookup-ids":
      return handle(async () => ({ ids: msg.ids, result: await lookupIds(msg.ids) }));
    case "bibtex":
      return handle(() => Inspire.bibtex(msg.recordId));
    case "clear-log":
      return handle(() => browser.storage.session.remove(LOG_KEY));
  }
  return undefined;
});
