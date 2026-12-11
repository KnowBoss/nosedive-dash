import { randomBytes, timingSafeEqual } from "node:crypto";
import type { IncomingMessage } from "node:http";

// The one guard module for a page that turns a browser click into a commit: dash's standalone `dash:serve` uses it, and
// brij's `/dash` mount (the `dash:brij-mount` contract, version 1) imports it from the installed cape revision, at
// `lib/dash/guard.ts`, so the two can't drift. It imports node built-ins only, so it loads without brij or katy worn.
//
// - the token on every request: `?t=<token>` in the link, traded once for an HttpOnly cookie, or a token header;
// - a loopback Host (no DNS rebinding), an Origin (when sent) of that same host, no cross-site fetch;
// - the page key on every write (any method but GET and HEAD): a same-origin fetch from the page carrying the key its
//   HTML holds. It is a guard against a browser doing what the pilot didn't mean (CSRF from another site) and against
//   DNS rebinding, together with the Origin and fetch-metadata checks. It is NOT a defence against local malware: anyone
//   who holds the token can read the key from the page and send the headers a browser would. The token is per start.
// - a strict CSP with a nonce, `frame-ancestors 'self'` and `X-Frame-Options: SAMEORIGIN` (only the same origin, brij's
//   own when mounted, may frame it), `connect-src 'self'`, `form-action 'none'`, nothing from a CDN.

/** The header the page sends its key in, on every write. */
export const PAGE_KEY_HEADER = "x-page-key";

export const newKey = () => randomBytes(24).toString("base64url");
export const newNonce = () => randomBytes(16).toString("base64");

/** Constant-time string equality. */
export const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** Whether a method writes: anything but GET and HEAD. */
export const isWrite = (method: string | undefined) => !["GET", "HEAD"].includes(String(method ?? "GET").toUpperCase());

type Req = Pick<IncomingMessage, "headers" | "method">;

const header = (req: Req, name: string) => {
	const v = req.headers[name];
	return Array.isArray(v) ? v[0] : v;
};

/**
 * Whether a request may reach the page at all: a loopback Host, an Origin (when sent) naming that same host, and, but for
 * a top-level navigation (opening the link), no cross-site fetch.
 */
export function sameOrigin(req: Req, navigation = false): boolean {
	const host = header(req, "host") ?? "";
	const hostname = host.replace(/:\d+$/, "").toLowerCase();
	if (!["localhost", "127.0.0.1", "[::1]"].includes(hostname)) return false;
	const origin = header(req, "origin");
	if (origin !== undefined && origin !== `http://${host}`) return false;
	const site = header(req, "sec-fetch-site");
	return navigation || site === undefined || site === "same-origin" || site === "none";
}

/** Whether a request is the page's own fetch in a browser: same-origin, with an Origin naming this host. */
export function fromPage(req: Req): boolean {
	const host = header(req, "host") ?? "";
	return header(req, "origin") === `http://${host}` && header(req, "sec-fetch-site") === "same-origin" && ["cors", "same-origin"].includes(String(header(req, "sec-fetch-mode") ?? ""));
}

/** Whether a write carries the page key from the page itself. */
export function pageKeyOk(req: Req, key: string): boolean {
	const given = String(header(req, PAGE_KEY_HEADER) ?? "").slice(0, 200);
	return fromPage(req) && Boolean(given) && same(given, key);
}

export const cookieOf = (req: Req, name: string): string | null =>
	(header(req, "cookie") ?? "")
		.split(";")
		.map((c) => c.trim().split("="))
		.find(([k]) => k === name)?.[1] ?? null;

/** The headers every HTML answer carries: the CSP (its scripts this nonce's only), the frame rules, no sniffing, no referrer. */
export function securityHeaders(nonce: string): Record<string, string> {
	return {
		"content-security-policy": `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; frame-src 'none'; object-src 'none'; frame-ancestors 'self'; base-uri 'none'; form-action 'none'`,
		"x-frame-options": "SAMEORIGIN",
		"x-content-type-options": "nosniff",
		"referrer-policy": "no-referrer",
		"cache-control": "no-store",
	};
}

export type GuardOpts = {
	token: string;
	/** The page key: only the page has it, in its HTML. */
	pageKey: string;
	/** The cookie the link's token is traded for, and the header a program may send it in. */
	cookie: string;
	tokenHeader: string;
};

/** What the guard decided: let it through, trade the link's token for the cookie, or refuse. */
export type Verdict = { ok: true } | { ok: false; status: number; why: string; headers?: Record<string, string> };

/**
 * The guard on one request: the origin rules, the token (a `?t=` on a page load is traded for the cookie by a redirect
 * to the same path without it), and the page key on every write.
 */
export function guard(req: Req & { url?: string }, opts: GuardOpts): Verdict {
	const url = new URL(req.url ?? "/", "http://localhost");
	const navigation = !isWrite(req.method) && header(req, "sec-fetch-mode") === "navigate";
	if (!sameOrigin(req, navigation)) return { ok: false, status: 403, why: "requests from other origins are refused" };
	const t = url.searchParams.get("t");
	if (t !== null && !isWrite(req.method)) {
		if (!same(t, opts.token)) return { ok: false, status: 401, why: "this link's token is not this server's" };
		url.searchParams.delete("t");
		const rest = url.searchParams.toString();
		return { ok: false, status: 302, why: "token traded for a cookie", headers: { "set-cookie": `${opts.cookie}=${opts.token}; HttpOnly; SameSite=Lax; Path=/`, location: `${url.pathname}${rest ? `?${rest}` : ""}`, "cache-control": "no-store", "referrer-policy": "no-referrer" } };
	}
	const given = String(header(req, opts.tokenHeader) ?? cookieOf(req, opts.cookie) ?? "");
	if (!given || !same(given, opts.token)) return { ok: false, status: 401, why: "this needs the page's token: open the link dash:serve or dash:status prints" };
	if (isWrite(req.method) && !pageKeyOk(req, opts.pageKey)) return { ok: false, status: 403, why: "a write needs the page key: only the page itself may write" };
	return { ok: true };
}
