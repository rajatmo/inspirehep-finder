// ScienceDirect (Elsevier: Phys. Lett. B, Nucl. Phys. B, Phys. Rept., ...).
// Article URLs carry Elsevier's own ID, the PII, not the DOI:
//   https://www.sciencedirect.com/science/article/pii/S0370269312008581
//   https://www.sciencedirect.com/science/article/abs/pii/S0370269312008581
//   https://pdf.sciencedirectassets.com/.../1-s2.0-S0370269312008581/main.pdf?...
//   https://linkinghub.elsevier.com/retrieve/pii/S0370269312008581
// Getting the DOI, cheapest first:
//   1. a DOI meta tag, if the page has one;
//   2. the article's DOI link under the title ("10.1016/... ↗", a doi.org link whose
//      text is the DOI itself), outside the reference list;
//   3. in the page: the site's own citation export (RIS), fetched with the PII. This is
//      what Zotero's ScienceDirect translator does;
//   4. from the URL alone (runs in the background; also for the PDF viewer and bot-check
//      pages): Crossref, which stores Elsevier PIIs as "alternative-id".
(function () {
  "use strict";

  const PII_RE = /\/pii\/([0-9A-Z()\-]{15,25})(?:[/?#]|$)/i;
  // .../1-s2.0-<issue PII>/1-s2.0-<article PII>/main.pdf, or .../1-s2.0-<article PII>-main.pdf
  const PDF_ASSET_RE = /\/1-s2\.0-([0-9A-Z]{15,25})(?:\/main|-main)\.pdf$/i;

  /** The PII in a ScienceDirect / Elsevier URL, with punctuation removed, or null. */
  function piiFromUrl(url) {
    const m = url.pathname.match(PII_RE) || url.pathname.match(PDF_ASSET_RE);
    return m ? m[1].replace(/[()\-]/g, "").toUpperCase() : null;
  }

  /** DOI and title from a RIS export ("DO  - 10.1016/..." / "TI  - ..."). */
  function parseRis(text) {
    const field = (tag) => {
      const m = (text || "").match(new RegExp(`^${tag}  - (.+)$`, "m"));
      return m ? m[1].trim() : null;
    };
    return { doi: field("DO"), title: field("TI") || field("T1") };
  }

  const REFERENCE_LIST = ".References, #references, .bibliography, .Bibliography, [id^='bib'], [id^='bbib']";

  /** The DOI shown as a link on the article page, or null. */
  function doiFromLink(doc) {
    const { normalizeDoi } = InspireIds;
    const explicit = doc.querySelector("#article-identifier-links a[href*='doi.org/'], a.doi[href*='doi.org/']");
    if (explicit) return normalizeDoi(explicit.getAttribute("href"));
    for (const a of doc.querySelectorAll("a[href*='doi.org/10.']")) {
      if (a.closest(REFERENCE_LIST)) continue;
      const fromHref = normalizeDoi(a.getAttribute("href"));
      const fromText = normalizeDoi(a.textContent);
      if (fromHref && fromText && fromHref.toLowerCase() === fromText.toLowerCase()) return fromHref;
    }
    return null;
  }

  async function doiFromRis(pii, pageUrl, ctx) {
    const params = new URLSearchParams({
      pii,
      format: "application/x-research-info-systems",
      withabstract: "false",
    });
    // A same-site request made as the page (Firefox's content.fetch), so it carries the
    // reader's own ScienceDirect session, like the site's "Export citation" button.
    const pageFetch =
      typeof content !== "undefined" && content && content.fetch ? content.fetch.bind(content) : undefined;
    const res = await InspireSites.helpers.fetchOk(new URL(`/sdfe/arp/cite?${params}`, pageUrl).href, {
      fetchImpl: pageFetch,
      timeoutMs: 4000,
      ctx,
    });
    if (!res) return {};
    const ris = parseRis(await res.text());
    if (!ris.doi) ctx.note("citation export had no DO line");
    return ris;
  }

  async function doiFromCrossref(pii, ctx) {
    const params = new URLSearchParams({ filter: `alternative-id:${pii}`, select: "DOI,title", rows: "1" });
    const res = await InspireSites.helpers.fetchOk(`https://api.crossref.org/works?${params}`, { ctx });
    if (!res) return {};
    const item = (await res.json()).message?.items?.[0];
    if (!item) ctx.note(`Crossref has no record with PII ${pii}`);
    return item ? { doi: item.DOI, title: item.title?.[0] } : {};
  }

  InspireSites.register({
    id: "sciencedirect",
    name: "ScienceDirect (Elsevier)",
    matches: (url) =>
      InspireSites.helpers.hostIs(url, "sciencedirect.com", "sciencedirectassets.com", "linkinghub.elsevier.com"),

    async fromPage(doc, url, found, ctx) {
      const { meta } = InspireSites.helpers;
      const title = meta(doc, "citation_title", "dc.title");
      const doi = meta(doc, "citation_doi", "prism.doi", "dc.identifier");
      if (InspireIds.normalizeDoi(doi)) return { doi, title };

      const linked = doiFromLink(doc);
      if (linked) return { doi: linked, title };
      ctx.note("no DOI meta tag or DOI link on the page");

      const pii = meta(doc, "citation_pii") || piiFromUrl(url);
      if (!pii || !url.hostname.endsWith("sciencedirect.com")) return { title };
      const ris = await doiFromRis(pii, url, ctx);
      return { doi: ris.doi, title: title || ris.title };
    },

    async fromUrl(url, found, ctx) {
      if (found.doi) return {};
      const pii = piiFromUrl(url);
      if (!pii) ctx.note("no PII in the URL");
      return pii ? doiFromCrossref(pii, ctx) : {};
    },

    // Exposed for tests.
    piiFromUrl,
    parseRis,
    doiFromLink,
  });
})();
