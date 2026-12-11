import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Args, Ctx } from "nosedive-core";
import { stringify } from "yaml";
import { DASH_CAPE_ID } from "./doc.ts";
import { type Launcher, type Nosedive, nosediveWith } from "./nosedive.ts";

// Throwaway heroes for dash's tests, with synthetic docs only. A hero whose config `id` is the dash cape's own reads a
// bare `dash` as the cape's kind (declared in its `.nosedive/kinds/`, as the cape repo declares it), so nosedive core's
// real `crud` mints and edits dashes in it without a cape build.

export const REPO = fileURLToPath(new URL("../../", import.meta.url));
/** nosedive core's cli, as `npm run core-types` builds it beside this checkout. */
export const CORE_CLI = join(REPO, "..", "nosedive-core", "dist", "cli.js");
export const core: Launcher = { command: process.execPath, args: [CORE_CLI] };
/** Real core, with katy not worn (its `katy:presence` refuses as core refuses an unworn cape). */
export function coreNosedive(): Nosedive {
	if (!existsSync(CORE_CLI)) throw new Error(`dash's tests need nosedive core built at ${CORE_CLI}: npm run core-types`);
	return nosediveWith(core);
}
export const KIND_ID = "01a262d5-8a1e-7304-91c6-1a9cf40b3cc3";
export const OTHER_HERO = "01a30000-0000-7000-8000-0000000000f0";
export const id = (n: number) => `01a30000-0000-7000-8000-${String(n).padStart(12, "0")}`;

export const git = (dir: string, ...args: string[]) => {
	const r = spawnSync("git", ["-C", dir, ...args], { encoding: "utf8" });
	if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
	return r.stdout.trim();
};

/** The cape's kind doc as a hero declares it: its schema, without its gate link (no cape build in a test hero). */
function kindDoc(): string {
	const text = readFileSync(join(REPO, ".nosedive", "kinds", `${KIND_ID}.md`), "utf8");
	return text.replace(/^links:\n(?:[ \t]+.*\n)*/m, "");
}

export type HeroOpts = { heroId?: string; origin?: boolean; pilot?: { email: string; timezone?: string } | null };

/** A throwaway hero: a git checkout on `main` with its root, the dash kind, a pilot doc, and (`origin`) a bare origin. */
export function makeHero(o: HeroOpts = {}): string {
	const base = mkdtempSync(join(tmpdir(), "dash-hero-"));
	const dir = join(base, "hero");
	const heroId = o.heroId ?? DASH_CAPE_ID;
	mkdirSync(join(dir, "kb"), { recursive: true });
	mkdirSync(join(dir, ".nosedive", "kinds"), { recursive: true });
	git(base, "init", "-q", "-b", "main", dir);
	git(dir, "config", "user.email", "sam.lee@example.com");
	git(dir, "config", "user.name", "Sam Lee");
	git(dir, "config", "commit.gpgsign", "false");
	writeFileSync(join(dir, ".nosedive", "config.yaml"), `id: ${heroId}\nroots:\n  - kb/${heroId}.md\n`);
	writeFileSync(join(dir, ".nosedive", ".gitignore"), "cache/\ncapes/\nlocal/\n");
	writeFileSync(join(dir, "kb", `${heroId}.md`), `---\nkind: core:base\nid: ${heroId}\nname: example\ngist: An example hero\n---\n\n# Example\n`);
	if (heroId === DASH_CAPE_ID) writeFileSync(join(dir, ".nosedive", "kinds", `${KIND_ID}.md`), kindDoc());
	const pilot = o.pilot === undefined ? { email: "sam.lee@example.com", timezone: "America/New_York" } : o.pilot;
	if (pilot) writeFileSync(join(dir, "kb", `${id(900)}.md`), `---\nkind: pilot\nid: ${id(900)}\nname: sam-lee\ngist: A pilot\nmeta:\n  git-email: ${pilot.email}\n${pilot.timezone ? `  timezone: ${pilot.timezone}\n` : ""}---\n\n# Sam\n`);
	git(dir, "add", "-A");
	git(dir, "commit", "-q", "-m", "init");
	if (o.origin) {
		git(base, "init", "-q", "--bare", "-b", "main", join(base, "origin.git"));
		git(dir, "remote", "add", "origin", join(base, "origin.git"));
		git(dir, "push", "-q", "--no-verify", "origin", "main");
		git(dir, "remote", "set-head", "origin", "main");
	}
	return dir;
}

export const dropHero = (dir: string) => rmSync(dirname(dir), { recursive: true, force: true });

export type DashSpec = { n: number; start: string; end: string; title?: string; name?: string; efforts?: Record<string, string>; links?: Record<string, { rel: string; note?: string }>; body?: string; dir?: string; legacy?: Record<string, unknown>; kind?: string; owner?: string | null; meta?: Record<string, unknown> };

