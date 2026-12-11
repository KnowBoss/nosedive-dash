import { readdirSync } from "node:fs";
import { join, posix } from "node:path";
import { stringify } from "yaml";
import { addDays, isIsoDate } from "./dates.ts";
import { dashProblems, DASH_CAPE_ID, type Doc, isDash, parseDoc } from "./doc.ts";
import { DashError, readText } from "./hero.ts";
import { katyPresence, type Nosedive } from "./nosedive.ts";
import { heroConfig, primaryDir, readDocs } from "./store.ts";
import { withLock } from "./save.ts";
import { checkoutOf, saveRefusal } from "./trunk.ts";

// `dash:migrate`: a hero that kept its sprints under a `dash` kind of its own (an open schema, `meta.week-of`) moves them
// to the cape's `dash:dash` once it wears the cape, and drops its own kind; the docs stay, as history. The pilot runs it;
// nothing runs it on its own. It fails closed: every doc is re-kinded and validated in memory first, and unless every
// one passes it writes nothing, leaves the hero's kind and docs as they were, and names each doc that failed and why.

/** One legacy doc's move: its new meta, or why it can't move. */
export type Move = { id: string; path: string; name: string; meta: Record<string, unknown>; patch: Record<string, unknown>; problems: string[] };

/** The hero's own `dash` kind doc in `.nosedive/kinds/`, or null. */
export function legacyKind(main: string): Doc | null {
	let files: string[] = [];
	try {
		files = readdirSync(join(main, ".nosedive", "kinds")).filter((f) => f.endsWith(".md"));
	} catch {}
	for (const f of files) {
		const text = readText(join(main, ".nosedive", "kinds", f));
		const doc = text === null ? null : parseDoc(text, `.nosedive/kinds/${f}`);
		if (doc && doc.kind === "kind" && doc.name === "dash") return doc;
	}
	return null;
}

/** A legacy doc's meta as a `dash:dash`'s: `start` from `week-of` (unless set), `end` four days on (unless set), no `week-of`. */
export function moveOf(doc: Doc): Move {
	const meta: Record<string, unknown> = { ...doc.meta };
	const patch: Record<string, unknown> = {};
	const week = meta["week-of"];
	if (meta.start === undefined && week !== undefined) meta.start = patch.start = String(week);
	if (meta.end === undefined && isIsoDate(meta.start)) meta.end = patch.end = addDays(meta.start, 4);
	if ("week-of" in meta) {
		delete meta["week-of"];
		patch["week-of"] = null;
	}
	const problems = dashProblems(meta);
	if (week !== undefined && !isIsoDate(String(week))) problems.unshift(`meta.week-of (${JSON.stringify(week)}) isn't a calendar day`);
	return { id: doc.id, path: doc.path, name: doc.name, meta, patch, problems };
}

/** Every doc of the hero's own `dash` kind, in the directories of its roots. */
export function legacyDocs(main: string): Doc[] {
	const config = heroConfig(main);
	const dirs = [...new Set([primaryDir(config), ...config.roots.map((r) => posix.dirname(r))])];
	const out: Doc[] = [];
	for (const dir of dirs) for (const d of readDocs(main, dir, { ref: null }, (t) => /^kind:[ \t]*["']?dash["']?[ \t]*$/m.test(t.slice(0, 600)))) if (d.kind === "dash" && !isDash(d, config.id)) out.push(d);
	return out;
}

export type MigrateResult = { kind: string | null; moved: { id: string; path: string; name: string; start: string; end: string }[]; dropped: boolean; dryRun?: boolean; commit?: string | null };

/**
 * Plans the move and, unless `dryRun`, makes it: one `crud --batch` re-kinding every legacy doc to `dash:dash` with its
 * dates (crud checks each against the kind once, after the batch's edits to it, and writes nothing if one fails), then
 * `crud --drop` of the hero's `dash` kind. Refuses, writing nothing, while any doc fails, katy's presence is stop, or
 * the main checkout is dirty or mid-operation.
 */
export function migrate(main: string, deps: { nosedive: Nosedive }, opts: { dryRun?: boolean } = {}): MigrateResult {
	const kind = legacyKind(main);
	const config = heroConfig(main);
	if (config.id === DASH_CAPE_ID) throw new DashError("dash: this is the dash cape's own repo, which has no legacy dash kind", "invalid", 400);
	const docs = legacyDocs(main);
	if (!kind && !docs.length) return { kind: null, moved: [], dropped: false, ...(opts.dryRun ? { dryRun: true } : {}) };
	const moves = docs.map(moveOf);
	const failed = moves.filter((m) => m.problems.length);
	if (failed.length) {
		throw new DashError(
			`dash: nothing migrated, the hero's dash kind and docs are as they were: ${failed.map((m) => `${m.name} (${m.path}): ${m.problems.join("; ")}`).join(" | ")}`,
			"migration-refused",
			422,
			{ failed: failed.map((m) => ({ id: m.id, path: m.path, name: m.name, problems: m.problems })) },
		);
	}
	const moved = moves.map((m) => ({ id: m.id, path: m.path, name: m.name, start: String(m.meta.start), end: String(m.meta.end) }));
	if (opts.dryRun) return { kind: kind?.path ?? null, moved, dropped: false, dryRun: true };
	const p = katyPresence(deps.nosedive, main);
	if (p.worn && p.presence !== "here" && p.presence !== "away") throw new DashError(`dash: katy's presence is ${p.presence ?? `unknown (${(p as { why: string }).why})`}, so nothing migrated`, "stopped", 423);
	// The same refusals as a save: on the trunk (not another branch, not a detached HEAD), clean, nothing in progress.
	const refusal = saveRefusal(checkoutOf(main));
	if (refusal) throw new DashError(`dash: ${refusal.why}; nothing migrated`, refusal.code, 409);
	// Two crud calls: crud has no batch that both re-kinds docs and drops a kind. The re-kind is one commit that writes all or
	// nothing; if the drop is then refused, the docs are already the cape's and the hero's kind is an empty leftover:
	// `drop-refused` says so, and running dash:migrate again just drops it (nothing is left to re-kind).
	return withLock(main, () => {
	if (moves.length) {
		const batch = moves.flatMap((m) => [{ quid: m.id, kind: "dash:dash" }, ...(Object.keys(m.patch).length ? [{ quid: m.id, meta: m.patch }] : [])]);
		const r = deps.nosedive(main, ["crud", "--batch", "-"], stringify(batch, { lineWidth: 0 }));
		if (r.code !== 0) throw new DashError(`dash: nosedive crud refused the move, so nothing migrated: ${(r.err.trim() || r.out.trim()).slice(0, 800)}`, "crud", 422);
	}
	let dropped = false;
	if (kind) {
		// The docs are the cape's now, so nothing names the hero's kind: it goes, as a kind no doc hangs from (`--sure`).
		const r = deps.nosedive(main, ["crud", "--drop", kind.id, "--sure", "--hard"]);
		if (r.code !== 0) throw new DashError(`dash: the docs moved to dash:dash, but crud refused to drop the hero's dash kind (${kind.path}): ${(r.err.trim() || r.out.trim()).slice(0, 600)}. Run dash:migrate again to retry the drop`, "drop-refused", 422, { moved, recovery: "run dash:migrate again: the docs are dash:dash now, so it only drops the hero's kind" });
		dropped = true;
	}
	return { kind: kind?.path ?? null, moved, dropped };
	});
}
