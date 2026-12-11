import { readFileSync } from "node:fs";
import { brief, daysLeft, overlapping, pickDash, readDashes } from "./current.ts";
import { pilotZone, type PilotZone, todayIn } from "./dates.ts";
import type { Dash } from "./doc.ts";
import { PAGE_KEY_HEADER, same } from "./guard.ts";
import { DashError } from "./hero.ts";
import { pickerItems, resolveLinks } from "./links.ts";
import type { Nosedive } from "./nosedive.ts";
import { page } from "./page.ts";
import { vendorFile } from "./paths.ts";
import { newDash, newDefaults, type NewInput, saveDash, type SaveInput } from "./save.ts";
import { checkoutOf, fetchTrunk, readFetched, saveRefusal } from "./trunk.ts";

// The dash page's routes, the same standalone (`dash:serve`, behind the shared guard) and mounted at brij's `/dash`
// (brij's guard, the same module): only the URLs' base changes. A request reaches here already guarded and narrowed:
// method, the path under the base, the query, the parsed JSON body and a short allowlist of headers; never a cookie,
// an Authorization header or a token.

/** A request as the page's routes see it (the brij mount contract's narrowed `req`). */
export type AppReq = { method: string; path: string; query: Record<string, string>; body: unknown; headers: Record<string, string> };
export type AppRes = { status: number; headers: Record<string, string>; body: string | Buffer };

export type AppCtx = {
	/** The hero's main checkout. */
	main: string;
	/** The page's base URL, ending in `/`: `/` standalone, `/dash/` mounted. */
	base: string;
	/** This response's CSP nonce. */
	nonce: string;
	/** The page key the page sends on every write. */
	pageKey: string;
	/** How to run nosedive (crud, katy:presence). */
	nosedive: Nosedive;
	/** The pilot's time zone, when the caller has it already (brij's ctx). */
	timeZone?: string;
	/** The checkout the server was started from, when it isn't the main checkout (a worktree). */
	startedFrom?: string | null;
	/** Whether the page runs inside brij's left frame. */
	mounted?: boolean;
	now?: () => Date;
	/** Called when a save or a new dash wrote a commit (brij refreshes its header's title). */
	onSaved?: () => void;
};

const json = (status: number, v: unknown): AppRes => ({ status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }, body: JSON.stringify(v) });
const fail = (e: unknown): AppRes => {
	const d = e as Partial<DashError> & Error;
	const status = typeof d.status === "number" ? d.status : 500;
	return json(status, { ok: false, error: d.message ?? String(e), code: typeof d.code === "string" ? d.code : "failed", status, ...(d.details ? { details: d.details } : {}) });
};

const bodyOf = (body: string) => body.replace(/^(?:[ \t]*\r?\n)+/, "");

function zoneOf(ctx: AppCtx): PilotZone {
	const z = pilotZone(ctx.main);
	if (ctx.timeZone && z.fallback) return { zone: ctx.timeZone, pilot: null, fallback: false };
	return z;
}

