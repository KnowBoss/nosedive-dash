import { spawn, spawnSync } from "node:child_process";
import { unlinkSync } from "node:fs";
import type { Args, Ctx } from "nosedive-core";
import { currentDash } from "./current.ts";
import { DashError, heroDir, pidAlive, readText } from "./hero.ts";
import { migrate } from "./migrate.ts";
import { MOUNT } from "./mount.ts";
import { envLauncher, type Launcher, nosediveWith, selfLauncher } from "./nosedive.ts";
import { holderFile, readHolder, readStopped, serve, tokenFile } from "./server.ts";

// dash's actions: each prints one line of JSON, `{"ok":true,...}`, or `{"ok":false,"error","code","status"}` with exit
// code 1. `dash:serve` starts the page detached; it runs until `dash:stop`, 30 idle minutes, or a restart.

/** A failure already printed as JSON: nosedive only turns it into exit code 1. */
export class DashFailed extends Error {}

export function failure(error: unknown): { ok: false; error: string; code: string; status: number; details?: Record<string, unknown> } {
	const e = error as Partial<DashError> & Error;
	return { ok: false, error: e?.message ?? String(error), code: typeof e?.code === "string" ? e.code : "failed", status: typeof e?.status === "number" ? e.status : 500, ...(e?.details ? { details: e.details } : {}) };
}

/** Runs one action and prints its answer as one line of JSON; a failure prints the failure line, then throws. */
export async function cli(run: () => Promise<Record<string, unknown>> | Record<string, unknown>, ctx: Ctx): Promise<void> {
	try {
		ctx.out(JSON.stringify({ ok: true, ...(await run()) }));
	} catch (error) {
		const failed = failure(error);
		ctx.out(JSON.stringify(failed));
		throw new DashFailed(failed.error);
	}
}

const portOf = (args: Args): number | undefined => {
	const v = args.port;
	if (v === undefined || v === false) return undefined;
	if (typeof v !== "string" || !/^\d+$/.test(v) || Number(v) > 65535) throw new DashError(`dash: --port takes a number, not ${String(v)}`, "invalid");
	return Number(v);
};

/** The page's link: its port and the hero's token. */
export function link(main: string, port: number): string {
	const token = readText(tokenFile(main))?.trim();
	return `http://localhost:${port}/${token ? `?t=${token}` : ""}`;
}

/** What runs a detached dash: this nosedive again, as `dash:serve --foreground`, in the hero. */
export function selfLaunch(port?: number): Launcher {
	const self = selfLauncher();
	if (!self) throw new DashError("dash: can't find the nosedive running this action to start the page with", "failed", 500);
	return { command: self.command, args: [...self.args, "dash:serve", "--foreground", ...(port === undefined ? [] : ["--port", String(port)])] };
}

/**
 * Starts the page detached, unless one runs for the hero already (then it says so, with its link): spawns `launch` in
 * its own session, waits for the first JSON line it prints (once it listens), and leaves it running.
 */
