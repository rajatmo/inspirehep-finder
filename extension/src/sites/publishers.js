// Publishers that need only URL rules. Their article pages already carry standard DOI
// meta tags (read by generic.js); the rules here are for when only the URL is
// available (Firefox's PDF viewer, pages behind a bot check), and to cut a DOI out of
// URLs that continue after it.
//
// One row per publisher:
//   id, name   as for any site
//   hosts      domains (subdomains included)
//   prefixes   DOI prefixes this publisher uses in its URLs, e.g. "10.1088"
//   oneSegment true if its DOI suffixes never contain "/" (cuts ".../10.1063/5.01/123.pdf")
//   fromPath   optional (path) => DOI, for URLs that hold the DOI in another form
//
// Checked against Crossref and live pages in December 2026.
(function () {
  "use strict";

  const PUBLISHERS = [
    {
      // JHEP, EPJ C, Gen. Rel. Grav., Found. Phys., ...: /article/10.1007/JHEP01(2020)001,
      // /content/pdf/10.1007/JHEP01(2020)001.pdf, /article/10.1140/epjc/s10052-020-7672-3
      id: "springer",
      name: "Springer",
      hosts: ["link.springer.com"],
      prefixes: ["10.1007", "10.1140"],
    },
    {
      // nature.com/articles/<id>(.pdf) has DOI 10.1038/<id> (Nature, Nature Physics, ...).
      id: "nature",
      name: "Nature Portfolio",
      hosts: ["nature.com"],
      fromPath: (path) => {
        const m = path.match(/^\/articles\/([A-Za-z0-9\-]+?)(?:\.pdf)?\/?$/);
        return m && `10.1038/${m[1]}`;
      },
    },
    {
      // JCAP, CQG, J. Phys. A/G, Rep. Prog. Phys., ...: DOIs contain slashes,
      // e.g. /article/10.1088/1475-7516/2020/01/001/pdf
      id: "iop",
      name: "IOP Publishing",
      hosts: ["iopscience.iop.org"],
      prefixes: ["10.1088", "10.1149", "10.3847"],
    },
    {
      // scipost.org/SciPostPhys.10.1.001(/pdf) has DOI 10.21468/SciPostPhys.10.1.001;
      // also SciPostPhysProc, SciPostPhysLectNotes, SciPostPhysCore, ...
      id: "scipost",
      name: "SciPost",
      hosts: ["scipost.org"],
      prefixes: ["10.21468"],
      oneSegment: true,
      fromPath: (path) => {
        const m = path.match(/^\/(SciPost[A-Za-z]+(?:\.\d+)+)(?:\/|$)/);
        return m && `10.21468/${m[1]}`;
      },
    },
    {
      // Proceedings of Science: pos.sissa.it/<volume>/<article>(/pdf) has DOI
      // 10.22323/1.<volume>.<article padded to 4 digits>, e.g. 395/123 -> 1.395.0123.
      id: "pos",
      name: "Proceedings of Science",
      hosts: ["pos.sissa.it"],
      fromPath: (path) => {
        const m = path.match(/^\/(\d+)\/(\d+)(?:\/|$)/);
        return m && `10.22323/1.${m[1]}.${m[2].padStart(4, "0")}`;
      },
    },
    { id: "aip", name: "AIP Publishing (J. Math. Phys., ...)", hosts: ["pubs.aip.org", "aip.scitation.org"], prefixes: ["10.1063"], oneSegment: true },
    { id: "wiley", name: "Wiley (Fortschr. Phys., Ann. Phys., ...)", hosts: ["onlinelibrary.wiley.com"], prefixes: ["10.1002"], oneSegment: true },
    { id: "worldscientific", name: "World Scientific (IJMPA, MPLA, ...)", hosts: ["worldscientific.com"], prefixes: ["10.1142"], oneSegment: true },
  ];

  const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  /** The DOI for a URL according to one publisher row, or null. */
  function doiFromUrl(pub, url) {
    let path;
    try {
      path = decodeURIComponent(url.pathname);
    } catch {
      path = url.pathname;
    }
    if (pub.fromPath) {
      const doi = pub.fromPath(path);
      if (doi) return doi;
    }
    for (const prefix of pub.prefixes || []) {
      const at = path.search(new RegExp(`(?:^|/)${escape(prefix)}/`));
      if (at < 0) continue;
      const rest = path.slice(path.indexOf(prefix, at));
      if (!pub.oneSegment) return rest; // InspireIds.normalizeDoi drops /pdf, .pdf, /meta, ...
      const m = rest.match(/^(10\.\d+\/[^/]+)/);
      return m && m[1].replace(/\.pdf$/i, "");
    }
    return null;
  }

  for (const pub of PUBLISHERS) {
    InspireSites.register({
      id: pub.id,
      name: pub.name,
      matches: (url) => InspireSites.helpers.hostIs(url, ...pub.hosts),
      fromUrl: (url) => ({ doi: doiFromUrl(pub, url) }),
    });
  }

  // Exposed for tests.
  InspireSites.publishers = { PUBLISHERS, doiFromUrl };
})();
