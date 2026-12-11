import type { ServerResponse } from "node:http";
import { type AppReq, route } from "./app.ts";
import { currentDash } from "./current.ts";
import { pilotZone } from "./dates.ts";
import { heroDir } from "./hero.ts";
import { envLauncher, type Launcher, nosediveWith, selfLauncher } from "./nosedive.ts";

// The brij mount, contract version 1 (`dash:brij-mount`): brij serves `/dash` and everything under it in its own process,
// behind its own token, and requires the page key on every write before `handle` sees the request; it sets the CSP and
// frame headers itself, from the shared guard module (`lib/dash/guard.ts`). brij loads this module from the hero's
// installed dash revision, never a working tree.
//
// - `handle(req, res, ctx)`: `req` is narrowed (method, the path under the mount, query, the parsed body, and the
//   content-type, accept and page-key headers; no cookie, no Authorization, no token). `ctx` carries the hero's main
//   checkout, its trunk, the mount's base URL, the response's CSP nonce, the pilot's time zone and the page key.
// - `header(ctx)`: brij's header centre, `{ centre: { text, href, tooltip, tone? } }`, from `dash:current`'s pick.

export const MOUNT = { version: 1, path: "/dash", module: "lib/dash/mount.ts", title: "Dash" } as const;

export type MountReq = AppReq;
export type MountCtx = {
	main: string;
	trunk?: string;
	/** The mount's base URL (`/dash/`); a missing trailing slash is added. */
	base: string;
	nonce: string;
	/** The pilot's time zone, as brij resolved it (dash falls back to it when the pilot doc names none). */
	timeZone?: string;
	/** The page key brij checks on every write: the page sends it in `x-page-key`. */
	pageKey: string;
	/** How to run nosedive; default: the nosedive brij runs in. */
	nosedive?: Launcher;
	/** Called after a save wrote a commit, so brij refreshes its header's title. */
	onSaved?: () => void;
};

const withSlash = (b: string) => (b.endsWith("/") ? b : `${b}/`);

/** Serves one request under the mount. brij has already guarded it; this writes only the status, content type and body. */
export async function handle(req: MountReq, res: ServerResponse, ctx: MountCtx): Promise<void> {
	const runner = ctx.nosedive ?? selfLauncher() ?? envLauncher();
	const out = await route(
		{ method: String(req.method ?? "GET").toUpperCase(), path: req.path || "/", query: req.query ?? {}, body: req.body ?? null, headers: req.headers ?? {} },
		{ main: ctx.main, base: withSlash(ctx.base), nonce: ctx.nonce, pageKey: ctx.pageKey, nosedive: nosediveWith(runner), mounted: true, ...(ctx.timeZone ? { timeZone: ctx.timeZone } : {}), ...(ctx.onSaved ? { onSaved: ctx.onSaved } : {}) },
	);
	const headers: Record<string, string> = {};
	for (const [k, v] of Object.entries(out.headers)) if (["content-type", "cache-control"].includes(k)) headers[k] = v;
	res.writeHead(out.status, headers);
	res.end(out.body);
}

export type HeaderCentre = { text: string; href: string; tooltip: string; tone?: "muted" };

/**
 * brij's header centre: the current dash's title linking to the mount, its dates and days left in the tooltip, or a
 * muted "No dash" that still opens it. `ctx` names the hero (default: the hero brij runs in, from its cwd).
 */
export function header(ctx: Partial<MountCtx> = {}): { centre: HeaderCentre } {
	const main = ctx.main ?? heroDir(process.cwd());
	const href = ctx.base ? withSlash(ctx.base) : `${MOUNT.path}/`;
	// The pilot doc's zone, as dash:current reads it; brij's only when the pilot doc names none.
	const own = pilotZone(main);
	const now = currentDash(main, { zone: own.fallback && ctx.timeZone ? { zone: ctx.timeZone, pilot: null, fallback: false } : own });
	if (!now.current) {
		const last = now.last ? ` The last: ${now.last.title}, ended ${now.last.end}.` : "";
		const next = now.next ? ` Next: ${now.next.title}, from ${now.next.start}.` : "";
		return { centre: { text: "No dash", href, tooltip: `No dash holds today (${now.today}).${last}${next}`, tone: "muted" } };
	}
	const c = now.current;
	const left = c.daysLeft ?? 0;
	return { centre: { text: c.title, href, tooltip: `${c.title}: ${c.start} to ${c.end}, ${left} ${left === 1 ? "day" : "days"} left` } };
}
