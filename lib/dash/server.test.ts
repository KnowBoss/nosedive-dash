import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { securityHeaders } from "./guard.ts";
import { CLIENT } from "./page.ts";
import { newDash } from "./save.ts";
import { holderFile, readHolder, serve, stoppedFile } from "./server.ts";
import { call, commitAll, coreNosedive, dropHero, git, keyOf, makeHero, pageHeaders, runImpl, writeDash } from "./test-hero.ts";
import { fetchFile } from "./trunk.ts";
import { ia6fddf778408596d807467d534ef46c1 as status } from "../../src/ia6fddf778408596d807467d534ef46c1.ts";

const nosedive = coreNosedive();

async function withServer(fn: (s: Awaited<ReturnType<typeof serve>>, hero: string) => Promise<void>, setup?: (hero: string) => void) {
	const hero = makeHero({ origin: true });
	setup?.(hero);
	const s = await serve({ cwd: hero, port: 0, nosedive });
	try {
		await fn(s, hero);
	} finally {
		s.stop("test over");
		await s.done;
		dropHero(hero);
	}
}

async function openPage(port: number, token: string) {
	const page = await call(port, "GET", "/", { "x-dash-token": token });
	assert.equal(page.status, 200);
	return { page, key: keyOf(page.body) };
}

test("the token on every request: none is refused, the link's is traded for an HttpOnly cookie, the cookie opens the page", async () => {
	await withServer(async (s) => {
		assert.equal((await call(s.port, "GET", "/")).status, 401);
		assert.equal((await call(s.port, "GET", "/api/view")).status, 401);
		assert.equal((await call(s.port, "GET", "/?t=wrong-token-wrong-token")).status, 401);
		const traded = await call(s.port, "GET", `/?t=${s.token}`, { "sec-fetch-mode": "navigate", "sec-fetch-site": "none" });
		assert.equal(traded.status, 302);
		assert.equal(traded.headers.location, "/");
		assert.match(String(traded.headers["set-cookie"]), new RegExp(`^dash_t_${s.port}=${s.token}; HttpOnly; SameSite=Lax; Path=/$`));
		const page = await call(s.port, "GET", "/", { cookie: `dash_t_${s.port}=${s.token}` });
		assert.equal(page.status, 200);
		assert.doesNotMatch(page.body, new RegExp(s.token), "the page never shows the token");
		assert.equal((await call(s.port, "GET", "/", { host: "evil.example:80", "x-dash-token": s.token })).status, 403, "no DNS rebinding");
		assert.equal((await call(s.port, "GET", "/api/view", { origin: "http://evil.example", "x-dash-token": s.token })).status, 403);
	});
});

test("the CSP and frame headers come from the shared guard module, with the page's scripts under its nonce, none from a CDN", async () => {
	await withServer(async (s) => {
		const { page } = await openPage(s.port, s.token);
		const csp = String(page.headers["content-security-policy"]);
		const nonce = /'nonce-([^']+)'/.exec(csp)![1]!;
		for (const [k, v] of Object.entries(securityHeaders(nonce))) assert.equal(page.headers[k], v, k);
		assert.match(csp, /frame-ancestors 'self'/);
		assert.match(csp, /connect-src 'self'/);
		assert.match(csp, /form-action 'none'/);
		assert.match(csp, /script-src 'nonce-[^']+';/);
		assert.equal(page.headers["x-frame-options"], "SAMEORIGIN");
		const scripts = [...page.body.matchAll(/<script\b([^>]*)>/g)].map((m) => m[1]!);
		for (const attrs of scripts.filter((a) => !/type="application\/json"/.test(a))) assert.match(attrs, new RegExp(`nonce="${nonce.replace(/[+/=]/g, "\\$&")}"`));
		const srcs = scripts.map((a) => /src="([^"]+)"/.exec(a)?.[1]).filter(Boolean);
		assert.deepEqual(srcs, ["/vendor/marked.js", "/vendor/purify.js", "/vendor/dash-editor.js"]);
		for (const src of srcs) {
			const js = await call(s.port, "GET", src!, { "x-dash-token": s.token });
			assert.equal(js.status, 200, src!);
			assert.match(String(js.headers["content-type"]), /javascript/);
		}
		assert.equal((await call(s.port, "GET", "/vendor/other.js", { "x-dash-token": s.token })).status, 404);
	});
});

