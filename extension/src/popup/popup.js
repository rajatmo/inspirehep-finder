"use strict";

const $result = document.getElementById("result");
const tplRecord = document.getElementById("tpl-record");

const VIA_LABEL = { doi: "DOI", arxiv: "arXiv ID", title: "title" };

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") node.className = v;
    else node.setAttribute(k, v);
  }
  for (const c of children) if (c != null) node.append(c);
  return node;
}

async function send(msg) {
  const res = await browser.runtime.sendMessage(msg);
  if (!res || !res.ok) {
    const err = new Error(res ? res.error : "No response from the extension.");
    err.code = res && res.code;
    throw err;
  }
  return res.value;
}

function openTab(url) {
  browser.tabs.create({ url });
  window.close();
}

async function copy(button, getText) {
  const label = button.textContent;
  button.disabled = true;
  try {
    await navigator.clipboard.writeText(await getText());
    button.textContent = "Copied";
  } catch (e) {
    button.textContent = "Failed";
    console.error(e);
  }
  setTimeout(() => {
    button.textContent = label;
    button.disabled = false;
  }, 1200);
}

function renderRecord(rec) {
  const node = tplRecord.content.firstElementChild.cloneNode(true);
  const title = node.querySelector(".title");
  title.textContent = rec.title;
  title.href = rec.url;
  title.addEventListener("click", (e) => {
    e.preventDefault();
    openTab(rec.url);
  });

  const others = rec.authorCount > 1 ? ` et al. (${rec.authorCount} authors)` : "";
  node.querySelector(".authors").textContent = rec.firstAuthor ? rec.firstAuthor + others : "";
  node.querySelector(".pub").textContent = rec.publication || "";
  node.querySelector(".meta").textContent = [
    rec.arxiv && `arXiv:${rec.arxiv}`,
    rec.citations != null && `${rec.citations} citations`,
  ]
    .filter(Boolean)
    .join(" · ");

  const buttons = Object.fromEntries(
    [...node.querySelectorAll("[data-act]")].map((b) => [b.dataset.act, b])
  );
  buttons.open.addEventListener("click", () => openTab(rec.url));
  buttons.bibtex.addEventListener("click", () =>
    copy(buttons.bibtex, () => send({ type: "bibtex", recordId: rec.id }))
  );
  if (rec.texkey) buttons.texkey.addEventListener("click", () => copy(buttons.texkey, () => rec.texkey));
  else buttons.texkey.remove();
  return node;
}

function renderIds(ids) {
  const parts = [];
  for (const k of ["doi", "arxiv", "title"]) {
    if (!ids[k]) continue;
    const from = ids.sources && ids.sources[k] ? ` (${ids.sources[k]})` : "";
    parts.push(el("div", {}, `${VIA_LABEL[k]}: `, el("code", {}, ids[k]), from));
  }
  if (!parts.length) return null;
  return el("div", { class: "ids" }, ...parts);
}

function render({ ids, result }) {
  $result.replaceChildren();
  switch (result.status) {
    case "found":
      $result.append(
        el("p", { class: "status ok" }, `Found by ${VIA_LABEL[result.via]}`),
        renderRecord(result.record)
      );
      break;
    case "candidates":
      $result.append(
        el("p", { class: "status warn" }, "No exact match. Possible matches by title:"),
        ...result.records.map(renderRecord)
      );
      break;
    case "not-found":
      $result.append(
        el("p", { class: "status warn" }, "Not found on INSPIRE."),
        el("p", { class: "muted" }, `Searched by ${result.tried.map((t) => VIA_LABEL[t]).join(", ")}.`)
      );
      break;
    case "no-ids":
      $result.append(
        el("p", { class: "status" }, "No DOI or arXiv ID found on this page."),
        el(
          "p",
          { class: "muted" },
          ids && ids.pageRead === false
            ? "This page can't be read by extensions, so only its address was checked."
            : "Enter one below."
        )
      );
      break;
  }
  const idInfo = ids && renderIds(ids);
  if (idInfo && result.status !== "no-ids") $result.append(idInfo);
}

function renderError(e) {
  $result.replaceChildren(el("p", { class: "error" }, e.message || String(e)));
}

async function lookupActiveTab() {
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  if (!tab) return;
  try {
    render(await send({ type: "lookup-tab", tabId: tab.id }));
  } catch (e) {
    renderError(e);
  }
}

document.getElementById("manual").addEventListener("submit", async (e) => {
  e.preventDefault();
  const ids = InspireIds.parseQuery(document.getElementById("query").value);
  if (!Object.keys(ids).length) return;
  $result.replaceChildren(el("p", { class: "muted" }, "Searching INSPIRE…"));
  try {
    render(await send({ type: "lookup-ids", ids }));
  } catch (err) {
    renderError(err);
  }
});

document.getElementById("details").addEventListener("click", (e) => {
  e.preventDefault();
  openTab(browser.runtime.getURL("src/log/log.html"));
});

lookupActiveTab();
