import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";

// dash writes docs only through nosedive core (`nosedive crud`), so the kind's schema and gates run on every save, and
// reads katy's presence through katy's own command. It runs the nosedive it was started from: the action's own launcher
// (node, its flags and nosedive's cli), handed to a detached server in DASH_NOSEDIVE, else `nosedive` on the PATH.

/** How to run nosedive: a command and the arguments before the action's. */
export type Launcher = { command: string; args: string[] };
export type Run = { code: number; out: string; err: string };
/** Runs one nosedive command in a directory, with stdin. */
export type Nosedive = (cwd: string, args: string[], stdin?: string) => Run;

/** The nosedive running this process, when it runs as a nosedive action (its cli is `process.argv[1]`). */
export function selfLauncher(): Launcher | null {
	const cli = process.argv[1];
	return cli && existsSync(cli) ? { command: process.execPath, args: [...process.execArgv, cli] } : null;
}

/** The launcher in DASH_NOSEDIVE (JSON), else `nosedive` on the PATH. */
export function envLauncher(env: NodeJS.ProcessEnv = process.env): Launcher {
	try {
		const v = JSON.parse(env.DASH_NOSEDIVE ?? "") as Launcher;
		if (v && typeof v.command === "string" && Array.isArray(v.args)) return { command: v.command, args: v.args.map(String) };
	} catch {}
	return { command: "nosedive", args: [] };
}

export function nosediveWith(l: Launcher): Nosedive {
	return (cwd, args, stdin) => {
		const r = spawnSync(l.command, [...l.args, ...args], { cwd, input: stdin ?? "", encoding: "utf8", windowsHide: true, env: { ...process.env, NOSEDIVE_HERO: cwd }, maxBuffer: 64 * 1024 * 1024 });
		return { code: r.status ?? 1, out: r.stdout ?? "", err: (r.stderr ?? "") + (r.error ? String(r.error.message) : "") };
	};
}

/** The pilot's presence as katy has it, or why it couldn't be read; `worn: false` when the hero doesn't wear katy. */
export type Presence = { worn: false } | { worn: true; presence: string } | { worn: true; presence: null; why: string };

/**
 * katy's presence (`katy:presence`): `stop` refuses a save. A hero without katy has none. When katy is worn but its
 * answer can't be read, the presence is unknown and a save is refused (fail closed).
 */
export function katyPresence(nosedive: Nosedive, main: string): Presence {
	const r = nosedive(main, ["katy:presence"]);
	const line = r.out.split("\n").find((l) => l.trim().startsWith("{"));
	if (!line) {
		// No JSON at all: nosedive refused the action itself. Only "no cape katy" means katy isn't worn; anything else (an
		// unbuilt katy, a crash) leaves the presence unknown.
		if (r.code !== 0 && /\bno cape katy\b/i.test(r.err)) return { worn: false };
		return { worn: true, presence: null, why: (r.err.trim().split("\n").pop() || `katy:presence exited ${r.code}`).slice(0, 300) };
	}
	try {
		const v = JSON.parse(line) as { ok?: boolean; presence?: unknown; error?: unknown };
		// An older katy answers `presence` as a string; the current one as an object with its own `presence` string.
		const p = v.presence;
		const presence = typeof p === "string" ? p : p && typeof p === "object" && typeof (p as { presence?: unknown }).presence === "string" ? (p as { presence: string }).presence : null;
		if (v.ok && presence !== null) return { worn: true, presence };
		return { worn: true, presence: null, why: String(v.error ?? "katy:presence answered no presence").slice(0, 300) };
	} catch {
		return { worn: true, presence: null, why: "katy:presence printed no JSON line" };
	}
}
