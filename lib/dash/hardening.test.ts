import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { route } from "./app.ts";
import { isDashServer, stopAction } from "./cli.ts";
import { pidAlive } from "./hero.ts";
import { migrate } from "./migrate.ts";
import { handle } from "./mount.ts";
import { resolveLinks } from "./links.ts";
import { newDash, saveDash } from "./save.ts";
import { currentToken, holderFile, serve } from "./server.ts";
import { findDoc } from "./store.ts";
import { call, commitAll, core, coreNosedive, dropHero, fakeNosedive, git, id, makeHero, OTHER_HERO, pageHeaders, runImpl, writeDash } from "./test-hero.ts";
import type { ServerResponse } from "node:http";

const nosedive = coreNosedive();
const POST = (path: string, body: unknown, key?: string) => ({ method: "POST", path, query: {}, body, headers: (key ? { "x-page-key": key } : {}) as Record<string, string> });
const GETREQ = (path: string) => ({ method: "GET", path, query: {}, body: null, headers: {} });

test("the token is new on every start, so an old link, or a cookie another localhost app saw, stops working", async () => {
	const hero = makeHero();
	try {
		const a = await serve({ cwd: hero, port: 0, nosedive });
		assert.equal(currentToken(hero), a.token);
		a.stop();
		await a.done;
		const b = await serve({ cwd: hero, port: 0, nosedive });
		assert.notEqual(a.token, b.token);
		assert.equal(currentToken(hero), b.token);
		assert.equal((await call(b.port, "GET", "/api/view", { "x-dash-token": a.token })).status, 401);
		assert.equal((await call(b.port, "GET", "/api/view", { "x-dash-token": b.token })).status, 200);
		b.stop();
		await b.done;
	} finally {
		dropHero(hero);
	}
});

test("route() itself requires the page key on every write, so a host that forgets its own check leaves no write open", async () => {
	const hero = makeHero();
	try {
		const made = newDash(hero, { start: "2030-01-07", end: "2030-01-11" }, { nosedive });
		const at = git(hero, "rev-parse", "HEAD");
		const ctx = { main: hero, base: "/dash/", nonce: "n", pageKey: "the-key", nosedive };
		const body = { id: made.id, hash: made.hash, title: "Changed" };
		for (const req of [POST("/api/save", body), POST("/api/save", body, "wrong"), POST("/api/refresh", {}), POST("/api/new", { start: "2030-02-01", end: "2030-02-05" })]) {
			const r = await route(req, ctx);
			assert.equal(r.status, 403, req.path);
			assert.equal(JSON.parse(String(r.body)).code, "forbidden");
		}
		assert.equal(git(hero, "rev-parse", "HEAD"), at, "nothing written");
		assert.equal((await route(GETREQ("/api/view"), ctx)).status, 200, "a read needs no key");
		assert.equal((await route(POST("/api/save", body, "the-key"), ctx)).status, 200);
		// And through the mount: brij's own check is not the only one.
		const res = { status: 0, body: "" };
		const out = { writeHead: (s: number) => void (res.status = s), end: (b?: string) => void (res.body = String(b ?? "")) } as unknown as ServerResponse;
		await handle(POST("/api/save", { id: made.id, hash: findDoc(hero, made.id)!.hash, title: "Again" }), out, { ...ctx, nosedive: core });
		assert.equal(res.status, 403);
	} finally {
		dropHero(hero);
	}
});

