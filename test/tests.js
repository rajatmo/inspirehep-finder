// Browser test runner: serve the project root over HTTP and open test/test.html.
// Add "?offline" to the URL to skip the live INSPIRE lookups.
"use strict";

const out = document.getElementById("out");
const results = { pass: 0, fail: 0, failures: [] };

function section(name) {
  out.append(Object.assign(document.createElement("h2"), { textContent: name }));
}

function check(name, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  results[ok ? "pass" : "fail"]++;
  const line = document.createElement("div");
  line.className = ok ? "pass" : "fail";
  line.textContent = ok
    ? `✓ ${name}`
    : `✗ ${name}\n    expected ${JSON.stringify(expected)}\n    got      ${JSON.stringify(actual)}`;
  line.style.whiteSpace = "pre";
  out.append(line);
  if (!ok) results.failures.push({ name, expected, actual });
}

function page(html) {
  return new DOMParser().parseFromString(`<html><head>${html}</head><body></body></html>`, "text/html");
}

async function ids(href, html) {
  const r = await InspireSites.extract(href, html == null ? null : page(html));
  delete r.sources;
  delete r.trace;
  return r;
}

/** Runs fn with window.fetch replaced by `fake(url)`, which returns a Response or undefined. */
async function withFetch(fake, fn) {
  const real = window.fetch;
  const calls = [];
  window.fetch = async (resource, init) => {
    const url = String(resource);
    calls.push(url);
    const r = await fake(url);
    return r || new Response("not found", { status: 404 });
  };
  try {
    return { result: await fn(), calls };
  } finally {
    window.fetch = real;
  }
}

// ---------------------------------------------------------------------------
section("normalizeDoi");
const D = InspireIds.normalizeDoi;
check("bare", D("10.1103/PhysRevLett.116.061102"), "10.1103/PhysRevLett.116.061102");
check("doi: prefix", D("doi:10.1103/PhysRevD.1.1"), "10.1103/PhysRevD.1.1");
check("doi.org URL", D("https://doi.org/10.1007/JHEP01(2020)001"), "10.1007/JHEP01(2020)001");
check("dx.doi.org URL", D("http://dx.doi.org/10.1016/0370-2693(84)91565-X"), "10.1016/0370-2693(84)91565-X");
check("encoded", D("10.1016%2F0370-2693%2884%2991565-X"), "10.1016/0370-2693(84)91565-X");
check("trailing /pdf", D("/article/10.1088/1475-7516/2020/01/001/pdf"), "10.1088/1475-7516/2020/01/001");
check("trailing /full", D("10.1002/andp.19053220607/full"), "10.1002/andp.19053220607");
check("query and hash", D("10.1103/PhysRevD.1.1?foo=1#sec"), "10.1103/PhysRevD.1.1");
check("trailing punctuation", D("see 10.1103/PhysRevD.1.1."), "10.1103/PhysRevD.1.1");
check("unbalanced paren", D("(10.1103/PhysRevD.1.1)"), "10.1103/PhysRevD.1.1");
check("not a DOI", D("ISSN 0031-9007"), null);
check("empty", D(""), null);

section("normalizeArxiv");
const A = InspireIds.normalizeArxiv;
check("new style", A("1602.03837"), "1602.03837");
check("5-digit + version", A("2401.01234v3"), "2401.01234");
check("arXiv: prefix", A("arXiv:1602.03837v2 [gr-qc]"), "1602.03837");
check("old style", A("hep-th/9711200"), "hep-th/9711200");
check("old style with subject class", A("math.AG/0601001v1"), "math.AG/0601001");
check("arXiv DOI", A("10.48550/arXiv.1602.03837"), "1602.03837");
check("not arXiv", A("hello"), null);

