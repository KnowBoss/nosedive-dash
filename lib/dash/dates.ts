import { readdirSync } from "node:fs";
import { join } from "node:path";
import { parseDoc } from "./doc.ts";
import { git, readText } from "./hero.ts";

// A dash's dates are calendar days, inclusive at both ends, in the running pilot's own time zone: the `meta.timezone` of
// their `kind: pilot` doc (the one whose `meta.git-email` is the hero's git user.email), never the machine's (a VM in
// UTC turns a Friday evening west of Greenwich into Saturday). A pilot doc with no zone falls back to UTC, and says so.

const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Whether `s` is a real calendar day written `YYYY-MM-DD` (2030-02-30 isn't). */
export function isIsoDate(s: unknown): s is string {
	if (typeof s !== "string") return false;
	const m = ISO.exec(s);
	if (!m) return false;
	const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
	return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]);
}

const utc = (iso: string) => {
	const m = ISO.exec(iso)!;
	return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
};

/** `iso` moved by `n` days. */
export function addDays(iso: string, n: number): string {
	return new Date(utc(iso) + n * 86_400_000).toISOString().slice(0, 10);
}

/** Days from `a` to `b` (negative when `b` is earlier). */
export function daysBetween(a: string, b: string): number {
	return Math.round((utc(b) - utc(a)) / 86_400_000);
}

/** Whether `zone` is an IANA time zone this runtime knows. */
export function validZone(zone: unknown): zone is string {
	if (typeof zone !== "string" || !zone.trim()) return false;
	try {
		new Intl.DateTimeFormat("en-CA", { timeZone: zone });
		return true;
	} catch {
		return false;
	}
}

/** The calendar day it is at `now` in `zone`, as `YYYY-MM-DD`. */
export function todayIn(zone: string, now: Date = new Date()): string {
	const parts = new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
	const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
	return `${get("year")}-${get("month")}-${get("day")}`;
}

/** The zone "today" is read in: the pilot doc's, else UTC with why. */
export type PilotZone = { zone: string; pilot: string | null; fallback: boolean; why?: string };

/**
 * The running pilot's time zone: the `meta.timezone` of the `kind: pilot` doc (any owner's `pilot` kind) in the hero's
 * `kb/` whose `meta.git-email` is git's user.email in `main`. Falls back to UTC, saying why, when there is no such doc or
 * it names no zone this runtime knows.
 */
export function pilotZone(main: string, email: string = git(main, "config", "user.email").out): PilotZone {
	const want = email.trim().toLowerCase();
	let files: string[] = [];
	try {
		files = readdirSync(join(main, "kb")).filter((f) => f.endsWith(".md"));
	} catch {}
	if (want) {
		for (const f of files) {
			const text = readText(join(main, "kb", f));
			if (!text || !/^kind:\s*["']?(?:[\w.-]+:)?pilot["']?\s*$/m.test(text.slice(0, 2000))) continue;
			const doc = parseDoc(text, `kb/${f}`);
			if (!doc || !/(^|:)pilot$/.test(doc.kind)) continue;
			const mail = String(doc.meta["git-email"] ?? "").toLowerCase();
			if (mail !== want) continue;
			const zone = doc.meta.timezone;
			if (validZone(zone)) return { zone, pilot: doc.name, fallback: false };
			return { zone: "UTC", pilot: doc.name, fallback: true, why: zone === undefined ? `your pilot doc (${doc.name}) has no meta.timezone` : `your pilot doc's meta.timezone (${String(zone)}) is no time zone this runtime knows` };
		}
	}
	return { zone: "UTC", pilot: null, fallback: true, why: want ? `no pilot doc has meta.git-email ${want}` : "git has no user.email here" };
}