test("the hash is checked again right before the write: a doc changed in the gap is refused, not overwritten", () => {
	const hero = makeHero();
	try {
		const made = newDash(hero, { start: "2030-01-07", end: "2030-01-11" }, { nosedive });
		const loaded = findDoc(hero, made.id)!;
		let raced = false;
		assert.throws(
			() =>
				saveDash(hero, { id: made.id, hash: loaded.hash, body: "# Mine\n" }, {
					nosedive,
					// Another crud lands after the checks and before dash's write.
					beforeWrite: () => {
						raced = true;
						assert.equal(nosedive(hero, ["crud", made.id, "--section", "Notes", "-"], "Theirs.\n").code, 0);
					},
				}),
			(e: any) => e.code === "conflict" && e.status === 409 && /Theirs\./.test(e.details.doc.body),
		);
		assert.equal(raced, true);
		const text = readFileSync(join(hero, "kb", `${made.id}.md`), "utf8");
		assert.match(text, /Theirs\./);
		assert.doesNotMatch(text, /# Mine/);
		assert.equal(git(hero, "log", "-1", "--format=%s"), "crud: section");
		assert.equal(git(hero, "status", "--porcelain"), "");
	} finally {
		dropHero(hero);
	}
});

const LEGACY_KIND = "01a30000-0000-7000-8000-0000000000aa";
function legacyHero() {
	const hero = makeHero({ heroId: OTHER_HERO });
	writeFileSync(join(hero, ".nosedive", "kinds", `${LEGACY_KIND}.md`), `---\nkind: kind\nid: ${LEGACY_KIND}\nname: dash\ngist: "Weeks"\nmeta:\n  schema:\n    type: object\n---\n\n# Dash\n`);
	writeDash(hero, { n: 34, start: "", end: "", name: "dash.2030-w02", legacy: { "week-of": "2030-01-07" } });
	commitAll(hero, "legacy");
	return hero;
}

test("dash:migrate refuses off the trunk and on a detached HEAD, as a save does, and writes nothing", () => {
	const hero = legacyHero();
	try {
		const fake = fakeNosedive();
		git(hero, "switch", "-q", "-c", "feature");
		assert.throws(() => migrate(hero, { nosedive: fake.run }), (e: any) => e.code === "off-trunk" && /on feature, not main/.test(e.message) && /nothing migrated/.test(e.message));
		git(hero, "switch", "-q", "--detach", "main");
		assert.throws(() => migrate(hero, { nosedive: fake.run }), (e: any) => e.code === "off-trunk" && /detached HEAD/.test(e.message));
		assert.deepEqual(fake.calls.filter((c) => c.args[0] === "crud"), []);
		// A dry run only plans, so it still answers off the trunk.
		assert.equal(migrate(hero, { nosedive: fake.run }, { dryRun: true }).moved.length, 1);
	} finally {
		dropHero(hero);
	}
});

test("a refused drop says the docs moved and how to recover; running it again only drops the kind", () => {
	const hero = legacyHero();
	try {
		const refuse = fakeNosedive((a) => (a[1] === "--drop" ? { code: 1, out: "", err: "nosedive: refused\n" } : undefined));
		assert.throws(() => migrate(hero, { nosedive: refuse.run }), (e: any) => e.code === "drop-refused" && /Run dash:migrate again/.test(e.message) && /run dash:migrate again/.test(e.details.recovery));
		// The docs are the cape's now (as the batch left them): nothing is left to re-kind, so a second run just drops.
		writeDash(hero, { n: 34, start: "2030-01-07", end: "2030-01-11", name: "dash.2030-w02", owner: "01a262d1-fc8d-7989-a62e-3c0e107d3717" });
		commitAll(hero, "as migrated");
		const again = fakeNosedive();
		const r = migrate(hero, { nosedive: again.run });
		assert.deepEqual([r.moved.length, r.dropped], [0, true]);
		assert.deepEqual(again.calls.filter((c) => c.args[0] === "crud").map((c) => c.args.slice(1, 2)), [["--drop"]]);
	} finally {
		dropHero(hero);
	}
});

test("requests that fail the guard don't keep the page alive: strangers poking the port don't reset the idle timer", async () => {
	const hero = makeHero();
	try {
		const s = await serve({ cwd: hero, port: 0, nosedive, idleMs: 1200 });
		const started = Date.now();
		const poke = setInterval(() => void call(s.port, "GET", "/api/view").catch(() => undefined), 200);
		try {
			assert.equal(await s.done, "idle");
		} finally {
			clearInterval(poke);
		}
		assert.ok(Date.now() - started < 3500);
	} finally {
		dropHero(hero);
	}
});

test("dash:stop signals only a dash server: a record whose pid is something else is removed, and that process left alone", async () => {
	const hero = makeHero();
	const other = spawn("sleep", ["30"], { stdio: "ignore" });
	try {
		assert.equal(isDashServer(other.pid!), false);
		mkdirSync(dirname(holderFile(hero)), { recursive: true });
		writeFileSync(holderFile(hero), JSON.stringify({ pid: other.pid, port: 48999, since: "2030-01-07T00:00:00Z" }));
		const r = (await runImpl(stopAction, hero)).json;
		assert.deepEqual([r.ok, r.stopped, r.stale], [true, false, other.pid]);
		assert.match(r.why, /not a dash server/);
		assert.equal(pidAlive(other.pid!), true, "left alone");
	} finally {
		other.kill();
		dropHero(hero);
	}
});

test("links: a list of objects with text fields, or a clean 400; no symlink is followed", async () => {
	const hero = makeHero();
	try {
		const made = newDash(hero, { start: "2030-01-07", end: "2030-01-11" }, { nosedive });
		const doc = findDoc(hero, made.id)!;
		const fake = fakeNosedive();
		for (const links of [null, [null], ["kb/x.md"], [{ target: 5, rel: "tier-1" }], [{ target: "kb/x.md", rel: "tier-1", note: 5 }], "nope"]) {
			assert.throws(() => saveDash(hero, { id: made.id, hash: doc.hash, links: links as never }, { nosedive: fake.run }), (e: any) => e.code === "invalid" && e.status === 400, JSON.stringify(links));
		}
		const r = await route(POST("/api/save", { id: made.id, hash: doc.hash, links: [null] }, "k"), { main: hero, base: "/", nonce: "n", pageKey: "k", nosedive });
		assert.equal(r.status, 400);
		assert.deepEqual(fake.calls.filter((c) => c.args[0] === "crud"), []);
		// A symlink to a file outside the hero is no link target, and a link to one shows as not found.
		const outside = join(dirname(hero), "outside.md");
		writeFileSync(outside, "---\nkind: memo\nid: x\nname: secret\ngist: g\n---\n\n# Outside\n");
		symlinkSync(outside, join(hero, "kb", "evil.md"));
		mkdirSync(join(dirname(hero), "elsewhere"));
		writeFileSync(join(dirname(hero), "elsewhere", "doc.md"), "# Elsewhere\n");
		symlinkSync(join(dirname(hero), "elsewhere"), join(hero, "kb", "dir"));
		commitAll(hero, "links");
		for (const target of ["kb/evil.md", "kb/dir/doc.md"]) {
			assert.throws(() => saveDash(hero, { id: made.id, hash: doc.hash, links: [{ target, rel: "tier-1" }] }, { nosedive: fake.run }), (e: any) => e.code === "invalid" && /symlinks aren't followed/.test(e.message), target);
		}
		const shown = resolveLinks(hero, [{ target: "kb/evil.md", rel: "tier-1" }], { ref: null })[0]!;
		assert.deepEqual([shown.found, shown.title], [false, "kb/evil.md"]);
	} finally {
		dropHero(hero);
	}
});

void id;
