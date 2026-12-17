// INSPIRE-HEP REST API client. Docs: https://github.com/inspirehep/rest-api-doc
(function (root) {
  "use strict";

  const API = "https://inspirehep.net/api/literature";
  const RECORD_PAGE = "https://inspirehep.net/literature/";

  const FIELDS = [
    "control_number",
    "titles.title",
    "first_author.full_name",
    "author_count",
    "citation_count",
    "arxiv_eprints.value",
    "dois.value",
    "publication_info",
    "texkeys",
  ].join(",");

  class InspireError extends Error {
    constructor(code, message) {
      super(message);
      this.code = code; // "rate-limited" | "http" | "network"
    }
  }

  function formatPublication(pubs) {
    const p = (pubs || []).find((x) => x.journal_title);
    if (!p) return null;
    const page = p.artid || p.page_start;
    return [p.journal_title, p.journal_volume, page && `${page}`, p.year && `(${p.year})`]
      .filter(Boolean)
      .join(" ");
  }

  function toRecord(hit) {
    const m = hit.metadata || {};
    const id = m.control_number;
    return {
      id,
      url: RECORD_PAGE + id,
      title: m.titles?.[0]?.title || "(untitled)",
      firstAuthor: m.first_author?.full_name || null,
      authorCount: m.author_count || 0,
      citations: m.citation_count ?? null,
      arxiv: m.arxiv_eprints?.[0]?.value || null,
      doi: m.dois?.[0]?.value || null,
      publication: formatPublication(m.publication_info),
      texkey: m.texkeys?.[0] || null,
    };
  }

  async function get(url) {
    let res;
    try {
      res = await fetch(url, { headers: { Accept: "application/json" } });
    } catch (e) {
      throw new InspireError("network", "Could not reach inspirehep.net.");
    }
    if (res.status === 429) {
      throw new InspireError("rate-limited", "INSPIRE is rate-limiting requests; try again in a few seconds.");
    }
    if (!res.ok) throw new InspireError("http", `INSPIRE returned HTTP ${res.status}.`);
    return res;
  }

  async function search(q, { size = 1, sort } = {}) {
    const params = new URLSearchParams({ q, size: String(size), fields: FIELDS });
    if (sort) params.set("sort", sort);
    const data = await (await get(`${API}?${params}`)).json();
    return { total: data.hits?.total ?? 0, records: (data.hits?.hits || []).map(toRecord) };
  }

  const quote = (s) => `"${String(s).replace(/["\\]/g, " ")}"`;

  const byDoi = (doi) => search(`doi:${quote(doi)}`);
  const byArxiv = (id) => search(`arxiv:${id}`);
  const byTitle = (title) =>
    search(`t ${quote(title.replace(/[$\\{}]/g, " ").replace(/\s+/g, " ").trim())}`, {
      size: 5,
      sort: "bestmatch",
    });

  /**
   * Finds the INSPIRE record for a set of identifiers, trying DOI, then arXiv ID,
   * then title. Returns one of:
   *   { status: "found", via: "doi" | "arxiv", record }
   *   { status: "candidates", via: "title", records, total }   // title matches, unconfirmed
   *   { status: "not-found", tried: ["doi", ...] }
   *   { status: "no-ids" }
   */
  async function resolve(ids) {
    const tried = [];
    if (ids.doi) {
      tried.push("doi");
      const r = await byDoi(ids.doi);
      if (r.records.length) return { status: "found", via: "doi", record: r.records[0] };
    }
    if (ids.arxiv) {
      tried.push("arxiv");
      const r = await byArxiv(ids.arxiv);
      if (r.records.length) return { status: "found", via: "arxiv", record: r.records[0] };
    }
    if (ids.title) {
      tried.push("title");
      const r = await byTitle(ids.title);
      if (r.records.length) {
        // Conference and erratum versions often share the title; the most cited is
        // usually the paper itself.
        const records = [...r.records].sort((a, b) => (b.citations ?? 0) - (a.citations ?? 0));
        return { status: "candidates", via: "title", records, total: r.total };
      }
    }
    return tried.length ? { status: "not-found", tried } : { status: "no-ids" };
  }

  async function bibtex(recordId) {
    const res = await get(`${API}/${encodeURIComponent(recordId)}?format=bibtex`);
    return (await res.text()).trim();
  }

  root.Inspire = { resolve, byDoi, byArxiv, byTitle, bibtex, InspireError, RECORD_PAGE };
})(globalThis);