section("parseQuery (manual input box)");
const Q = InspireIds.parseQuery;
check("DOI", Q(" 10.1103/PhysRevLett.116.061102 "), { doi: "10.1103/PhysRevLett.116.061102" });
check("doi.org link", Q("https://doi.org/10.1103/PhysRevD.1.1"), { doi: "10.1103/PhysRevD.1.1" });
check("arXiv ID", Q("1602.03837"), { arxiv: "1602.03837" });
check("arXiv: prefix", Q("arXiv:hep-th/9711200"), { arxiv: "hep-th/9711200" });
check("arXiv URL", Q("https://arxiv.org/abs/1602.03837v1"), { arxiv: "1602.03837" });
check("arXiv DOI", Q("10.48550/arXiv.1602.03837"), { arxiv: "1602.03837" });
check("title", Q("Observation of Gravitational Waves"), { title: "Observation of Gravitational Waves" });
check("title with year-like number", Q("Planck 2018 results. VI"), { title: "Planck 2018 results. VI" });

// ---------------------------------------------------------------------------
// Extraction is async (sites may call web services), so these run in a function.
async function extraction() {
  section("Sites: URL only (as in the PDF viewer)");
  check("arXiv abs", await ids("https://arxiv.org/abs/1602.03837v2"), { arxiv: "1602.03837" });
  check("arXiv pdf", await ids("https://arxiv.org/pdf/1602.03837v1.pdf"), { arxiv: "1602.03837" });
  check("arXiv html", await ids("https://arxiv.org/html/2401.01234v1"), { arxiv: "2401.01234" });
  check("arXiv old style", await ids("https://arxiv.org/abs/hep-th/9711200"), { arxiv: "hep-th/9711200" });
  check("arXiv listing page", await ids("https://arxiv.org/list/hep-th/new"), {});
  check("APS abstract", await ids("https://journals.aps.org/prl/abstract/10.1103/PhysRevLett.116.061102"), {
    doi: "10.1103/PhysRevLett.116.061102",
  });
  check("APS pdf", await ids("https://journals.aps.org/prd/pdf/10.1103/PhysRevD.1.1"), {
    doi: "10.1103/PhysRevD.1.1",
  });
  check("Springer (generic URL)", await ids("https://link.springer.com/article/10.1007/JHEP01(2020)001"), {
    doi: "10.1007/JHEP01(2020)001",
  });
  check("IOP pdf (generic URL)", await ids("https://iopscience.iop.org/article/10.1088/1475-7516/2020/01/001/pdf"), {
    doi: "10.1088/1475-7516/2020/01/001",
  });
  check("no identifiers", await ids("https://example.com/blog/post"), {});
  check("not a URL", await ids("about:blank"), {});

  section("Sites: page meta tags");
  check(
    "arXiv abs page with journal DOI",
    await ids(
      "https://arxiv.org/abs/1602.03837",
      `<meta name="citation_title" content="Observation of Gravitational Waves from a Binary Black Hole Merger">
       <meta name="citation_doi" content="10.1103/PhysRevLett.116.061102">
       <meta name="citation_arxiv_id" content="1602.03837">`
    ),
    {
      doi: "10.1103/PhysRevLett.116.061102",
      arxiv: "1602.03837",
      title: "Observation of Gravitational Waves from a Binary Black Hole Merger",
    }
  );
  check(
    "generic citation_doi beats URL DOI",
    await ids(
      "https://publisher.example/article/10.9999/from-url",
      `<meta name="citation_doi" content="doi:10.1234/from-meta"><meta name="citation_title" content="  A   Title ">`
    ),
    { doi: "10.1234/from-meta", title: "A Title" }
  );
  check(
    "generic dc.identifier skips non-DOIs",
    await ids(
      "https://publisher.example/x",
      `<meta name="DC.identifier" content="ISSN 1234-5678"><meta name="dc.identifier" content="https://doi.org/10.5555/abc">`
    ),
    { doi: "10.5555/abc" }
  );
  check(
    "generic arXiv from citation_pdf_url",
    await ids("https://mirror.example/x", `<meta name="citation_pdf_url" content="https://arxiv.org/pdf/2101.00001v2">`),
    { arxiv: "2101.00001" }
  );
  check(
    "arXiv DataCite DOI becomes an arXiv ID",
    await ids("https://repo.example/x", `<meta name="citation_doi" content="10.48550/arXiv.2101.00001">`),
    { arxiv: "2101.00001" }
  );

  section("ScienceDirect (offline)");
  const sd = InspireSites.list().find((s) => s.id === "sciencedirect");
  const pii = (u) => sd.piiFromUrl(new URL(u));
  check("PII: article", pii("https://www.sciencedirect.com/science/article/pii/S0370269312008581"), "S0370269312008581");
  check("PII: abstract", pii("https://www.sciencedirect.com/science/article/abs/pii/S0370269312008581?via%3Dihub"), "S0370269312008581");
  check("PII: pdfft", pii("https://www.sciencedirect.com/science/article/pii/S0370269312008581/pdfft?md5=abc&pid=1-s2.0-S0370269312008581-main.pdf"), "S0370269312008581");
  check("PII: PDF asset (article, not issue)", pii("https://pdf.sciencedirectassets.com/271623/1-s2.0-S0370269312X00478/1-s2.0-S0370269312008581/main.pdf?X-Amz-Date=1"), "S0370269312008581");
  check("PII: PDF asset file", pii("https://pdf.sciencedirectassets.com/271623/x/1-s2.0-S0370269312008581-main.pdf"), "S0370269312008581");
  check("PII: linkinghub", pii("https://linkinghub.elsevier.com/retrieve/pii/S0370269312008581"), "S0370269312008581");
  check("PII: old style with punctuation", pii("https://www.sciencedirect.com/science/article/pii/0370-2693(84)91565-X"), "037026938491565X");
  check("PII: journal page", pii("https://www.sciencedirect.com/journal/physics-letters-b"), null);
  check(
    "RIS parsing",
    sd.parseRis("TY  - JOUR\r\nT1  - Observation of a new boson\r\nDO  - https://doi.org/10.1016/j.physletb.2012.08.021\r\nER  - \r\n"),
    { doi: "https://doi.org/10.1016/j.physletb.2012.08.021", title: "Observation of a new boson" }
  );
  check("RIS without DOI", sd.parseRis("TY  - JOUR\nTI  - A title\n"), { doi: null, title: "A title" });

  const sdUrl = "https://www.sciencedirect.com/science/article/pii/S0370269312008581";
  const ris = "TY  - JOUR\nTI  - Observation of a new boson\nDO  - 10.1016/j.physletb.2012.08.021\nER  - \n";
  let run = await withFetch(
    (u) => (u.includes("/sdfe/arp/cite?") ? new Response(ris) : undefined),
    () => ids(sdUrl, `<meta name="citation_pii" content="S0370269312008581">`)
  );
  check("page: DOI from the citation export", run.result, {
    doi: "10.1016/j.physletb.2012.08.021",
    title: "Observation of a new boson",
  });
  check(
    "page: export requested on the same site, Crossref skipped",
    run.calls,
    ["https://www.sciencedirect.com/sdfe/arp/cite?pii=S0370269312008581&format=application%2Fx-research-info-systems&withabstract=false"]
  );

  run = await withFetch(
    () => undefined,
    () => ids(sdUrl, `<meta name="citation_doi" content="10.1016/j.physletb.2012.08.021"><meta name="citation_title" content="T">`)
  );
  check("page: DOI meta tag, no requests", [run.result, run.calls.length], [{ doi: "10.1016/j.physletb.2012.08.021", title: "T" }, 0]);

  run = await withFetch(
    (u) =>
      u.startsWith("https://api.crossref.org/")
        ? new Response(JSON.stringify({ message: { items: [{ DOI: "10.1016/j.physletb.2012.08.021", title: ["X"] }] } }))
        : undefined,
    () => ids(sdUrl, `<title>Are you a robot?</title>`)
  );
  check("page: export fails → Crossref by PII", run.result, { doi: "10.1016/j.physletb.2012.08.021", title: "X" });
  check("page: export tried first, then Crossref", run.calls.map((u) => new URL(u).host), ["www.sciencedirect.com", "api.crossref.org"]);

  run = await withFetch(() => undefined, () => ids(sdUrl, null));
  check("all requests fail → nothing, no error", run.result, {});

  // The article header as it appears on ScienceDirect: a doi.org link whose text is the DOI.
  const sdPage = `<meta name="citation_title" content="A new type of isotropic cosmological models without singularity">
    <div class="Publication"><a href="https://doi.org/10.1016/0370-2693(80)90670-X" target="_blank">10.1016/0370-2693(80)90670-X<svg></svg></a></div>
    <section id="references"><a href="https://doi.org/10.1016/0370-2693(77)90504-4">10.1016/0370-2693(77)90504-4</a></section>`;
  const sdOld = "https://www.sciencedirect.com/science/article/abs/pii/037026938090670X?via%3Dihub";
  run = await withFetch(() => undefined, () => ids(sdOld, sdPage));
  check(
    "page: DOI link under the title, no requests",
    [run.result.doi, run.calls.length],
    ["10.1016/0370-2693(80)90670-X", 0]
  );
  const docOf = (html) => new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
  check(
    "DOI link: reference-list links are ignored",
    sd.doiFromLink(docOf(`<section id="references"><a href="https://doi.org/10.1/x">10.1016/a.b.1</a><a href="https://doi.org/10.1016/a.b.1">10.1016/a.b.1</a></section>`)),
    null
  );
  check(
    "DOI link: links whose text is not the DOI are ignored",
    sd.doiFromLink(docOf(`<a href="https://doi.org/10.1016/a.b.1">View article</a>`)),
    null
  );
  check(
    "DOI link: #article-identifier-links",
    sd.doiFromLink(docOf(`<div id="article-identifier-links"><a href="https://doi.org/10.1016/j.x.2020.1">https://doi.org/10.1016/j.x.2020.1</a></div>`)),
    "10.1016/j.x.2020.1"
  );

  section("Publishers: URL only (PDF viewer, bot checks)");
  const P = async (u) => (await ids(u)).doi;
  check("Springer article", await P("https://link.springer.com/article/10.1007/JHEP01(2020)001"), "10.1007/JHEP01(2020)001");
  check("Springer PDF", await P("https://link.springer.com/content/pdf/10.1007/JHEP01(2020)001.pdf"), "10.1007/JHEP01(2020)001");
  check("Springer EPJ C (slash in suffix)", await P("https://link.springer.com/article/10.1140/epjc/s10052-020-7672-3"), "10.1140/epjc/s10052-020-7672-3");
  check("Springer cookie redirect", await P("https://link.springer.com/article/10.1007/JHEP01(2020)001?error=cookies_not_supported&code=x"), "10.1007/JHEP01(2020)001");
  check("Nature article", await P("https://www.nature.com/articles/nature14539"), "10.1038/nature14539");
  check("Nature PDF", await P("https://www.nature.com/articles/s41567-020-0858-x.pdf"), "10.1038/s41567-020-0858-x");
  check("Nature journal page", await P("https://www.nature.com/nphys/"), undefined);
  check("IOP article", await P("https://iopscience.iop.org/article/10.1088/1475-7516/2020/01/001"), "10.1088/1475-7516/2020/01/001");
  check("IOP PDF", await P("https://iopscience.iop.org/article/10.1088/1475-7516/2020/01/001/pdf"), "10.1088/1475-7516/2020/01/001");
  check("IOP /meta", await P("https://iopscience.iop.org/article/10.1088/1361-6382/ab5c0f/meta"), "10.1088/1361-6382/ab5c0f");
  check("SciPost article", await P("https://scipost.org/SciPostPhys.10.1.001"), "10.21468/SciPostPhys.10.1.001");
  check("SciPost PDF", await P("https://scipost.org/10.21468/SciPostPhys.10.1.001/pdf"), "10.21468/SciPostPhys.10.1.001");
  check("SciPost Proceedings", await P("https://scipost.org/SciPostPhysProc.7.001/pdf"), "10.21468/SciPostPhysProc.7.001");
  check("SciPost submission (no DOI yet)", await P("https://scipost.org/submissions/2101.00001v1/"), undefined);
  check("PoS article", await P("https://pos.sissa.it/395/001/"), "10.22323/1.395.0001");
  check("PoS PDF, 3-digit number", await P("https://pos.sissa.it/395/123/pdf"), "10.22323/1.395.0123");
  check("PoS 4-digit number", await P("https://pos.sissa.it/395/1100"), "10.22323/1.395.1100");
  check("AIP PDF with path after the DOI", await P("https://pubs.aip.org/aip/jmp/article-pdf/doi/10.1063/5.0154577/18012345/062301_1_5.0154577.pdf"), "10.1063/5.0154577");
  check("AIP old host", await P("http://aip.scitation.org/doi/pdf/10.1063/5.0154577"), "10.1063/5.0154577");
  check("Wiley ePDF", await P("https://onlinelibrary.wiley.com/doi/epdf/10.1002/prop.201900037"), "10.1002/prop.201900037");
  check("World Scientific PDF", await P("https://www.worldscientific.com/doi/pdf/10.1142/S0217751X19300266?download=true"), "10.1142/S0217751X19300266");

  section("Publishers: real page meta tags (fetched December 2026)");
  // Only the tags the extractors read, copied from each article page.
  const real = [
    ["Springer JHEP", "https://link.springer.com/article/10.1007/JHEP01(2020)001",
      `<meta name="dc.title" content="Gauss’ Law and string-localized quantum field theory"/>
       <meta name="prism.doi" content="doi:10.1007/JHEP01(2020)001"/>
       <meta name="citation_title" content="Gauss’ Law and string-localized quantum field theory"/>
       <meta name="dc.identifier" content="doi:10.1007/JHEP01(2020)001"/>`,
      "10.1007/JHEP01(2020)001"],
    ["Nature", "https://www.nature.com/articles/nature14539",
      `<meta name="prism.doi" content="doi:10.1038/nature14539"/><meta name="citation_title" content="Deep learning"/>`,
      "10.1038/nature14539"],
    ["IOP JCAP", "https://iopscience.iop.org/article/10.1088/1475-7516/2020/01/001",
      `<meta name="citation_title" content="Dynamical friction in a Fuzzy Dark Matter universe">
       <meta name="citation_doi" content="10.1088/1475-7516/2020/01/001">
       <meta name="citation_reference" content="citation_title=Planck 2018 results. VI. Cosmological parameters; citation_author=Planck collaboration; citation_arxiv_id=1807.06209;"/>`,
      "10.1088/1475-7516/2020/01/001"],
    ["SciPost", "https://scipost.org/SciPostPhys.10.1.001",
      `<meta name="citation_title" content="Spatial structure of unstable normal modes in a glass-forming liquid"/>
       <meta name="citation_doi" content="10.21468/SciPostPhys.10.1.001"/>`,
      "10.21468/SciPostPhys.10.1.001"],
    ["PoS", "https://pos.sissa.it/395/001/",
      `<meta name="citation_title" content="The Radio Neutrino Observatory Greenland (RNO-G)"/>
       <meta name="citation_doi" content="10.22323/1.395.0001"/>`,
      "10.22323/1.395.0001"],
  ];
  for (const [name, url, html, doi] of real) {
    // The page pass alone, as in the extension (URL rules run later, in the background).
    const r = await InspireSites.extract(url, page(html), { urlSteps: false });
    check(`${name}: page tags give the DOI`, r.doi, doi);
  }
  const iopPage = await InspireSites.extract(real[2][1], page(real[2][2]), { urlSteps: false });
  check("IOP: a reference's arXiv ID is not taken as the paper's", iopPage.arxiv, undefined);

  section("Extension flow: page pass, then background pass");
  // In the page: no URL steps, so no Crossref request from the page.
  run = await withFetch(() => undefined, () =>
    InspireSites.extract(sdOld, page(`<meta name="citation_title" content="T">`), { urlSteps: false })
  );
  const pagePass = run.result;
  check(
    "page pass: no Crossref request from the page",
    run.calls.map((u) => new URL(u).host),
    ["www.sciencedirect.com"]
  );
  check("page pass: trace has the page steps only", pagePass.trace.map((t) => `${t.site}/${t.step}`), ["sciencedirect/page", "generic/page"]);
  check(
    "page pass: failure notes are recorded",
    pagePass.trace[0].notes,
    ["no DOI meta tag or DOI link on the page", "https://www.sciencedirect.com/sdfe/arp/cite: HTTP 404"]
  );
  // In the background: URL steps, seeded with what the page found.
  run = await withFetch(
    (u) =>
      u.startsWith("https://api.crossref.org/")
        ? new Response(JSON.stringify({ message: { items: [{ DOI: "10.1016/0370-2693(80)90670-X", title: ["X"] }] } }))
        : undefined,
    () => InspireSites.extract(sdOld, null, { seed: pagePass })
  );
  check(
    "background pass: Crossref DOI added, page title kept",
    [run.result.doi, run.result.title, run.result.sources],
    ["10.1016/0370-2693(80)90670-X", "T", { title: "sciencedirect", doi: "sciencedirect" }]
  );
  check("background pass: trace has the URL steps only", run.result.trace.map((t) => `${t.site}/${t.step}`), ["sciencedirect/url", "generic/url"]);
  run = await withFetch(() => undefined, () =>
    InspireSites.extract(sdOld, null, { seed: { doi: "10.1016/0370-2693(80)90670-X", sources: { doi: "sciencedirect" } } })
  );
  check("background pass: seeded DOI skips Crossref", run.calls.length, 0);

  const notes = [];
  const slow = await InspireSites.helpers.fetchOk("https://slow.example/x?q=1", {
    timeoutMs: 50,
    fetchImpl: () => new Promise(() => {}),
    ctx: { note: (m) => notes.push(m) },
  });
  check("fetchOk: timeout gives null and a note", [slow, notes], [null, ["https://slow.example/x: no answer after 0.05s"]]);

  section("Registry");
  const before = InspireSites.list().length;
  InspireSites.register({ id: "aps", name: "APS again", matches: () => false });
  check("re-registering an id replaces it", InspireSites.list().length, before);
  check(
    "specific sites run before fallbacks",
    InspireSites.matching(new URL("https://arxiv.org/abs/1")).map((s) => s.id),
    ["arxiv", "generic"]
  );
  let threw = false;
  try {
    InspireSites.register({ name: "bad" });
  } catch {
    threw = true;
  }
  check("register rejects a site without id/matches", threw, true);
  InspireSites.register({ id: "async-ok", matches: (u) => u.hostname === "async.example", fromUrl: async () => ({ doi: "10.1234/async" }) });
  check("async sites are awaited", await ids("https://async.example/x"), { doi: "10.1234/async" });
  InspireSites.register({ id: "sees-found", matches: (u) => u.hostname === "async.example", fallback: true,
    fromUrl: (u, found) => ({ title: `found doi ${found.doi}` }) });
  check("later steps see what was found", (await ids("https://async.example/x")).title, "found doi 10.1234/async");
  InspireSites.register({ id: "broken", matches: () => true, fromUrl: () => { throw new Error("boom"); } });
  InspireSites.register({ id: "broken-async", matches: () => true, fromUrl: async () => { throw new Error("boom"); } });
  check(
    "merge fills only missing fields (page title + background DOI)",
    InspireSites.merge(
      { title: "From page", sources: { title: "sciencedirect" } },
      { doi: "10.1016/j.physletb.2012.08.021", title: "From Crossref", sources: { doi: "sciencedirect", title: "sciencedirect" } }
    ),
    { title: "From page", sources: { title: "sciencedirect", doi: "sciencedirect" }, doi: "10.1016/j.physletb.2012.08.021" }
  );
  check("merge with nothing", InspireSites.merge({ sources: {} }, { sources: {} }), { sources: {} });
  check("throwing sites do not break extraction", await ids("https://arxiv.org/abs/1602.03837"), { arxiv: "1602.03837" });
}

