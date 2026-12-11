import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { JSDOM } from "jsdom";
import { view } from "./app.ts";
import { CLIENT } from "./page.ts";
import { commitAll, dropHero, git, id, makeHero, REPO, writeDash } from "./test-hero.ts";
import { core } from "./test-hero.ts";
import { nosediveWith } from "./nosedive.ts";

// Hostile text in a dash (its title, body, link notes and link targets) must never become script or an event handler,
// read-only or in the editor: the page renders Markdown with marked then DOMPurify, and puts everything else in as text.

const file = (rel: string) => readFileSync(join(REPO, rel), "utf8");
const MARKED = file("node_modules/marked/lib/marked.umd.js");
const PURIFY = file("node_modules/dompurify/dist/purify.min.js");
const EDITOR = file("vendor/dash-editor.js");

const TITLE = `<img src=x onerror="window.__pwned=1">Title`;
const BODY = [
	"# Plan",
	"",
	`<img src=x onerror="window.__pwned=2"> and <script>window.__pwned=3</script>`,
	"",
	"[click](javascript:window.__pwned=4) and [data](data:text/html;base64,PHNjcmlwdD48L3NjcmlwdD4=)",
	"",
	`<a href="javascript:window.__pwned=5" onclick="window.__pwned=6">raw</a> <iframe src="https://example.com"></iframe> <svg onload="window.__pwned=7"></svg>`,
	"",
	`<style>body{display:none}</style><form action="https://example.com"><input name=x></form>`,
	"",
	"![pic](x \"t\" onerror=\"window.__pwned=8\")",
	"",
].join("\n");
const NOTE = `"><img src=x onerror="window.__pwned=9">`;
const LINKS = {
	"https://example.com/a\"><img src=x onerror=1>": { rel: "tier-1", note: NOTE },
	"javascript:window.__pwned=10": { rel: "tier-2", note: NOTE },
	"kb/missing.md": { rel: "tier-3" },
};

async function render(viewJson: unknown) {
	const dom = new JSDOM(`<!doctype html><html><body><header class="top" id="top"></header><div id="notes"></div><main id="main"></main><div id="status"></div><script type="application/json" id="dash-boot">{"base":"/","key":"k","mounted":false}</script></body></html>`, { url: "http://localhost/", runScripts: "outside-only", pretendToBeVisual: true });
	const w = dom.window as any;
	w.__pwned = 0;
	w.eval(MARKED);
	w.eval(PURIFY);
	w.eval(EDITOR);
	w.fetch = async () => ({ status: 200, json: async () => viewJson });
	w.eval(CLIENT);
	const until = Date.now() + 8000;
	while (!w.document.querySelector(viewJson && (viewJson as any).mode === "trunk" ? ".ProseMirror" : ".md") && Date.now() < until) await new Promise((r) => setTimeout(r, 20));
	await new Promise((r) => setTimeout(r, 150));
	return { dom, w, doc: w.document as Document };
}

/** What must hold of any rendered page: no script, no event handler, no javascript:/data: URL, no injected image or frame. */
function assertInert(doc: Document, w: any) {
	assert.equal(w.__pwned, 0, "nothing ran");
	const live = [...doc.querySelectorAll("*")].filter((e) => !(e.tagName === "SCRIPT" && e.getAttribute("type") === "application/json"));
	assert.deepEqual(live.filter((e) => ["SCRIPT", "IFRAME", "SVG", "STYLE", "FORM", "OBJECT", "EMBED"].includes(e.tagName.toUpperCase())).map((e) => e.tagName), []);
	for (const e of live.filter((e) => ["IMG"].includes(e.tagName))) assert.doesNotMatch(e.getAttribute("src") ?? "", /^\s*(javascript|data):/i);
	assert.deepEqual(live.filter((e) => e.hasAttribute("style") && !e.closest(".ProseMirror")).map((e) => e.outerHTML.slice(0, 80)), [], "no inline style an attacker could use to cover the page (the editor sets its own, as a library does)");
	for (const e of live) {
		for (const a of [...e.attributes]) {
			assert.doesNotMatch(a.name, /^on/i, `${e.tagName} ${a.name}`);
			if (["href", "src", "action", "formaction", "xlink:href"].includes(a.name)) assert.doesNotMatch(a.value, /^\s*(javascript|data|vbscript):/i, `${e.tagName} ${a.name}=${a.value}`);
		}
	}
}

function hostile() {
	const hero = makeHero({ origin: true });
	writeDash(hero, { n: 1, start: "2020-01-06", end: "2099-12-31", title: TITLE, body: BODY, links: LINKS as never });
	commitAll(hero);
	git(hero, "push", "-q", "--no-verify", "origin", "main");
	git(hero, "fetch", "-q", "origin");
	return hero;
}
const ctx = (main: string) => ({ main, base: "/", nonce: "n", pageKey: "k", nosedive: nosediveWith(core) });

test("read-only (off the trunk): a hostile title, body, link note and link target render as inert text", async () => {
	const hero = hostile();
	try {
		git(hero, "switch", "-q", "-c", "feature");
		const v = view(ctx(hero), null);
		assert.equal(v.mode, "off");
		assert.equal(v.doc?.title, TITLE);
		const { doc, w, dom } = await render(v);
		assertInert(doc, w);
		assert.ok(doc.querySelector("#top")!.textContent!.includes(TITLE), "the title is shown as text, tags and all");
		assert.ok(doc.querySelector(".md")!.textContent!.includes("Plan"));
		// The https link is a link that can't take the page anywhere with a handler; the javascript: one is text only.
		const links = [...doc.querySelectorAll(".links a")].map((a) => a.getAttribute("href"));
		for (const h of links) assert.match(h!, /^https:\/\//);
		assert.ok(doc.querySelector(".links")!.textContent!.includes("javascript:window.__pwned=10"));
		for (const a of doc.querySelectorAll(".md a[href]")) assert.match(a.getAttribute("href")!, /^(https:\/\/|#)/);
		dom.window.close();
	} finally {
		dropHero(hero);
	}
});

test("the editor (on the trunk): a hostile title and link note go in inputs as text, and the body in the editor stays inert", async () => {
	const hero = hostile();
	try {
		const v = view(ctx(hero), id(1));
		assert.equal(v.mode, "trunk");
		const { doc, w, dom } = await render(v);
		assertInert(doc, w);
		assert.equal((doc.getElementById("f-title") as HTMLInputElement).placeholder, TITLE, "set as an attribute value, never parsed");
		const notes = [...doc.querySelectorAll("input[aria-label=Note]")].map((i) => (i as HTMLInputElement).value);
		assert.ok(notes.includes(NOTE));
		const targets = [...doc.querySelectorAll("input[aria-label='Link target path or URL']")].map((i) => (i as HTMLInputElement).value);
		assert.ok(targets.includes("https://example.com/a\"><img src=x onerror=1>"));
		assert.equal(doc.querySelectorAll(".ProseMirror script, .ProseMirror iframe").length, 0);
		// ProseMirror's own hack images (class ProseMirror-separator) are the only ones; the hostile img is none of them.
		assert.deepEqual([...doc.querySelectorAll(".ProseMirror img")].filter((i) => !i.classList.contains("ProseMirror-separator") && !i.classList.contains("ProseMirror-trailingBreak")).map((i) => i.outerHTML), []);
		// The sidebar names it by its title: text, not markup.
		assert.ok(doc.querySelector("aside")!.textContent!.includes(TITLE));
		dom.window.close();
	} finally {
		dropHero(hero);
	}
});
