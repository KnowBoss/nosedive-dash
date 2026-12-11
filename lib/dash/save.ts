import { mkdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { stringify } from "yaml";
import { overlapping } from "./current.ts";
import { addDays, daysBetween, isIsoDate } from "./dates.ts";
import { type Dash, dashProblems, DASH_CAPE_ID, isDash, type Link, linkTargetProblem, TIERS, toDash } from "./doc.ts";
import { DashError, dashDir, git, plainFile } from "./hero.ts";
import { katyPresence, type Nosedive } from "./nosedive.ts";
import { findDoc, heroConfig, listDashes, primaryDir } from "./store.ts";
import { checkoutOf, saveRefusal } from "./trunk.ts";

// v1 saves commit locally only: every write goes through nosedive core (`crud --batch` for an edit, `crud dash:dash` for
// a new dash), which commits on the main checkout's trunk branch, so the kind's schema and its dates gate run. Nothing is
// pushed. A save fails closed: refused, with the reason and nothing written, when katy's presence is stop, the main
// checkout is off the trunk, dirty or mid-operation, or the doc changed on disk since the page loaded it.

/** What the page sends: the doc, the hash it loaded, and what it edits. A field left out is kept as it is. */
export type SaveInput = {
	id: string;
	hash: string;
	body?: string;
	title?: string | null;
	start?: string;
	end?: string;
	efforts?: Record<string, string>;
	links?: Link[];
};

export type SaveDeps = {
	nosedive: Nosedive;
	/** Called after a save's checks and just before its write: tests use it to change the doc in that gap. */
	beforeWrite?: () => void;
};

const lockDir = (main: string) => join(dashDir(main), "write.lock");

/**
 * Runs `fn` holding dash's write lock for the hero (a folder made atomically in `.nosedive/local/dash/`), so two dash
 * processes (a standalone page and brij's mount) never write at once; a lock older than a minute is a dead holder's.
 */
export function withLock<T>(main: string, fn: () => T): T {
	mkdirSync(dashDir(main), { recursive: true });
	const dir = lockDir(main);
	const until = Date.now() + 10_000;
	for (;;) {
		try {
			mkdirSync(dir);
			break;
		} catch (e) {
			if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
			try {
				if (Date.now() - statSync(dir).mtimeMs > 60_000) rmSync(dir, { recursive: true, force: true });
			} catch {}
			if (Date.now() > until) throw new DashError("dash: another dash write holds the lock; try again", "busy", 423);
			Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
		}
	}
	try {
		return fn();
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

/** The shape of what the page sends in `links`: a list of `{target, rel, note?}`, each text. */
export function linkShapeProblem(links: unknown): string | null {
	if (!Array.isArray(links)) return "links must be a list";
	for (const l of links) {
		if (!l || typeof l !== "object" || Array.isArray(l)) return "each link must be an object {target, rel, note}";
		const o = l as Record<string, unknown>;
		if (typeof o.target !== "string" || typeof o.rel !== "string") return "each link needs a text target and rel";
		if (o.note !== undefined && o.note !== null && typeof o.note !== "string") return "a link's note must be text";
	}
	return null;
}

/** Refuses a write unless katy's presence allows it and the main checkout is on a clean trunk. */
export function writeGate(main: string, deps: SaveDeps): void {
	const p = katyPresence(deps.nosedive, main);
	if (p.worn && p.presence === "stop") throw new DashError("dash: the pilot's presence is Stop, so nothing is saved: set Here or Away in brij (katy:presence) first", "stopped", 423);
	if (p.worn && p.presence === null) throw new DashError(`dash: katy's presence couldn't be read, so nothing is saved (${p.why})`, "presence-unknown", 503);
	const refusal = saveRefusal(checkoutOf(main));
	if (refusal) throw new DashError(`dash: ${refusal.why}; nothing was saved`, refusal.code, 409);
}

const bodyOf = (body: string) => body.replace(/^(?:[ \t]*\r?\n)+/, "");
const tierLinks = (links: Link[]) => links.filter((l) => (TIERS as readonly string[]).includes(l.rel));

/** Checks a dash's links: tier rels only, the hero's own docs (there, in the checkout) or https: URLs, each target once. */
export function linkProblems(main: string, links: Link[]): string[] {
	const out: string[] = [];
	const seen = new Set<string>();
	for (const l of links) {
		if (!(TIERS as readonly string[]).includes(l.rel)) out.push(`${l.target}: rel ${JSON.stringify(l.rel)} isn't a tier (${TIERS.join(", ")})`);
		const p = linkTargetProblem(l.target);
		if (p) out.push(p);
		else if (!/^https:/i.test(l.target) && !plainFile(main, l.target)) out.push(`${l.target} isn't a plain file in the hero's checkout (symlinks aren't followed)`);
		if (seen.has(l.target)) out.push(`${l.target} is linked twice`);
		seen.add(l.target);
		if (l.note !== undefined && (typeof l.note !== "string" || l.note.length > 300 || /[\r\n]/.test(l.note))) out.push(`${l.target}: a note is one line of at most 300 characters`);
	}
	return out;
}

const sameMap = (a: Record<string, string>, b: Record<string, string>) => {
	const ka = Object.keys(a);
	return ka.length === Object.keys(b).length && ka.every((k) => b[k] === a[k]);
};

/** The `crud --batch` edits that turn `dash` into what the page sent, none when nothing changed. */
export function batchFor(dash: Dash, input: SaveInput): Record<string, unknown>[] {
	const edits: Record<string, unknown>[] = [];
	if (input.body !== undefined && input.body !== bodyOf(dash.body)) edits.push({ quid: dash.id, body: input.body });
	const meta: Record<string, unknown> = {};
	if (input.title !== undefined) {
		const t = input.title === null ? null : input.title.trim() || null;
		if (t !== dash.metaTitle) meta.title = t;
	}
	if (input.start !== undefined && input.start !== dash.start) meta.start = input.start;
	if (input.end !== undefined && input.end !== dash.end) meta.end = input.end;
	if (input.efforts !== undefined && !sameMap(input.efforts, dash.efforts)) {
		if (!Object.keys(input.efforts).length) meta.efforts = null;
		else {
			const patch: Record<string, string | null> = {};
			for (const k of Object.keys(dash.efforts)) if (!(k in input.efforts)) patch[k] = null;
			for (const [k, v] of Object.entries(input.efforts)) if (dash.efforts[k] !== v) patch[k] = v;
			meta.efforts = patch;
		}
	}
	if (Object.keys(meta).length) edits.push({ quid: dash.id, meta });
	if (input.links !== undefined) {
		const before = new Map(tierLinks(dash.links).map((l) => [l.target, l]));
		const patch: Record<string, unknown> = {};
		for (const [target] of before) if (!input.links.some((l) => l.target === target)) patch[target] = null;
		for (const l of input.links) {
			const was = before.get(l.target);
			const note = l.note?.trim() || undefined;
			if (was && was.rel === l.rel && was.note === note) continue;
			patch[l.target] = { rel: l.rel, note: note ?? null };
			if (!was && note === undefined) patch[l.target] = { rel: l.rel };
		}
		if (Object.keys(patch).length) edits.push({ quid: dash.id, links: patch });
	}
	return edits;
}

/** The current dash's state for the page after a write: its new hash and what it now overlaps. */
export type Saved = { saved: boolean; id: string; hash: string; commit: string | null; overlaps: { id: string; name: string; start: string; end: string }[] };

const commitOf = (main: string) => {
	const r = git(main, "rev-parse", "-q", "--verify", "HEAD^{commit}");
	return r.ok ? r.out : null;
};

function crud(deps: SaveDeps, main: string, args: string[], stdin?: string) {
	const r = deps.nosedive(main, ["crud", ...args], stdin);
	if (r.code !== 0) throw new DashError(`dash: nosedive crud refused, so nothing was saved: ${(r.err.trim() || r.out.trim()).split("\n").filter(Boolean).slice(0, 6).join(" ").slice(0, 800)}`, "crud", 422);
	return r;
}

function overlapsOf(main: string, d: Dash) {
	return overlapping(listDashes(main), d).map((o) => ({ id: o.id, name: o.name, start: o.start, end: o.end }));
}

/**
 * Saves the page's edits to one dash: refused (nothing written) by the write gate, a doc that isn't a dash, one changed
 * since the page loaded it (`conflict`, with the doc as it now is, so the page can show it beside the pilot's edits), or
 * meta or links that wouldn't validate. Unchanged, it writes nothing. Else one `crud --batch` commit.
 */
export function saveDash(main: string, input: SaveInput, deps: SaveDeps): Saved {
	const shape =
		(input.title !== undefined && input.title !== null && typeof input.title !== "string" ? "title must be text" : null) ??
		null;
	const bad =
		shape ??
		(["start", "end"] as const).map((k) => (input[k] !== undefined && typeof input[k] !== "string" ? `${k} must be text` : null)).find(Boolean) ??
		(input.links !== undefined ? linkShapeProblem(input.links) : null) ??
		(input.efforts !== undefined && (!input.efforts || typeof input.efforts !== "object" || Array.isArray(input.efforts)) ? "efforts must map each effort to its pilot" : null);
	if (bad) throw new DashError(`dash: ${bad}`, "invalid", 400);
	writeGate(main, deps);
	const doc = findDoc(main, String(input.id ?? ""));
	const config = heroConfig(main);
	if (!doc || !isDash(doc, config.id)) throw new DashError(`dash: no dash ${String(input.id)} in the hero's ${primaryDir(config)}/`, "not-found", 404);
	const dash = toDash(doc);
	if (!dash) throw new DashError(`dash: ${doc.path} has no readable start and end`, "invalid", 422);
	if (typeof input.hash !== "string" || input.hash !== doc.hash) throw new DashError("dash: this dash changed since you opened it; your edits are kept in the page", "conflict", 409, { doc: { ...dash } });
	const meta = { ...doc.meta };
	if (input.title !== undefined) {
		const t = input.title === null ? "" : input.title.trim();
		if (t) meta.title = t;
		else delete meta.title;
	}
	if (input.start !== undefined) meta.start = input.start;
	if (input.end !== undefined) meta.end = input.end;
	if (input.efforts !== undefined) {
		if (!input.efforts || typeof input.efforts !== "object" || Array.isArray(input.efforts)) throw new DashError("dash: efforts must map each effort to its pilot", "invalid", 422);
		if (Object.keys(input.efforts).length) meta.efforts = input.efforts;
		else delete meta.efforts;
	}
	const problems = [...dashProblems(meta), ...(input.links !== undefined ? linkProblems(main, input.links) : [])];
	if (input.body !== undefined && typeof input.body !== "string") problems.push("body must be text");
	if (problems.length) throw new DashError(`dash: ${problems.join("; ")}`, "invalid", 422, { problems });
	const edits = batchFor(dash, input);
	if (!edits.length) return { saved: false, id: dash.id, hash: doc.hash, commit: commitOf(main), overlaps: overlapsOf(main, dash) };
	deps.beforeWrite?.();
	withLock(main, () => {
		// The hash is checked again under the lock, right before crud writes: a doc changed in the gap is refused, not overwritten.
		const again = findDoc(main, dash.id);
		if (!again || again.hash !== doc.hash) {
			const now = again && toDash(again);
			throw new DashError("dash: this dash changed since you opened it; your edits are kept in the page", "conflict", 409, now ? { doc: { ...now } } : undefined);
		}
		crud(deps, main, ["--batch", "-"], stringify(edits, { lineWidth: 0 }));
	});
	const after = findDoc(main, dash.id);
	const now = after && toDash(after);
	if (!after || !now) throw new DashError(`dash: crud saved, but ${doc.path} can't be read back`, "failed", 500);
	return { saved: true, id: dash.id, hash: after.hash, commit: commitOf(main), overlaps: overlapsOf(main, now) };
}

/** What New dash defaults to: the day after the last dash ends, for the last one's length (else today, for 5 days). */
export function newDefaults(dashes: Dash[], today: string): { start: string; end: string; previous: Dash | null } {
	const last = [...dashes].sort((a, b) => b.end.localeCompare(a.end) || b.start.localeCompare(a.start))[0] ?? null;
	if (!last) return { start: today, end: addDays(today, 4), previous: null };
	const start = addDays(last.end, 1);
	return { start, end: addDays(start, daysBetween(last.start, last.end)), previous: last };
}

export type NewInput = { start: string; end: string; title?: string };

/**
 * Mints a new dash (`crud dash:dash`), named `dash.<start>` (unique per start), its `previous` the dash before it and its
 * `efforts` carried from that one, so `katy:effort --assign` keeps reading them. Then sets its title. Two commits.
 */
export function newDash(main: string, input: NewInput, deps: SaveDeps): Saved {
	writeGate(main, deps);
	const meta: Record<string, unknown> = { start: input.start, end: input.end };
	const title = typeof input.title === "string" ? input.title.trim() : "";
	if (title) meta.title = title;
	const dashes = listDashes(main);
	const previous = isIsoDate(input.start) ? ([...dashes].filter((d) => d.start < input.start).sort((a, b) => b.start.localeCompare(a.start))[0] ?? null) : null;
	if (previous) {
		meta.previous = previous.path;
		if (Object.keys(previous.efforts).length) meta.efforts = previous.efforts;
	}
	const problems = dashProblems(meta);
	if (problems.length) throw new DashError(`dash: ${problems.join("; ")}`, "invalid", 422, { problems });
	const name = `dash.${input.start}`;
	const config = heroConfig(main);
	if (dashes.some((d) => d.name === name)) throw new DashError(`dash: a dash starting ${input.start} exists already (${name})`, "exists", 409);
	const kind = config.id === DASH_CAPE_ID ? "dash" : "dash:dash";
	const { id, path } = withLock(main, () => {
		if (listDashes(main).some((d) => d.name === name)) throw new DashError(`dash: a dash starting ${input.start} exists already (${name})`, "exists", 409);
		const r = crud(deps, main, [kind, `The hero's dash from ${input.start} to ${input.end}`, "--name", name, "--meta", "-"], JSON.stringify(meta));
		const path = r.out.trim().split("\n").filter(Boolean).pop() ?? "";
		const id = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.md$/.exec(path)?.[1];
		if (!id) throw new DashError(`dash: crud minted, but printed no doc path (${path})`, "failed", 500);
		crud(deps, main, [id, "--title", `Dash: ${input.start} to ${input.end}`]);
		return { id, path };
	});
	const after = findDoc(main, id);
	const now = after && toDash(after);
	if (!after || !now) throw new DashError(`dash: crud minted ${path}, but it can't be read back`, "failed", 500);
	return { saved: true, id, hash: after.hash, commit: commitOf(main), overlaps: overlapsOf(main, now) };
}
