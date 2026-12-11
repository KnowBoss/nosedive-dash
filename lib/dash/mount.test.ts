import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { ServerResponse } from "node:http";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { handle, header, MOUNT } from "./mount.ts";
import { newDash } from "./save.ts";
import { commitAll, core, coreNosedive, dropHero, git, makeHero, runImpl, writeDash } from "./test-hero.ts";
import { i8b6ba2fdfa1d566c943a7fc55662ecde as brijMount } from "../../src/i8b6ba2fdfa1d566c943a7fc55662ecde.ts";

/** A response brij would hand the module: it records what the module writes. */
function fakeRes() {
	const r = { status: 0, headers: {} as Record<string, string>, body: "" };
	const res = {
		writeHead(status: number, headers: Record<string, string> = {}) {
			r.status = status;
			r.headers = headers;
			return res;
		},
		end(body?: string | Buffer) {
			r.body = body === undefined ? "" : String(body);
		},
	} as unknown as ServerResponse;
	return { res, r };
}

test("dash:brij-mount prints the mount contract, version 1, naming a module that exports handle and header", async () => {
	const out = (await runImpl(brijMount, process.cwd())).json;
	assert.deepEqual(out, { ok: true, version: 1, path: "/dash", module: "lib/dash/mount.ts", title: "Dash" });
	const mod = await import(new URL(`../../${out.module}`, import.meta.url).href);
	assert.equal(typeof mod.handle, "function");
	assert.equal(typeof mod.header, "function");
	assert.deepEqual(MOUNT, { version: 1, path: "/dash", module: "lib/dash/mount.ts", title: "Dash" });
});

test("the shared guard module loads on its own: node built-ins only, so brij imports it without anything else of dash's", () => {
	const src = readFileSync(fileURLToPath(new URL("./guard.ts", import.meta.url)), "utf8");
	const imports = [...src.matchAll(/^import .* from "([^"]+)";$/gm)].map((m) => m[1]);
	assert.deepEqual(imports, ["node:crypto", "node:http"]);
});

test("mounted, the page reads the same, under brij's base and nonce; the module sets no CSP of its own (brij does)", async () => {
	const hero = makeHero();
	try {
		writeDash(hero, { n: 1, start: "2020-01-06", end: "2099-12-31", title: "The long one" });
		commitAll(hero);
		const ctx = { main: hero, base: "/dash", nonce: "brij-nonce", pageKey: "brij-page-key", nosedive: core };
		const page = fakeRes();
		await handle({ method: "GET", path: "/", query: {}, body: null, headers: {} }, page.res, ctx);
		assert.equal(page.r.status, 200);
		assert.deepEqual(Object.keys(page.r.headers).sort(), ["cache-control", "content-type"]);
		assert.match(page.r.body, /<script nonce="brij-nonce" src="\/dash\/vendor\/dash-editor\.js"><\/script>/);
		assert.match(page.r.body, /"base":"\/dash\/"/);
		assert.match(page.r.body, /"key":"brij-page-key"/);
		const view = fakeRes();
		await handle({ method: "GET", path: "/api/view", query: {}, body: null, headers: { accept: "application/json" } }, view.res, ctx);
		const v = JSON.parse(view.r.body);
		assert.equal(v.mounted, true);
		assert.equal(v.doc.title, "The long one");
		const js = fakeRes();
		await handle({ method: "GET", path: "/vendor/dash-editor.js", query: {}, body: null, headers: {} }, js.res, ctx);
		assert.equal(js.r.status, 200);
	} finally {
		dropHero(hero);
	}
});

test("a write through the mount commits through crud (brij checked the page key), and calls back so brij refreshes its title", async () => {
	const hero = makeHero();
	try {
		const made = newDash(hero, { start: "2020-01-06", end: "2099-12-31", title: "Before" }, { nosedive: coreNosedive() });
		let saved = 0;
		const ctx = { main: hero, base: "/dash/", nonce: "n", pageKey: "k", nosedive: core, onSaved: () => void saved++ };
		const res = fakeRes();
		await handle({ method: "POST", path: "/api/save", query: {}, body: { id: made.id, hash: made.hash, title: "After" }, headers: { "content-type": "application/json", "x-page-key": "k" } }, res.res, ctx);
		assert.equal(res.r.status, 200, res.r.body);
		assert.equal(saved, 1);
		assert.equal(header({ main: hero, base: "/dash" }).centre.text, "After");
		assert.equal(git(hero, "log", "-1", "--format=%s"), "crud: meta");
	} finally {
		dropHero(hero);
	}
});

test("header(): the current dash's title linking to /dash, its dates and days left in the tooltip; a muted No dash otherwise", () => {
	const hero = makeHero();
	try {
		writeDash(hero, { n: 1, start: "2020-01-06", end: "2020-01-10", title: "Long gone" });
		commitAll(hero);
		const none = header({ main: hero, base: "/dash" });
		assert.equal(none.centre.text, "No dash");
		assert.equal(none.centre.href, "/dash/");
		assert.equal(none.centre.tone, "muted");
		assert.match(none.centre.tooltip, /The last: Long gone, ended 2020-01-10\./);
		writeDash(hero, { n: 2, start: "2020-01-13", end: "2099-12-31", title: "Now" });
		commitAll(hero);
		const now = header({ main: hero, base: "/dash" });
		assert.equal(now.centre.text, "Now");
		assert.equal(now.centre.tone, undefined);
		assert.match(now.centre.tooltip, /^Now: 2020-01-13 to 2099-12-31, \d+ days left$/);
	} finally {
		dropHero(hero);
	}
});