export async function start(main: string, opts: { port?: number; launch?: Launcher; nosedive?: Launcher; timeoutMs?: number } = {}): Promise<Record<string, unknown>> {
	const held = readHolder(main);
	if (held && pidAlive(held.pid)) return { running: true, started: false, url: link(main, held.port), port: held.port, pid: held.pid, since: held.since };
	const launch = opts.launch ?? selfLaunch(opts.port);
	const runner = opts.nosedive ?? selfLauncher() ?? envLauncher();
	const child = spawn(launch.command, launch.args, { cwd: main, env: { ...process.env, NOSEDIVE_HERO: main, DASH_NOSEDIVE: JSON.stringify(runner) }, detached: true, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
	let stdout = "";
	let stderr = "";
	const ready = await new Promise<Record<string, unknown>>((done, fail) => {
		const timer = setTimeout(() => {
			child.kill();
			fail(new DashError(`dash: it didn't start within ${Math.round((opts.timeoutMs ?? 30_000) / 1000)} s${stderr.trim() ? `: ${stderr.trim().split("\n").pop()}` : ""}`, "failed", 500));
		}, opts.timeoutMs ?? 30_000);
		child.stdout!.on("data", (d) => {
			stdout += d;
			for (const line of stdout.split("\n").slice(0, -1)) {
				let v: Record<string, unknown> | null = null;
				try {
					v = JSON.parse(line);
				} catch {
					continue;
				}
				if (!v || typeof v.ok !== "boolean") continue;
				clearTimeout(timer);
				if (v.ok) done(v);
				else fail(new DashError(String(v.error ?? "dash didn't start"), String(v.code ?? "failed"), Number(v.status) || 500));
				return;
			}
		});
		child.stderr!.on("data", (d) => (stderr += d));
		child.once("exit", (code) => {
			clearTimeout(timer);
			fail(new DashError(`dash: it exited (${code}) before it listened${stderr.trim() ? `: ${stderr.trim().split("\n").pop()}` : ""}`, "failed", 500));
		});
	});
	child.stdout!.destroy();
	child.stderr!.destroy();
	child.unref();
	const { ok: _ok, ...rest } = ready;
	return { running: true, started: true, ...rest };
}

/** `dash:serve [--port <n>]`: starts the page detached. */
export async function serveAction(args: Args, ctx: Ctx): Promise<void> {
	return cli(() => start(heroDir(ctx.cwd), { port: portOf(args) }), ctx);
}

/** `dash:serve --foreground [--port <n>]`: runs the page in this process until SIGTERM, Ctrl+C or 30 idle minutes. */
export async function foregroundAction(args: Args, ctx: Ctx): Promise<void> {
	let served: Awaited<ReturnType<typeof serve>>;
	try {
		const main = heroDir(ctx.cwd);
		const runner = process.env.DASH_NOSEDIVE ? envLauncher() : (selfLauncher() ?? envLauncher());
		served = await serve({ cwd: ctx.cwd === main ? main : ctx.cwd, port: portOf(args), nosedive: nosediveWith(runner), err: ctx.err });
	} catch (e) {
		ctx.out(JSON.stringify(failure(e)));
		throw new DashFailed((e as Error).message);
	}
	ctx.out(JSON.stringify({ ok: true, url: served.url, port: served.port, pid: served.pid, since: served.since }));
	const bye = () => served.stop("signal");
	process.once("SIGTERM", bye);
	process.once("SIGINT", bye);
	process.once("SIGHUP", bye);
	const why = await served.done;
	ctx.err(`dash: stopped (${why})`);
}

/** Whether `pid`'s command line is a dash server's (`dash:serve --foreground`, or `serve-main.ts`). */
export function isDashServer(pid: number): boolean {
	const r = spawnSync("ps", ["-o", "args=", "-p", String(pid)], { encoding: "utf8", windowsHide: true });
	const args = r.status === 0 ? r.stdout.trim() : "";
	return /\bdash:serve\b/.test(args) || /lib\/dash\/serve-main\.ts/.test(args);
}

/** `dash:stop`: SIGTERM to the running page's pid, then waits for it (10 s). */
export async function stopAction(_args: Args, ctx: Ctx): Promise<void> {
	return cli(async () => {
		const main = heroDir(ctx.cwd);
		const held = readHolder(main);
		if (!held) return { stopped: false, running: false, why: "dash isn't running for this hero" };
		if (!pidAlive(held.pid)) {
			try {
				unlinkSync(holderFile(main));
			} catch {}
			return { stopped: false, running: false, why: "dash isn't running for this hero", stale: held.pid };
		}
		// The record may be old and its pid reused by something else: signal it only when it is a dash server.
		if (!isDashServer(held.pid)) {
			try {
				unlinkSync(holderFile(main));
			} catch {}
			return { stopped: false, running: false, why: `pid ${held.pid} is not a dash server any more; its stale record is removed`, stale: held.pid };
		}
		process.kill(held.pid, "SIGTERM");
		const until = Date.now() + 10_000;
		while (pidAlive(held.pid) && Date.now() < until) await new Promise((r) => setTimeout(r, 100));
		if (pidAlive(held.pid)) throw new DashError(`dash: pid ${held.pid} outlived SIGTERM`, "still-running", 500);
		return { stopped: true, pid: held.pid, port: held.port, since: held.since };
	}, ctx);
}

/** `dash:status`: whether the page runs, its link; else whether it stopped idle. */
export async function statusAction(_args: Args, ctx: Ctx): Promise<void> {
	return cli(() => {
		const main = heroDir(ctx.cwd);
		const held = readHolder(main);
		if (held && pidAlive(held.pid)) return { running: true, url: link(main, held.port), port: held.port, pid: held.pid, since: held.since };
		const stopped = readStopped(main);
		return { running: false, ...(held ? { stale: held.pid } : {}), ...(stopped ? { stopped } : {}) };
	}, ctx);
}

/** `dash:current [--date <iso>]`: today's dash, as one line of JSON. */
export async function currentAction(args: Args, ctx: Ctx): Promise<void> {
	return cli(() => {
		const date = typeof args.date === "string" ? args.date : undefined;
		return currentDash(heroDir(ctx.cwd), date === undefined ? {} : { date }) as unknown as Record<string, unknown>;
	}, ctx);
}

/** `dash:brij-mount`: the mount contract, version 1. */
export async function brijMountAction(_args: Args, ctx: Ctx): Promise<void> {
	return cli(() => ({ ...MOUNT }), ctx);
}

/** `dash:migrate [--dry-run]`: moves the hero's own legacy dash docs to dash:dash and drops its dash kind, failing closed. */
export async function migrateAction(args: Args, ctx: Ctx): Promise<void> {
	return cli(() => {
		const main = heroDir(ctx.cwd);
		return migrate(main, { nosedive: nosediveWith(selfLauncher() ?? envLauncher()) }, { dryRun: args.dryRun === true });
	}, ctx);
}
