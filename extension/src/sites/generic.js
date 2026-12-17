// Fallback for any page: standard scholarly meta tags, then a DOI in the URL.
// Most publishers (Springer/JHEP, IOP, APS, Wiley, OUP, PoS, ...) expose citation_doi,
// so this alone covers a lot of sites.
InspireSites.register({
  id: "generic",
  name: "Any page (meta tags / URL)",
  fallback: true,
  matches: () => true,

  fromPage(doc) {
    const { meta, metaAll } = InspireSites.helpers;
    const { normalizeDoi } = InspireIds;

    let doi = meta(doc, "citation_doi", "prism.doi", "bepress_citation_doi", "eprints.id_number");
    if (!doi) {
      // dc.identifier is often a DOI, but may also be an ISSN or URL: keep the first DOI.
      doi = [...metaAll(doc, "dc.identifier"), ...metaAll(doc, "dcterms.identifier")].find((v) =>
        normalizeDoi(v)
      );
    }

    let arxiv = meta(doc, "citation_arxiv_id");
    if (!arxiv) {
      const pdf = meta(doc, "citation_pdf_url");
      if (pdf && /arxiv\.org\//i.test(pdf)) arxiv = pdf;
    }

    const title = meta(doc, "citation_title", "dc.title", "dcterms.title", "prism.title");
    return { doi, arxiv, title };
  },

  fromUrl(url) {
    // e.g. https://link.springer.com/article/10.1007/JHEP01(2020)001
    const path = decodeURIComponent(url.pathname + url.search);
    return { doi: /\b10\.\d{4,9}\//.test(path) ? path : null };
  },
});