test("a write without the page key is refused: the key stops a browser doing what the pilot didn't mean (a guard against CSRF and DNS rebinding, not against local malware)", async () => {
	await withServer(async (s, hero) => {
		const made = newDash(hero, { start: "2030-01-07", end: "2030-01-11" }, { nosedive });
		const { key } = await openPage(s.port, s.token);
		const before = git(hero, "rev-parse", "HEAD");
		const body = { id: made.id, hash: made.hash, body: "# Changed\n" };
		const curl = await call(s.port, "POST", "/api/save", { "x-dash-token": s.token, "x-page-key": key }, body);
		assert.equal(curl.status, 403, "no Origin and fetch metadata: not the page");
		const wrong = await call(s.port, "POST", "/api/save", pageHeaders(s.port, s.token, "not-the-key"), body);
		assert.equal(wrong.status, 403);
		const none = await call(s.port, "POST", "/api/refresh", pageHeaders(s.port, s.token), {});
		assert.equal(none.status, 403);
		assert.match(JSON.parse(none.body).error, /page key/);
		assert.equal(git(hero, "rev-parse", "HEAD"), before);
		const ok = await call(s.port, "POST", "/api/save", pageHeaders(s.port, s.token, key), body);
		assert.equal(ok.status, 200, ok.body);
		const r = JSON.parse(ok.body);
		assert.equal(r.saved.saved, true);
		assert.equal(r.saved.commit, git(hero, "rev-parse", "HEAD"));
		const conflict = await call(s.port, "POST", "/api/save", pageHeaders(s.port, s.token, key), body);
		assert.equal(conflict.status, 409);
		assert.equal(JSON.parse(conflict.body).code, "conflict");
		assert.match(JSON.parse(conflict.body).details.doc.body, /# Changed/);
	});
});

test("the trunk is fetched only when the page loads and on Refresh, never by a view or a timer; off the trunk the trunk's version is read, the branch named", async () => {
	await withServer(
		async (s, hero) => {
			const { key } = await openPage(s.port, s.token);
			// The page's script has no timer: it fetches on load and on Refresh.
			assert.doesNotMatch(CLIENT, /setInterval|setTimeout|requestAnimationFrame/);
			assert.match(CLIENT, /load\(null, true\);\s*\}\)\(\);\s*$/);
			git(hero, "switch", "-q", "-c", "feature");
			const first = JSON.parse((await call(s.port, "POST", "/api/refresh", pageHeaders(s.port, s.token, key), {})).body);
			assert.equal(first.mode, "off");
			assert.equal(first.checkout.branch, "feature");
			assert.equal(first.checkout.trunk, "main");
			assert.equal(first.doc.title, "Trunk week");
			assert.equal(first.picker.length, 0);
			const fetchedAt = JSON.parse(readFileSync(fetchFile(hero), "utf8")).fetchedAt;
			assert.equal(first.from.fetchedAt, fetchedAt);
			// Someone pushes a new version of the trunk's dash.
			const other = join(hero, "..", "other");
			git(join(hero, ".."), "clone", "-q", join(hero, "..", "origin.git"), other);
			git(other, "config", "user.email", "o@example.com");
			git(other, "config", "user.name", "O");
			writeDash(other, { n: 1, start: "2020-01-06", end: "2099-12-31", title: "Trunk week, revised" });
			const pushed = commitAll(other, "revised");
			git(other, "push", "-q", "--no-verify", "origin", "main");
			const viewed = JSON.parse((await call(s.port, "GET", "/api/view", { "x-dash-token": s.token })).body);
			assert.equal(viewed.doc.title, "Trunk week", "a view reads the trunk as last fetched");
			assert.equal(JSON.parse(readFileSync(fetchFile(hero), "utf8")).fetchedAt, fetchedAt, "a view doesn't fetch");
			const refreshed = JSON.parse((await call(s.port, "POST", "/api/refresh", pageHeaders(s.port, s.token, key), {})).body);
			assert.equal(refreshed.doc.title, "Trunk week, revised");
			assert.equal(refreshed.from.commit, pushed);
			// Writes are refused off the trunk.
			const save = await call(s.port, "POST", "/api/save", pageHeaders(s.port, s.token, key), { id: refreshed.doc.id, hash: refreshed.doc.hash, body: "# x\n" });
			assert.equal(save.status, 409);
			assert.equal(JSON.parse(save.body).code, "off-trunk");
		},
		(hero) => {
			writeDash(hero, { n: 1, start: "2020-01-06", end: "2099-12-31", title: "Trunk week" });
			commitAll(hero);
			git(hero, "push", "-q", "--no-verify", "origin", "main");
		},
	);
});

test("dash:serve stops itself when idle, clears its record, and dash:status says it stopped idle", async () => {
	const hero = makeHero();
	try {
		const s = await serve({ cwd: hero, port: 0, nosedive, idleMs: 300 });
		assert.equal(readHolder(hero)?.pid, process.pid);
		assert.equal((await runImpl(status, hero)).json.running, true);
		const why = await s.done;
		assert.equal(why, "idle");
		assert.equal(existsSync(holderFile(hero)), false);
		assert.equal(JSON.parse(readFileSync(stoppedFile(hero), "utf8")).why, "idle");
		const st = (await runImpl(status, hero)).json;
		assert.deepEqual([st.running, st.stopped.why], [false, "idle"]);
	} finally {
		dropHero(hero);
	}
});

test("requests keep it alive: idle counts from the last request", async () => {
	const hero = makeHero();
	try {
		// A margin a loaded machine can't eat: requests every 400 ms against 2 s of idle allowed.
		const s = await serve({ cwd: hero, port: 0, nosedive, idleMs: 2000 });
		const started = Date.now();
		for (let i = 0; i < 7; i++) {
			await new Promise((r) => setTimeout(r, 400));
			assert.equal((await call(s.port, "GET", "/api/view", { "x-dash-token": s.token })).status, 200);
		}
		assert.equal(readHolder(hero)?.port, s.port, "still running after more than the idle time of requests");
		assert.equal(await s.done, "idle");
		assert.ok(Date.now() - started >= 4500);
	} finally {
		dropHero(hero);
	}
});
