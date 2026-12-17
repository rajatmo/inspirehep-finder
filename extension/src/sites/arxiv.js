// arxiv.org: abstract, PDF and HTML pages. The ID is in the URL, so this also works
// in Firefox's PDF viewer. The abstract page may also list the journal DOI.
InspireSites.register({
  id: "arxiv",
  name: "arXiv",
  matches: (url) => InspireSites.helpers.hostIs(url, "arxiv.org"),

  fromUrl(url) {
    // /abs/1602.03837v2, /pdf/1602.03837, /html/2401.01234v1, /abs/hep-th/9711200
    const m = url.pathname.match(/^\/(?:abs|pdf|html|format)\/(.+?)(?:\.pdf)?\/?$/);
    return { arxiv: m ? m[1] : null };
  },

  fromPage(doc) {
    const { meta, text } = InspireSites.helpers;
    return {
      arxiv: meta(doc, "citation_arxiv_id"),
      // citation_doi holds the journal DOI when the paper is published; the
      // "Related DOI" link is the same thing in the page body.
      doi: meta(doc, "citation_doi") || text(doc, "td.tablecell.doi a", "data-doi"),
      title: meta(doc, "citation_title"),
    };
  },
});