/** What the page shows: the checkout's mode, the dashes as read, the one open, and on the trunk what editing needs. */
export function view(ctx: AppCtx, want: string | null) {
	const c = checkoutOf(ctx.main);
	const timezone = zoneOf(ctx);
	const today = todayIn(timezone.zone, ctx.now?.());
	const { dashes, from } = readDashes(ctx.main, c);
	const p = pickDash(dashes, today);
	const fetched = readFetched(ctx.main);
	const status = (d: Dash) => (d.end < today ? "past" : d.start > today ? "planned" : "current");
	const open = c.onTrunk ? (dashes.find((d) => d.id === want) ?? p.current ?? p.next ?? p.last) : p.current;
	const source = c.onTrunk ? { ref: null } : { ref: from?.commit ?? "HEAD" };
	const doc = open && {
		id: open.id,
		path: open.path,
		name: open.name,
		title: open.title,
		metaTitle: open.metaTitle,
		start: open.start,
		end: open.end,
		previous: open.previous,
		efforts: open.efforts,
		links: resolveLinks(ctx.main, open.links, source),
		body: bodyOf(open.body),
		hash: open.hash,
		status: status(open),
		...(status(open) === "current" ? { daysLeft: daysLeft(open, today) } : {}),
		overlaps: overlapping(dashes, open).map((o) => brief(o)),
	};
	const refusal = c.onTrunk ? saveRefusal(c) : null;
	return {
		ok: true,
		mode: c.onTrunk ? "trunk" : "off",
		checkout: { main: c.main, branch: c.branch, trunk: c.trunk, remote: c.remote, inProgress: c.inProgress, startedFrom: ctx.startedFrom ?? null },
		mounted: Boolean(ctx.mounted),
		timezone,
		today,
		from,
		fetch: fetched ? { ok: fetched.ok, ...(fetched.error ? { error: fetched.error } : {}) } : null,
		current: p.current ? brief(p.current, today) : null,
		last: p.last ? brief(p.last) : null,
		next: p.next ? brief(p.next) : null,
		dashes: c.onTrunk ? dashes.map((d) => ({ ...brief(d), status: status(d) })).reverse() : [],
		doc,
		saving: refusal,
		picker: c.onTrunk ? pickerItems(ctx.main) : [],
		newDefaults: c.onTrunk ? (({ start, end }) => ({ start, end }))(newDefaults(dashes, today)) : null,
	};
}

const isObj = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === "object" && !Array.isArray(v);

/** Routes one guarded, narrowed request. */
export async function route(req: AppReq, ctx: AppCtx): Promise<AppRes> {
	const path = req.path.replace(/^\/+/, "/");
	try {
		// Every write needs the page key, here too: a host that forgets its own check (brij's mount) leaves no write open.
		if (req.method !== "GET" && req.method !== "HEAD") {
			const given = String(req.headers?.[PAGE_KEY_HEADER] ?? "").slice(0, 200);
			if (!given || !ctx.pageKey || !same(given, ctx.pageKey)) throw new DashError("dash: a write needs the page key: only the page itself may write", "forbidden", 403);
		}
		if (req.method === "GET" && (path === "/" || path === "")) {
			return { status: 200, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" }, body: page({ base: ctx.base, nonce: ctx.nonce, pageKey: ctx.pageKey, mounted: Boolean(ctx.mounted) }) };
		}
		const vendor = /^\/vendor\/([\w.-]+\.js)$/.exec(path);
		if (req.method === "GET" && vendor) {
			const file = vendorFile(ctx.main, vendor[1]!);
			if (!file) return json(404, { ok: false, error: `no vendor script ${vendor[1]}: install the cape's npm packages (npm ci)`, code: "not-found", status: 404 });
			return { status: 200, headers: { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-cache", "x-content-type-options": "nosniff" }, body: readFileSync(file) };
		}
		if (req.method === "GET" && path === "/api/view") return json(200, view(ctx, req.query.id ?? null));
		if (req.method === "POST" && path === "/api/refresh") {
			// Fetch on load and on Refresh only: the page has no timer.
			fetchTrunk(ctx.main, ctx.now);
			return json(200, view(ctx, isObj(req.body) && typeof req.body.id === "string" ? req.body.id : null));
		}
		if (req.method === "POST" && path === "/api/save") {
			if (!isObj(req.body)) throw new DashError("dash: a save sends a JSON object", "invalid", 400);
			const saved = saveDash(ctx.main, req.body as unknown as SaveInput, { nosedive: ctx.nosedive });
			if (saved.saved) ctx.onSaved?.();
			return json(200, { ...view(ctx, saved.id), saved });
		}
		if (req.method === "POST" && path === "/api/new") {
			if (!isObj(req.body)) throw new DashError("dash: New dash sends a JSON object", "invalid", 400);
			const b = req.body;
			const saved = newDash(ctx.main, { start: String(b.start ?? ""), end: String(b.end ?? ""), ...(typeof b.title === "string" ? { title: b.title } : {}) } as NewInput, { nosedive: ctx.nosedive });
			ctx.onSaved?.();
			return json(200, { ...view(ctx, saved.id), saved });
		}
		return json(404, { ok: false, error: `no route ${req.method} ${path}`, code: "not-found", status: 404 });
	} catch (e) {
		return fail(e);
	}
}
