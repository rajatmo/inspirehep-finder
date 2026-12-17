// APS journals (PRL, PRD, PRC, ...): the DOI is part of every article URL, including
// the PDF link, e.g. https://journals.aps.org/prl/abstract/10.1103/PhysRevLett.116.061102
// A small example of a URL-only site definition.
InspireSites.register({
  id: "aps",
  name: "APS journals",
  matches: (url) => InspireSites.helpers.hostIs(url, "journals.aps.org", "link.aps.org"),

  fromUrl(url) {
    const m = url.pathname.match(/\/(10\.1103\/[^/]+)/);
    return { doi: m ? m[1] : null };
  },
});
