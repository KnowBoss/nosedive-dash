import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join, posix } from "node:path";
import { parse } from "yaml";
import { type Dash, type Doc, isDash, parseDoc, toDash } from "./doc.ts";
import { git, readText } from "./hero.ts";

// The dashes a hero holds live in its primary root's directory (the root whose id is the config's `id`, `kb/` as seed
// makes it); effort roots and other roots hold none of their own. They are read from the checkout on the trunk, and from
// the trunk's commit (`git show <ref>:<path>`) off it.

export type HeroConfig = { id: string | null; roots: string[] };

/** The hero's `.nosedive/config.yaml` `id` and `roots`, from the checkout or from a commit. */
export function heroConfig(main: string, ref: string | null = null): HeroConfig {
	const text = ref ? showFile(main, ref, ".nosedive/config.yaml") : readText(join(main, ".nosedive", "config.yaml"));
	try {
		const c = (parse(text ?? "") ?? {}) as { id?: unknown; roots?: unknown };
		return { id: typeof c.id === "string" ? c.id : null, roots: Array.isArray(c.roots) ? c.roots.map(String) : [] };
	} catch {
		return { id: null, roots: [] };
	}
}

/** The primary root's directory, hero-relative (`kb` unless the config says otherwise). */
export function primaryDir(config: HeroConfig): string {
	const root = config.id ? config.roots.find((r) => posix.basename(r) === `${config.id}.md`) : undefined;
	return root ? posix.dirname(root) : "kb";
}

/** One file's text at a commit, or null. */
export function showFile(main: string, ref: string, path: string): string | null {
	const r = spawnSync("git", ["-C", main, "show", `${ref}:${path}`], { encoding: "utf8", windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
	return r.status === 0 ? r.stdout : null;
}

const KIND_LINE = /^kind:[ \t]*["']?([\w.-]+:)?dash["']?[ \t]*$/m;

/** Where docs are read from: the checkout's files, or a commit's. */
export type Source = { ref: null } | { ref: string };

/** The `.md` docs of one directory whose `kind` line could be a dash, parsed: from the checkout, or a commit. */
export function readDocs(main: string, dir: string, source: Source, want: (text: string) => boolean = (t) => KIND_LINE.test(t.slice(0, 600))): Doc[] {
	const out: Doc[] = [];
	if (source.ref === null) {
		let files: string[] = [];
		try {
			files = readdirSync(join(main, ...dir.split("/"))).filter((f) => f.endsWith(".md"));
		} catch {}
		for (const f of files.sort()) {
			const text = readText(join(main, ...dir.split("/"), f));
			if (text === null || !want(text)) continue;
			const doc = parseDoc(text, `${dir}/${f}`);
			if (doc) out.push(doc);
		}
		return out;
	}
	const ls = git(main, "ls-tree", "--name-only", `${source.ref}:${dir}`);
	if (!ls.ok) return out;
	const names = ls.out.split("\n").filter((f) => f.endsWith(".md")).sort();
	if (!names.length) return out;
	// One `git cat-file --batch` for all of them: a hero's kb holds a thousand docs.
	const r = spawnSync("git", ["-C", main, "cat-file", "--batch"], { input: names.map((n) => `${source.ref}:${dir}/${n}`).join("\n") + "\n", windowsHide: true, maxBuffer: 256 * 1024 * 1024 });
	if (r.status !== 0) return out;
	const buf = r.stdout as Buffer;
	let at = 0;
	for (const name of names) {
		const nl = buf.indexOf(10, at);
		if (nl < 0) break;
		const header = buf.subarray(at, nl).toString("utf8");
		const m = /^\S+ blob (\d+)$/.exec(header);
		if (!m) {
			at = nl + 1;
			continue;
		}
		const size = Number(m[1]);
		const text = buf.subarray(nl + 1, nl + 1 + size).toString("utf8");
		at = nl + 1 + size + 1;
		if (!want(text)) continue;
		const doc = parseDoc(text, `${dir}/${name}`);
		if (doc) out.push(doc);
	}
	return out;
}

/** The hero's dashes (the cape's kind only), from the checkout or a commit, by start. */
export function listDashes(main: string, source: Source = { ref: null }): Dash[] {
	const config = heroConfig(main, source.ref);
	const dashes: Dash[] = [];
	for (const doc of readDocs(main, primaryDir(config), source)) {
		if (!isDash(doc, config.id)) continue;
		const d = toDash(doc);
		if (d) dashes.push(d);
	}
	return dashes.sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end) || a.name.localeCompare(b.name));
}

/** One doc by id in the primary root's directory of the checkout, or null. */
export function findDoc(main: string, id: string): Doc | null {
	if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return null;
	const dir = primaryDir(heroConfig(main));
	const text = readText(join(main, ...dir.split("/"), `${id}.md`));
	return text === null ? null : parseDoc(text, `${dir}/${id}.md`);
}
