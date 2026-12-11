import { createHash, randomBytes } from "node:crypto";
import { chmodSync, mkdirSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { type AppReq, route } from "./app.ts";
import { guard, isWrite, newKey, newNonce, PAGE_KEY_HEADER, securityHeaders } from "./guard.ts";
import { DashError, dashDir, git, mainCheckout, pidAlive, readText } from "./hero.ts";
import type { Nosedive } from "./nosedive.ts";

// `dash:serve`'s server: the page on 127.0.0.1, on the hero's fixed port, behind the hero's token and the shared guard.
// No brij, no katy needed. It stops itself when idle: no request for 30 minutes, it exits, clears its record and leaves
// `stopped.json` saying so, for `dash:status`.

export type Holder = { pid: number; port: number; since: string };
export const holderFile = (main: string) => join(dashDir(main), "serve.json");
export const stoppedFile = (main: string) => join(dashDir(main), "stopped.json");
export const tokenFile = (main: string) => join(dashDir(main), "token");

/** Idle for this long (no request), the server stops itself. */
export const IDLE_MS = 30 * 60 * 1000;

export function readHolder(main: string): Holder | null {
	try {
		const h = JSON.parse(readText(holderFile(main)) ?? "") as Holder;
		return typeof h.pid === "number" && typeof h.port === "number" ? h : null;
	} catch {
		return null;
	}
}

export function readStopped(main: string): { why: string; at: string; idleMinutes?: number } | null {
	try {
		return JSON.parse(readText(stoppedFile(main)) ?? "");
	} catch {
		return null;
	}
}

const TOKEN = /^[A-Za-z0-9_-]{20,200}$/;
/**
 * A new token for this start, written to the hero's token file (gitignored, mode 0600) for `dash:status` to print the link.
 * It changes on every start: a cookie isn't scoped by port, so another localhost app on this machine may see it, and a
 * token that outlives the server it was made for would stay good for the next one.
 */
export function newToken(main: string): string {
	mkdirSync(dashDir(main), { recursive: true });
	const file = tokenFile(main);
	const token = randomBytes(24).toString("base64url");
	writeFileSync(file, `${token}\n`, { mode: 0o600 });
	try {
		if ((statSync(file).mode & 0o077) !== 0) chmodSync(file, 0o600);
	} catch {}
	return token;
}

/** The token the running page was started with, as its file records it. */
export const currentToken = (main: string): string | null => {
	const t = readText(tokenFile(main))?.trim() ?? "";
	return TOKEN.test(t) ? t : null;
};

/** The hero's fixed dash port: `dash.port` in `.nosedive/local/config.yaml` or `.nosedive/config.yaml`, else 48000-48999 from the hero's id. */
export function defaultPort(main: string): number {
	const config = readText(join(main, ".nosedive", "config.yaml"));
	for (const text of [readText(join(main, ".nosedive", "local", "config.yaml")), config]) {
		const m = text?.match(/^dash:[ \t]*\n(?:[ \t]+.*\n)*?[ \t]+port:[ \t]*(\d+)/m);
		if (m) return Number(m[1]);
	}
	const id = config?.match(/^id:\s*(\S+)/m)?.[1] ?? main;
	return 48000 + (parseInt(createHash("sha1").update(`dash:${id}`).digest("hex").slice(0, 6), 16) % 1000);
}

export type ServeOpts = {
	cwd: string;
	/** A port; 0 picks a free one. Default: the hero's fixed dash port. */
	port?: number;
	nosedive: Nosedive;
	/** Idle for this long, it stops (default 30 minutes). */
	idleMs?: number;
	err?: (line: string) => void;
	now?: () => Date;
};
export type Served = { url: string; token: string; port: number; main: string; pid: number; since: string; stop: (why?: string) => void; done: Promise<string> };

const ALLOWED = ["content-type", "accept", PAGE_KEY_HEADER];
/** The brij mount contract's narrowed request: no cookie, no Authorization, no token ever reaches the routes. */
export function narrow(req: IncomingMessage, body: unknown): AppReq {
	const url = new URL(req.url ?? "/", "http://localhost");
	const headers: Record<string, string> = {};
	for (const h of ALLOWED) {
		const v = req.headers[h];
		if (typeof v === "string") headers[h] = v;
	}
	const query: Record<string, string> = {};
	for (const [k, v] of url.searchParams) if (k !== "t") query[k] = v;
	return { method: String(req.method ?? "GET").toUpperCase(), path: url.pathname, query, body, headers };
}

function readBody(req: IncomingMessage, limit = 2 * 1024 * 1024): Promise<unknown> {
	return new Promise((done, fail) => {
		let size = 0;
		const chunks: Buffer[] = [];
		req.on("data", (c: Buffer) => {
			size += c.length;
			if (size > limit) {
				fail(new DashError("dash: the request is too big", "too-big", 413));
				req.destroy();
			} else chunks.push(c);
		});
		req.on("end", () => {
			const text = Buffer.concat(chunks).toString("utf8");
			if (!text.trim()) return done(null);
			try {
				done(JSON.parse(text));
			} catch {
				fail(new DashError("dash: the request body isn't JSON", "invalid", 400));
			}
		});
		req.on("error", fail);
	});
}

/** Starts dash's server for the hero `cwd` is in: refuses when another live one holds it, records itself, serves. */
export async function serve(opts: ServeOpts): Promise<Served> {
	const main = mainCheckout(opts.cwd);
	// Started from a linked worktree, the page says to open the main checkout to edit.
	const top = git(opts.cwd, "rev-parse", "--show-toplevel");
	const startedFrom = top.ok && top.out && top.out !== main ? top.out : null;
	const held = readHolder(main);
	if (held && held.pid !== process.pid && pidAlive(held.pid)) throw new DashError(`dash: it already runs for this hero (pid ${held.pid}, port ${held.port}); dash:stop stops it`, "taken", 409);
	const token = newToken(main);
	const pageKey = newKey();
	const since = (opts.now?.() ?? new Date()).toISOString();
	const idleMs = opts.idleMs ?? IDLE_MS;
	let port = 0;
	let last = Date.now();
	let stopping: string | null = null;
	let resolveDone!: (why: string) => void;
	const done = new Promise<string>((ok) => (resolveDone = ok));
	const cookie = () => `dash_t_${port}`;

	const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
		const nonce = newNonce();
		const sec = securityHeaders(nonce);
		const verdict = guard(req, { token, pageKey, cookie: cookie(), tokenHeader: "x-dash-token" });
		if (!verdict.ok) {
			if (verdict.status === 302) {
				res.writeHead(302, verdict.headers);
				return res.end();
			}
			const navigation = !isWrite(req.method) && req.headers["sec-fetch-mode"] === "navigate";
			if (navigation) {
				res.writeHead(verdict.status, { ...sec, "content-type": "text/html; charset=utf-8" });
				return res.end(`<!doctype html><title>Dash</title><p>Dash: ${verdict.why}.</p>`);
			}
			res.writeHead(verdict.status, { ...sec, "content-type": "application/json; charset=utf-8" });
			return res.end(JSON.stringify({ ok: false, error: verdict.why, code: verdict.status === 401 ? "token" : "forbidden", status: verdict.status }));
		}
		// Only a request that passed the guard keeps the page alive: strangers poking at the port don't.
		last = Date.now();
		let body: unknown = null;
		try {
			if (isWrite(req.method)) body = await readBody(req);
		} catch (e) {
			const d = e as DashError;
			res.writeHead(d.status ?? 400, { ...sec, "content-type": "application/json; charset=utf-8" });
			return res.end(JSON.stringify({ ok: false, error: d.message, code: d.code ?? "invalid", status: d.status ?? 400 }));
		}
		const out = await route(narrow(req, body), { main, base: "/", nonce, pageKey, nosedive: opts.nosedive, startedFrom, ...(opts.now ? { now: opts.now } : {}) });
		res.writeHead(out.status, { ...sec, ...out.headers });
		res.end(out.body);
	});

	await new Promise<void>((ok, fail) => {
		server.once("error", (e: NodeJS.ErrnoException) => fail(e.code === "EADDRINUSE" ? new DashError(`dash: port ${opts.port ?? defaultPort(main)} is taken; set another with --port <n> or dash.port in .nosedive/local/config.yaml`, "port-taken", 409) : e));
		server.listen(opts.port ?? defaultPort(main), "127.0.0.1", () => ok());
	});
	port = (server.address() as AddressInfo).port;
	mkdirSync(dashDir(main), { recursive: true });
	writeFileSync(holderFile(main), JSON.stringify({ pid: process.pid, port, since } satisfies Holder));
	try {
		unlinkSync(stoppedFile(main));
	} catch {}

	const stop = (why = "stopped") => {
		if (stopping) return;
		stopping = why;
		clearInterval(idleCheck);
		const h = readHolder(main);
		if (h?.pid === process.pid && h.port === port) {
			try {
				unlinkSync(holderFile(main));
			} catch {}
		}
		if (why === "idle") writeFileSync(stoppedFile(main), JSON.stringify({ why: "idle", at: new Date().toISOString(), idleMinutes: Math.round(idleMs / 60000) }));
		server.closeAllConnections?.();
		server.close(() => resolveDone(why));
	};
	// The idle check is the server's, not the page's: the page never polls, so a page left open lets it stop.
	const idleCheck = setInterval(() => {
		if (Date.now() - last >= idleMs) {
			opts.err?.(`dash: no request for ${Math.round(idleMs / 60000)} minutes; stopping`);
			stop("idle");
		}
	}, Math.max(10, Math.min(60_000, Math.floor(idleMs / 4))));
	idleCheck.unref?.();
	return { url: `http://localhost:${port}/?t=${token}`, token, port, main, pid: process.pid, since, stop, done };
}
