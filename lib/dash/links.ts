import { join } from "node:path";
import { type Link, linkTargetProblem, parseDoc } from "./doc.ts";
import { plainFile, readText } from "./hero.ts";
import { heroConfig, primaryDir, readDocs, showFile, type Source } from "./store.ts";

// A dash commits to its links: each names an effort by its root doc, a goal or a dive by its kb path, or an outside
// ticket by an https: URL, with a tier rel and an optional note. A doc that lives only on a branch is reached through its
// effort's root, so every link resolves on the trunk.

/** A link as the page shows it: its target's title and kind, and whether the target is there. */
export type ShownLink = Link & { title: string; kind: string | null; url: boolean; found: boolean };

/** Each link resolved to its target's title, read from the same source as the dash itself. */
export function resolveLinks(main: string, links: Link[], source: Source): ShownLink[] {
	return links.map((l) => {
		if (/^https:/i.test(l.target)) return { ...l, title: l.target.replace(/^https:\/\//i, ""), kind: null, url: true, found: true };
		if (linkTargetProblem(l.target)) return { ...l, title: l.target, kind: null, url: false, found: false };
		const file = source.ref === null ? plainFile(main, l.target) : null;
		const text = source.ref === null ? (file ? readText(file) : null) : showFile(main, source.ref, l.target);
		const doc = text === null ? null : parseDoc(text, l.target);
		return { ...l, title: doc?.title ?? doc?.name ?? l.target, kind: doc?.kind ?? null, url: false, found: Boolean(doc) };
	});
}

/** What the editor's link picker offers: the hero's efforts (their root docs), goals and open dives. */
export type PickerItem = { target: string; title: string; name: string; kind: "effort" | "goal" | "dive" };

const kindIs = (kind: string, want: string) => kind === want || kind.endsWith(`:${want}`);

export function pickerItems(main: string): PickerItem[] {
	const config = heroConfig(main);
	const out: PickerItem[] = [];
	for (const root of config.roots) {
		const file = plainFile(main, root);
		const text = file ? readText(file) : null;
		const doc = text === null ? null : parseDoc(text, root);
		if (doc && kindIs(doc.kind, "effort")) out.push({ target: root, title: doc.title ?? doc.name, name: doc.name, kind: "effort" });
	}
	const dir = primaryDir(config);
	// Landed dives are dropped from the kb, so any dive still there is open.
	for (const doc of readDocs(main, dir, { ref: null }, (t) => /^kind:[ \t]*["']?([\w.-]+:)?(goal|dive)["']?[ \t]*$/m.test(t.slice(0, 600)))) {
		const kind = kindIs(doc.kind, "goal") ? "goal" : kindIs(doc.kind, "dive") ? "dive" : null;
		if (kind) out.push({ target: doc.path, title: doc.title ?? doc.name, name: doc.name, kind });
	}
	const order = { effort: 0, goal: 1, dive: 2 } as const;
	return out.sort((a, b) => order[a.kind] - order[b.kind] || a.name.localeCompare(b.name));
}
