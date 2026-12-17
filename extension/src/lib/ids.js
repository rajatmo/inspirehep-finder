// Identifier helpers: turn messy strings (URLs, meta tag values, "doi:..." text)
// into clean DOIs and arXiv IDs. Loaded in the background, the popup and pages.
(function (root) {
  "use strict";

  // 10.<registrant>/<suffix>: the suffix may contain almost anything but spaces.
  const DOI_RE = /\b(10\.\d{4,9}\/[^\s"'<>]+)/;

  // Path segments publishers append after a DOI in their URLs.
  const DOI_URL_TAIL_RE =
    /\/(?:full|abstract|pdf|epdf|pdfdirect|html|fulltext|meta|references|figures|tables|supplemental|cited-by|citedby|metrics)(?:\/.*)?$/i;

  // arXiv-issued DOIs (10.48550/arXiv.2101.12345) are really arXiv IDs.
  const ARXIV_DOI_RE = /^10\.48550\/arxiv\.(.+)$/i;

  // New style 2101.12345 (4 or 5 digits) and old style hep-th/9711200 or math.AG/0601001.
  const ARXIV_NEW_RE = /\b(\d{4}\.\d{4,5})(?:v\d+)?\b/;
  const ARXIV_OLD_RE = /\b([a-z][a-z\-]*(?:\.[A-Z]{2})?\/\d{7})(?:v\d+)?\b/;

  function safeDecode(s) {
    try {
      return decodeURIComponent(s);
    } catch {
      return s;
    }
  }

  function count(s, ch) {
    return s.split(ch).length - 1;
  }

  /** Returns a bare DOI such as "10.1103/PhysRevLett.116.061102", or null. */
  function normalizeDoi(raw) {
    if (!raw) return null;
    let s = safeDecode(String(raw).trim())
      .replace(/^(?:https?:\/\/)?(?:dx\.)?doi\.org\//i, "")
      .replace(/^doi:\s*/i, "");
    const m = s.match(DOI_RE);
    if (!m) return null;
    let doi = m[1]
      .replace(/[?#].*$/, "")
      .replace(DOI_URL_TAIL_RE, "")
      .replace(/\.pdf$/i, "")
      .replace(/[.,;:\]]+$/, "");
    // Drop a trailing ")" only if it is unbalanced, e.g. "(see 10.1000/xyz)".
    while (doi.endsWith(")") && count(doi, ")") > count(doi, "(")) {
      doi = doi.slice(0, -1);
    }
    return doi || null;
  }

  /** Returns an arXiv ID without version ("1602.03837", "hep-th/9711200"), or null. */
  function normalizeArxiv(raw) {
    if (!raw) return null;
    let s = safeDecode(String(raw).trim()).replace(/^arxiv:\s*/i, "");
    const fromDoi = s.match(ARXIV_DOI_RE);
    if (fromDoi) s = fromDoi[1];
    const m = s.match(ARXIV_NEW_RE) || s.match(ARXIV_OLD_RE);
    return m ? m[1] : null;
  }

  /** True for arXiv's own DataCite DOIs, which INSPIRE does not index. */
  function isArxivDoi(doi) {
    return !!doi && ARXIV_DOI_RE.test(doi);
  }

  /**
   * Interprets free text typed by the user: a DOI, an arXiv ID, or else a title.
   * Returns { doi?, arxiv?, title? }.
   */
  function parseQuery(text) {
    const t = (text || "").trim();
    if (!t) return {};
    const doi = normalizeDoi(t);
    if (doi && !isArxivDoi(doi)) return { doi };
    const arxiv = normalizeArxiv(t);
    const looksLikeId = /^(arxiv:\s*)?[\w.\-\/]+(v\d+)?$/i.test(t) || /arxiv\.org\//i.test(t);
    if (arxiv && (doi || looksLikeId)) return { arxiv };
    return { title: t };
  }

  root.InspireIds = { normalizeDoi, normalizeArxiv, isArxivDoi, parseQuery };
})(globalThis);