/** A dash doc's text as core writes one (front matter, a blank line, the body). */
export function dashText(s: DashSpec): string {
	const fm: Record<string, unknown> = { kind: s.kind ?? "dash", id: id(s.n), name: s.name ?? `dash.${s.start}`, gist: `Sprint from ${s.start}` };
	if (s.owner) fm.scopes = [{ [s.owner]: { canonical: true, version: "0".repeat(40), schema: "000000000000" } }];
	fm.meta = s.legacy ?? { start: s.start, end: s.end, ...(s.title ? { title: s.title } : {}), ...(s.efforts ? { efforts: s.efforts } : {}), ...(s.meta ?? {}) };
	if (s.links) fm.links = Object.entries(s.links).map(([k, v]) => ({ [k]: v }));
	return `---\n${stringify(fm, { lineWidth: 0 })}---\n\n${s.body ?? `# Dash: ${s.start} to ${s.end}\n\nThe plan.\n`}`;
}

/** Writes a dash doc into the hero (its primary `kb/`, or `dir`) and answers its hero-relative path. */
export function writeDash(hero: string, s: DashSpec): string {
	const rel = `${s.dir ?? "kb"}/${id(s.n)}.md`;
	mkdirSync(join(hero, dirname(rel)), { recursive: true });
	writeFileSync(join(hero, rel), dashText(s));
	return rel;
}

export const commitAll = (hero: string, msg = "docs") => {
	git(hero, "add", "-A");
	git(hero, "commit", "-q", "-m", msg);
	return git(hero, "rev-parse", "HEAD");
};

/** Runs a usage impl in `cwd` and parses the one JSON line it prints. */
export async function runImpl(impl: (args: Args, ctx: Ctx) => Promise<void>, cwd: string, args: Args = {}) {
	const out: string[] = [];
	const ctx = { cwd, out: (text: string) => void out.push(text), err: () => undefined, stdin: async () => "", capes: [] } as Ctx;
	let failed = false;
	try {
		await impl(args, ctx);
	} catch {
		failed = true;
	}
	if (out.length !== 1) throw new Error(`expected one line, got ${JSON.stringify(out)}`);
	return { json: JSON.parse(out[0]!) as Record<string, any>, failed };
}

export type Res = { status: number; headers: Record<string, string | string[] | undefined>; body: string };
/** One HTTP call to 127.0.0.1:<port> with a localhost Host. */
export async function call(port: number, method: string, path: string, headers: Record<string, string> = {}, body?: unknown): Promise<Res> {
	// A loaded machine may refuse a connect the server is about to accept: retry a refused connect, never a refused request.
	for (let tries = 0; ; tries++) {
		try {
			return await callOnce(port, method, path, headers, body);
		} catch (e) {
			if (tries >= 5 || (e as NodeJS.ErrnoException).code !== "ECONNREFUSED") throw e;
			await new Promise((r) => setTimeout(r, 100));
		}
	}
}
function callOnce(port: number, method: string, path: string, headers: Record<string, string>, body?: unknown): Promise<Res> {
	return new Promise((done, fail) => {
		const data = body === undefined ? undefined : JSON.stringify(body);
		const req = request({ host: "127.0.0.1", port, method, path, headers: { host: `localhost:${port}`, ...(data ? { "content-type": "application/json" } : {}), ...headers } }, (res) => {
			let text = "";
			res.on("data", (d) => (text += d));
			res.on("end", () => done({ status: res.statusCode ?? 0, headers: res.headers, body: text }));
		});
		req.on("error", fail);
		req.end(data);
	});
}

/** The headers a page's own fetch sends: its Origin, same-origin fetch metadata, and the page key. */
export const pageHeaders = (port: number, token: string, key?: string): Record<string, string> => ({
	origin: `http://localhost:${port}`,
	"sec-fetch-site": "same-origin",
	"sec-fetch-mode": "cors",
	"x-dash-token": token,
	...(key ? { "x-page-key": key } : {}),
});

/** The page key in a page's HTML. */
export const keyOf = (html: string) => JSON.parse(/<script type="application\/json" id="dash-boot">([^<]*)<\/script>/.exec(html)![1]!).key as string;

/** A nosedive that records its calls and answers as `answer` says (default: katy not worn, crud ok). */
export function fakeNosedive(answer: (args: string[], stdin?: string) => { code: number; out: string; err: string } | undefined = () => undefined) {
	const calls: { args: string[]; stdin?: string }[] = [];
	const run: Nosedive = (_cwd, args, stdin) => {
		calls.push({ args, ...(stdin === undefined ? {} : { stdin }) });
		const a = answer(args, stdin);
		if (a) return a;
		if (args[0] === "katy:presence") return { code: 1, out: "", err: "nosedive: no cape katy in this hero's config `capes`\n" };
		return { code: 0, out: "", err: "" };
	};
	return { run, calls };
}
