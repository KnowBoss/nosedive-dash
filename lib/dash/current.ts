import { type Dash } from "./doc.ts";
import { daysBetween, isIsoDate, type PilotZone, pilotZone, todayIn } from "./dates.ts";
import { DashError, git } from "./hero.ts";
import { listDashes, type Source } from "./store.ts";
import { type Checkout, checkoutOf, readFetched, trunkRef } from "./trunk.ts";

// The cape alone decides which dash is current (`dash:current`): the one whose dates hold the pilot's today, among the
// primary root's dashes, read on the trunk from the checkout and off it from the trunk's tip as last fetched. The page,
// `dash:serve`, brij's header and anything else showing "the dash" ask this; none re-derives it.

/** Where a view read its dashes: the ref, its commit and when it was last fetched (null: never, or nothing to fetch). */
export type ReadFrom = { ref: string; commit: string | null; fetchedAt: string | null; checkout: boolean };

/** Today's pick among dashes: the current one (a later start wins an overlap), those it overlaps, the last ended and next planned. */
export type Pick = { current: Dash | null; overlaps: Dash[]; last: Dash | null; next: Dash | null };

export function pickDash(dashes: Dash[], today: string): Pick {
	const holding = dashes.filter((d) => d.start <= today && today <= d.end).sort((a, b) => b.start.localeCompare(a.start) || b.end.localeCompare(a.end) || a.name.localeCompare(b.name));
	const ended = dashes.filter((d) => d.end < today).sort((a, b) => b.end.localeCompare(a.end) || b.start.localeCompare(a.start));
	const planned = dashes.filter((d) => d.start > today).sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end));
	return { current: holding[0] ?? null, overlaps: holding.slice(1), last: ended[0] ?? null, next: planned[0] ?? null };
}

/** The dashes whose dates overlap `d`'s, but `d`. */
export function overlapping(dashes: Dash[], d: { id?: string; start: string; end: string }): Dash[] {
	return dashes.filter((o) => o.id !== d.id && o.start <= d.end && d.start <= o.end);
}

/** Days left in a dash on `today`, counting today and its end day (its last day has 1 left). */
export const daysLeft = (d: { end: string }, today: string) => daysBetween(today, d.end) + 1;

/** A dash as `dash:current` prints it. */
export const brief = (d: Dash, today?: string) => ({ id: d.id, path: d.path, name: d.name, title: d.title, start: d.start, end: d.end, ...(today !== undefined && d.start <= today && today <= d.end ? { daysLeft: daysLeft(d, today) } : {}) });

/**
 * The hero's dashes as the view reads them: from the checkout on the trunk, else from the trunk's tip as last fetched
 * (`<remote>/<trunk>`, else the local trunk branch). Null `from` when there is no trunk to read off the trunk.
 */
export function readDashes(main: string, c: Checkout = checkoutOf(main)): { dashes: Dash[]; from: ReadFrom | null } {
	const fetched = readFetched(main);
	if (c.onTrunk) {
		const head = git(main, "rev-parse", "-q", "--verify", "HEAD^{commit}");
		return { dashes: listDashes(main, { ref: null }), from: { ref: c.trunk, commit: head.ok ? head.out : null, fetchedAt: fetched?.fetchedAt ?? null, checkout: true } };
	}
	const t = trunkRef(main, c);
	if (!t) return { dashes: [], from: null };
	const source: Source = { ref: t.commit };
	return { dashes: listDashes(main, source), from: { ref: t.ref, commit: t.commit, fetchedAt: t.ref === fetched?.ref ? fetched.fetchedAt : null, checkout: false } };
}

export type CurrentAnswer = {
	current: ReturnType<typeof brief> | null;
	overlaps?: ReturnType<typeof brief>[];
	last?: ReturnType<typeof brief> | null;
	next?: ReturnType<typeof brief> | null;
	today: string;
	timezone: PilotZone;
	from: ReadFrom | null;
};

/** `dash:current`'s answer: today's dash (or none, with the last and next), the day and zone it used, and where it read. */
export function currentDash(main: string, opts: { date?: string; now?: Date; zone?: PilotZone } = {}): CurrentAnswer {
	if (opts.date !== undefined && !isIsoDate(opts.date)) throw new DashError(`dash: --date takes a calendar day written YYYY-MM-DD, not ${opts.date}`, "invalid");
	const timezone = opts.zone ?? pilotZone(main);
	const today = opts.date ?? todayIn(timezone.zone, opts.now);
	const { dashes, from } = readDashes(main);
	const p = pickDash(dashes, today);
	if (p.current) return { current: brief(p.current, today), ...(p.overlaps.length ? { overlaps: p.overlaps.map((d) => brief(d, today)) } : {}), today, timezone, from };
	return { current: null, last: p.last ? brief(p.last) : null, next: p.next ? brief(p.next) : null, today, timezone, from };
}