// ---------------------------------------------------------------------------
async function live() {
  section("INSPIRE (live)");
  const pause = () => new Promise((r) => setTimeout(r, 400)); // stay well under the rate limit

  let r = await Inspire.resolve({ doi: "10.1103/PhysRevLett.116.061102" });
  check("DOI → record 1421100", [r.status, r.via, r.record && r.record.id], ["found", "doi", 1421100]);
  check("record fields", r.record && [r.record.arxiv, r.record.url, !!r.record.texkey], [
    "1602.03837",
    "https://inspirehep.net/literature/1421100",
    true,
  ]);
  await pause();

  r = await Inspire.resolve({ doi: "10.1103/physrevlett.116.061102" });
  check("DOI is case-insensitive", r.record && r.record.id, 1421100);
  await pause();

  r = await Inspire.resolve({ doi: "10.1016/0370-2693(84)91565-X" });
  check("DOI with parentheses", r.status, "found");
  await pause();

  r = await Inspire.resolve({ doi: "10.1103/PhysRevLett.116.999999", arxiv: "hep-th/9711200" });
  check("unknown DOI falls back to arXiv", [r.status, r.via, r.record && r.record.id], ["found", "arxiv", 451647]);
  await pause();

  r = await Inspire.resolve({ title: "Observation of Gravitational Waves from a Binary Black Hole Merger" });
  check(
    "title gives candidates including 1421100",
    [r.status, r.records && r.records.some((x) => x.id === 1421100)],
    ["candidates", true]
  );
  await pause();

  r = await Inspire.resolve({ doi: "10.9999/definitely-not-a-real-doi" });
  check("unknown DOI → not-found", r, { status: "not-found", tried: ["doi"] });

  r = await Inspire.resolve({});
  check("no identifiers → no-ids", r, { status: "no-ids" });
  await pause();

  const bib = await Inspire.bibtex(1421100);
  check("BibTeX", /^@article\{LIGOScientific:2016aoc,/.test(bib), true);

  section("Publishers end to end (live)");
  for (const [name, url, id] of [
    ["Springer JHEP PDF", "https://link.springer.com/content/pdf/10.1007/JHEP01(2020)001.pdf", 1741028],
    ["IOP JCAP PDF", "https://iopscience.iop.org/article/10.1088/1475-7516/2020/01/001/pdf", 1754257],
    ["PoS PDF", "https://pos.sissa.it/395/001/pdf", 1934548],
  ]) {
    const res = await Inspire.resolve(await ids(url));
    check(`${name} → INSPIRE ${id}`, [res.status, res.record && res.record.id], ["found", id]);
    await pause();
  }

  section("ScienceDirect via Crossref (live, URL only)");
  let x = await ids("https://www.sciencedirect.com/science/article/pii/S0370269312008581");
  check("CMS Higgs paper: PII → DOI", x.doi, "10.1016/j.physletb.2012.08.021");
  await new Promise((r) => setTimeout(r, 1100)); // Crossref: 1 request/s without a key
  r = await Inspire.resolve(x);
  check("…→ INSPIRE record 1124338", [r.status, r.via, r.record && r.record.id], ["found", "doi", 1124338]);
  await new Promise((r) => setTimeout(r, 1100));
  x = await ids("https://pdf.sciencedirectassets.com/271623/1-s2.0-S0370269312X00478/1-s2.0-S0370269312008581/main.pdf?X-Amz-Date=1");
  check("PDF URL → same DOI", x.doi, "10.1016/j.physletb.2012.08.021");
  await new Promise((r) => setTimeout(r, 1100));
  x = await ids("https://www.sciencedirect.com/science/article/pii/037026938491565X");
  check("1984 paper, old-style PII → DOI", x.doi && x.doi.toLowerCase(), "10.1016/0370-2693(84)91565-x");
}

(async () => {
  try {
    await extraction();
  } catch (e) {
    check("extraction tests ran without throwing", String(e), "");
  }
  if (!location.search.includes("offline")) {
    try {
      await live();
    } catch (e) {
      check("live tests ran without throwing", String(e), "");
    }
  }
  const s = document.getElementById("summary");
  s.textContent = `${results.pass} passed, ${results.fail} failed`;
  s.className = results.fail ? "fail" : "pass";
  window.__results = results;
})();
