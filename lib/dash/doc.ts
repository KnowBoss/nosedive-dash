import { createHash } from "node:crypto";
import { parse } from "yaml";
import { isIsoDate } from "./dates.ts";

// A kb doc as dash reads it: its front matter (YAML, as core writes it), its body, and a content hash of the file the page
// sends back with a save, so a doc changed on disk since the page loaded it is refused, never overwritten.

export type Link = { target: string; rel: string; note?: string };
export type Doc = {
	id: string;
	kind: string;
	name: string;
	gist: string;
	meta: Record<string, unknown>;
	links: Link[];
	/** Everything after the front matter, its `# ` title included, as the file has it. */
	body: string;
	/** The `# ` heading the body starts with, or null. */
	title: string | null;
	/** Hero-relative path, forward slashes. */
	path: string;
	/** sha256 of the file's text: what a save must name to write over it. */
	hash: string;
	/** The owner its canonical scope names (a cape's kind), or null for the holder's own kind. */
	owner: string | null;
};

export const hashText = (text: string) => createHash("sha256").update(text).digest("hex");

const FRONT = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;

/** A kb doc's parts, or null when it has no front matter (or front matter YAML can't read). */
export function parseDoc(text: string, path: string): Doc | null {
	const m = FRONT.exec(text.replace(/^\uFEFF/, ""));
	if (!m) return null;
	let fm: Record<string, unknown>;
	try {
		const v = parse(m[1]!);
		if (!v || typeof v !== "object" || Array.isArray(v)) return null;
		fm = v as Record<string, unknown>;
	} catch {
		return null;
	}
	const links: Link[] = [];
	if (Array.isArray(fm.links)) {
		for (const entry of fm.links) {
			if (!entry || typeof entry !== "object") continue;
			for (const [target, v] of Object.entries(entry as Record<string, unknown>)) {
				const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
				links.push({ target, rel: String(o.rel ?? ""), ...(typeof o.note === "string" && o.note ? { note: o.note } : {}) });
			}
		}
	}
	const body = text.replace(/^\uFEFF/, "").slice(m[0].length);
	const title = /^\s*# +(.+?)\s*$/m.exec(body.split(/\r?\n/).find((l) => l.trim()) ?? "")?.[1] ?? null;
	const meta = fm.meta && typeof fm.meta === "object" && !Array.isArray(fm.meta) ? (fm.meta as Record<string, unknown>) : {};
	let owner: string | null = null;
	if (Array.isArray(fm.scopes)) {
		for (const entry of fm.scopes) {
			if (!entry || typeof entry !== "object") continue;
			for (const [key, v] of Object.entries(entry as Record<string, unknown>)) if (v && typeof v === "object" && (v as Record<string, unknown>).canonical === true) owner = key;
		}
	}
	return { id: String(fm.id ?? ""), kind: String(fm.kind ?? ""), name: String(fm.name ?? ""), gist: String(fm.gist ?? ""), meta, links, body, title, path, hash: hashText(text), owner };
}

/** The rels a dash commits with, in order: will ship, should, stretch, carried. */
export const TIERS = ["tier-1", "tier-2", "tier-3", "ongoing"] as const;
export type Tier = (typeof TIERS)[number];

/** A dash as the page and `dash:current` show it. */
export type Dash = {
	id: string;
	path: string;
	name: string;
	/** `meta.title`, else the doc's title, else its name. */
	title: string;
	metaTitle: string | null;
	start: string;
	end: string;
	previous: string | null;
	efforts: Record<string, string>;
	links: Link[];
	body: string;
	hash: string;
};

/** The dash cape's seeded id: the owner a `dash:dash` doc's canonical scope names. */
export const DASH_CAPE_ID = "01a262d1-fc8d-7989-a62e-3c0e107d3717";

/**
 * Whether a doc is a dash of the cape's kind: `kind: dash` with a canonical scope naming the cape (as crud mints one in a
 * hero), the kind spelled with an owner (`dash:dash`), or a bare `dash` in a repo whose own id is the cape's (the cape's
 * own repo, and dash's tests). A hero's own legacy `dash` kind is none of these.
 */
