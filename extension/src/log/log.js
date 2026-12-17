"use strict";

const $entries = document.getElementById("entries");

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") node.className = v;
    else node.setAttribute(k, v);
  }
  for (const c of children) if (c != null && c !== false) node.append(c);
  return node;
}

function kv(label, ...value) {
  return el("div", { class: "kv" }, el("b", {}, label), ...value);
}

function renderEntry(e) {
  const ids = e.ids || {};
  const src = (k) => (ids.sources && ids.sources[k] ? ` (from ${ids.sources[k]})` : "");
  const idLines = ["doi", "arxiv", "title"]
    .filter((k) => ids[k])
    .map((k) => kv(k, el("code", {}, ids[k]), src(k)));

  const rows = (e.trace || []).map((t) =>
    el(
      "tr",
      {},
      el("td", {}, t.site),
      el("td", {}, t.step),
      el("td", {}, `${t.ms ?? "?"} ms`),
      el("td", {}, (t.got || []).join(", ") || "—"),
      el("td", { class: "notes" }, (t.notes || []).join("; ")),
      el("td", { class: "err" }, t.error || "")
    )
  );

  const result =
    e.status === "found"
      ? `found by ${e.via}, record ${e.recordId}`
      : e.status === "candidates"
        ? "title matches only"
        : e.status || "?";

  return el(
    "article",
    { class: "entry" },
    el(
      "div",
      { class: "head" },
      el("span", { class: `status ${e.status}` }, result),
      el("span", { class: "hint" }, `${new Date(e.at).toLocaleTimeString()} · ${e.ms} ms · v${e.version}`)
    ),
    el("div", { class: "url" }, e.url),
    kv("page", e.pageRead ? "read" : "not read", e.pageError ? ` — ${e.pageError}` : ""),
    ...idLines,
    e.error && kv("error", el("span", { class: "err" }, e.error)),
    rows.length &&
      el(
        "table",
        {},
        el("tr", {}, ...["site", "step", "time", "found", "notes", "error"].map((h) => el("th", {}, h))),
        ...rows
      )
  );
}

async function render() {
  const { log = [] } = await browser.storage.session.get("log");
  if (!log.length) {
    $entries.replaceChildren(el("p", { class: "hint" }, "No lookups yet. Click the toolbar button on a paper's page."));
    return;
  }
  $entries.replaceChildren(...log.map(renderEntry));
}

document.getElementById("clear").addEventListener("click", () =>
  browser.runtime.sendMessage({ type: "clear-log" })
);
browser.storage.onChanged.addListener((changes, area) => {
  if (area === "session" && changes.log) render();
});
render();
