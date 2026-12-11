import assert from "node:assert/strict";
import { test } from "node:test";
import { fromPage, guard, isWrite, pageKeyOk, sameOrigin, securityHeaders } from "./guard.ts";

const opts = { token: "t".repeat(32), pageKey: "k".repeat(32), cookie: "dash_t_1", tokenHeader: "x-dash-token" };
const req = (method: string, url: string, headers: Record<string, string>) => ({ method, url, headers: { host: "localhost:1", ...headers } });
const page = { origin: "http://localhost:1", "sec-fetch-site": "same-origin", "sec-fetch-mode": "cors" };

test("the guard: loopback only, same origin, the token on every request, the page key on every write", () => {
	assert.equal(sameOrigin(req("GET", "/", { host: "attacker.example" })), false);
	assert.equal(sameOrigin(req("GET", "/", { "sec-fetch-site": "cross-site" })), false);
	assert.equal(sameOrigin(req("GET", "/", { "sec-fetch-site": "cross-site" }), true), true, "opening the link from elsewhere");
	assert.deepEqual(guard(req("GET", "/api/view", {}), opts), { ok: false, status: 401, why: "this needs the page's token: open the link dash:serve or dash:status prints" });
	assert.equal(guard(req("GET", "/api/view", { cookie: `dash_t_1=${opts.token}` }), opts).ok, true);
	assert.equal(guard(req("GET", "/api/view", { "x-dash-token": opts.token }), opts).ok, true);
	const traded = guard(req("GET", `/?t=${opts.token}&id=x`, {}), opts);
	assert.equal(traded.ok, false);
	assert.equal(!traded.ok && traded.status, 302);
	assert.equal(!traded.ok && traded.headers?.location, "/?id=x");
	// Writes: the token alone isn't enough.
	assert.equal(isWrite("POST"), true);
	assert.equal(isWrite("HEAD"), false);
	const w = (h: Record<string, string>) => guard(req("POST", "/api/save", { "x-dash-token": opts.token, ...h }), opts);
	assert.equal(w({}).ok, false);
	assert.equal(w({ "x-page-key": opts.pageKey }).ok, false, "a curl with the key but no page fetch metadata");
	assert.equal(w({ ...page, "x-page-key": "wrong" }).ok, false);
	assert.equal(w({ ...page, "x-page-key": opts.pageKey }).ok, true);
	assert.equal(fromPage(req("POST", "/", page)), true);
	assert.equal(pageKeyOk(req("POST", "/", { ...page, "x-page-key": opts.pageKey }), opts.pageKey), true);
});

test("the headers: a nonce'd script-src, frames from the same origin only, connect-src 'self', no forms, nothing else loaded", () => {
	const h = securityHeaders("abc");
	assert.equal(h["content-security-policy"], "default-src 'none'; script-src 'nonce-abc'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; frame-src 'none'; object-src 'none'; frame-ancestors 'self'; base-uri 'none'; form-action 'none'");
	assert.equal(h["x-frame-options"], "SAMEORIGIN");
	assert.equal(h["x-content-type-options"], "nosniff");
	assert.equal(h["referrer-policy"], "no-referrer");
});