export function isDash(doc: Pick<Doc, "kind" | "owner">, repoId: string | null = null): boolean {
	if (/^[\w.-]+:dash$/.test(doc.kind)) return true;
	if (doc.kind !== "dash") return false;
	return doc.owner === DASH_CAPE_ID || (doc.owner === null && repoId === DASH_CAPE_ID);
}

/** A doc as a dash, or null when its dates aren't readable. */
export function toDash(doc: Doc): Dash | null {
	const { start, end } = doc.meta;
	if (!isIsoDate(start) || !isIsoDate(end)) return null;
	const metaTitle = typeof doc.meta.title === "string" && doc.meta.title.trim() ? doc.meta.title.trim() : null;
	const efforts: Record<string, string> = {};
	if (doc.meta.efforts && typeof doc.meta.efforts === "object" && !Array.isArray(doc.meta.efforts)) for (const [k, v] of Object.entries(doc.meta.efforts as Record<string, unknown>)) efforts[k] = String(v);
	return {
		id: doc.id,
		path: doc.path,
		name: doc.name,
		title: metaTitle ?? doc.title ?? doc.name,
		metaTitle,
		start,
		end,
		previous: typeof doc.meta.previous === "string" ? doc.meta.previous : null,
		efforts,
		links: doc.links,
		body: doc.body,
		hash: doc.hash,
	};
}

/** The keys a dash's meta may hold (its kind's schema is closed). */
export const DASH_META = ["start", "end", "title", "previous", "efforts"] as const;
export const TITLE_MAX = 80;
const EFFORT = /^[a-z0-9][a-z0-9-]*$/;

/**
 * What is wrong with a dash's meta, as its kind's schema and its dates gate read it: `start` and `end` required real
 * days, `end` on or after `start`, an optional short `title`, a `previous` and an `efforts` map of effort to pilot, and
 * nothing else. Empty when it is right.
 */
export function dashProblems(meta: Record<string, unknown>): string[] {
	const out: string[] = [];
	for (const k of Object.keys(meta)) if (!(DASH_META as readonly string[]).includes(k)) out.push(`meta.${k} isn't a dash's (it holds ${DASH_META.join(", ")})`);
	for (const k of ["start", "end"] as const) {
		if (meta[k] === undefined) out.push(`meta.${k} is required`);
		else if (!isIsoDate(meta[k])) out.push(`meta.${k} must be a calendar day written YYYY-MM-DD, not ${JSON.stringify(meta[k])}`);
	}
	if (isIsoDate(meta.start) && isIsoDate(meta.end) && meta.end < meta.start) out.push(`meta.end (${meta.end}) comes before meta.start (${meta.start})`);
	if (meta.title !== undefined && (typeof meta.title !== "string" || !meta.title.trim() || meta.title.length > TITLE_MAX)) out.push(`meta.title must be 1 to ${TITLE_MAX} characters`);
	if (meta.previous !== undefined && (typeof meta.previous !== "string" || !meta.previous.trim())) out.push("meta.previous must name a doc");
	if (meta.efforts !== undefined) {
		if (!meta.efforts || typeof meta.efforts !== "object" || Array.isArray(meta.efforts)) out.push("meta.efforts must map each effort to its pilot");
		else for (const [k, v] of Object.entries(meta.efforts as Record<string, unknown>)) {
			if (!EFFORT.test(k)) out.push(`meta.efforts: ${JSON.stringify(k)} isn't an effort name`);
			if (typeof v !== "string" || !v.trim()) out.push(`meta.efforts.${k} must name a pilot`);
		}
	}
	return out;
}

/** Whether a link target may be a dash's: one of the hero's own docs (a relative `.md` path) or an `https:` URL. */
export function linkTargetProblem(target: string): string | null {
	if (/^https:\/\/[^\s/?#]+[^\s]*$/i.test(target)) {
		try {
			new URL(target);
			return null;
		} catch {
			return `${target} isn't a URL`;
		}
	}
	if (/^[a-z][a-z0-9+.-]*:/i.test(target)) return `${target}: a dash links only the hero's own docs or https: URLs`;
	const segs = target.split("/");
	if (!target.endsWith(".md") || target.startsWith("/") || target.includes("\\") || target.includes("\0") || segs.some((s) => !s || s === "." || s === ".." || s.startsWith("."))) return `${target} isn't one of the hero's docs (a path like kb/<id>.md)`;
	return null;
}
