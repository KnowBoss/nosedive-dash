import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, readFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";

/** A failure dash reports as JSON: a stable `code` for programs, and an HTTP-like `status`. */
export class DashError extends Error {
	readonly code: string;
	readonly status: number;
	readonly details?: Record<string, unknown>;
	constructor(message: string, code: string, status = 400, details?: Record<string, unknown>) {
		super(message);
		this.code = code;
		this.status = status;
		if (details) this.details = details;
	}
}

/** One git call in `cwd`: whether it exited 0, and its trimmed stdout and stderr. */
export function git(cwd: string, ...args: string[]): { ok: boolean; out: string; err: string } {
	const res = spawnSync("git", ["-C", cwd, ...args], { encoding: "utf8", windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
	return { ok: res.status === 0, out: (res.stdout ?? "").trim(), err: (res.stderr ?? "").trim() };
}

/** The same, keeping stdout as git printed it (a file's text from `git show`). */
export function gitRaw(cwd: string, ...args: string[]): string | null {
	const res = spawnSync("git", ["-C", cwd, ...args], { encoding: "utf8", windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
	return res.status === 0 ? (res.stdout ?? "") : null;
}

/** The main checkout of the repo `cwd` is in, so dash started from any worktree serves the one hero. */
export function mainCheckout(cwd: string): string {
	const common = git(cwd, "rev-parse", "--path-format=absolute", "--git-common-dir");
	if (!common.ok) throw new DashError(`dash: ${cwd} is not in a git checkout. Run dash from the hero's checkout (or set NOSEDIVE_HERO).`, "no-hero");
	const dir = isAbsolute(common.out) ? common.out : resolve(cwd, common.out);
	if (basename(dir) === ".git") return dirname(dir);
	const top = git(cwd, "rev-parse", "--show-toplevel");
	return top.ok ? top.out : cwd;
}

/** The hero dash serves: `NOSEDIVE_HERO` when it names a directory, else `cwd`; its main checkout, which must be seeded. */
export function heroDir(cwd: string, env: NodeJS.ProcessEnv = process.env): string {
	const start = env.NOSEDIVE_HERO && isAbsolute(env.NOSEDIVE_HERO) && existsSync(env.NOSEDIVE_HERO) ? env.NOSEDIVE_HERO : cwd;
	const main = mainCheckout(start);
	if (!existsSync(join(main, ".nosedive", "config.yaml"))) throw new DashError(`dash: ${main} is not seeded with nosedive (no .nosedive/config.yaml).`, "no-hero");
	return main;
}

export const readText = (file: string): string | null => {
	try {
		return readFileSync(file, "utf8");
	} catch {
		return null;
	}
};

/** Whether a process is alive. */
export function pidAlive(pid: number): boolean {
	if (!Number.isInteger(pid) || pid <= 0) return false;
	try {
		process.kill(pid, 0);
		return true;
	} catch (e) {
		return (e as NodeJS.ErrnoException).code === "EPERM";
	}
}

/**
 * `rel` (hero-relative, `/`-separated) as a regular file inside the hero's checkout, or null: a symlink (itself or in any
 * folder of its path) is never followed, so a link target can't reach a file outside the hero.
 */
export function plainFile(main: string, rel: string): string | null {
	const parts = rel.split("/");
	let p = main;
	try {
		for (const [i, seg] of parts.entries()) {
			p = join(p, seg);
			const st = lstatSync(p);
			if (st.isSymbolicLink()) return null;
			if (i === parts.length - 1 ? !st.isFile() : !st.isDirectory()) return null;
		}
		return p;
	} catch {
		return null;
	}
}

/** Dash's own folder in the hero: `.nosedive/local/dash/` (gitignored), holding its token, `serve.json` and the last fetch. */
export const dashDir = (main: string) => join(main, ".nosedive", "local", "dash");
