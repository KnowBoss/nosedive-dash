import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// Where the cape's own files are: a hero runs dash from a bundle in `.nosedive/capes/`, built from the cape's source clone
// (`.nosedive/capes/src/<repo>`, with its npm packages installed), so the page's scripts are looked for in the hero's
// newest dash builds' sources first, then in the checkout this code runs from.

/** The checkout this code runs from, when it runs from source (lib/dash/paths.ts is two folders down). */
export const CODE_DIR = dirname(dirname(dirname(fileURLToPath(import.meta.url))));

/** The hero's dash builds' source directories, newest first, then the checkout this code runs from. */
export function capeDirs(main: string | null): string[] {
	const dirs: string[] = [];
	if (main) {
		try {
			const builds = JSON.parse(readFileSync(join(main, ".nosedive", "capes", "manifest.json"), "utf8")) as { shortName?: string; source?: string; repo?: string; builtAt?: string }[];
			for (const b of [...builds].filter((b) => b.shortName === "dash").sort((a, b) => String(b.builtAt).localeCompare(String(a.builtAt)))) {
				const d = b.source ?? (b.repo ? join(main, ".nosedive", "capes", "src", b.repo) : null);
				if (d && !dirs.includes(d)) dirs.push(d);
			}
		} catch {}
	}
	if (!dirs.includes(CODE_DIR)) dirs.push(CODE_DIR);
	return dirs;
}

/** The page's scripts, `<base>vendor/<name>`: the editor bundle the cape commits, and the reader's two npm packages. */
export const VENDOR: Record<string, string> = {
	"dash-editor.js": "vendor/dash-editor.js",
	"marked.js": "node_modules/marked/lib/marked.umd.js",
	"purify.js": "node_modules/dompurify/dist/purify.min.js",
};

/** A vendor script's file, from the first cape directory that has it, or null. */
export function vendorFile(main: string | null, name: string): string | null {
	const rel = VENDOR[name];
	if (!rel) return null;
	for (const d of capeDirs(main)) {
		const p = join(d, ...rel.split("/"));
		if (existsSync(p)) return p;
	}
	return null;
}
