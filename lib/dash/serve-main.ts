// Runs the dash page from this checkout, without nosedive in front: `node lib/dash/serve-main.ts [--port <n>] [--idle-ms <n>]`
// in a hero. What tests and a preview of a branch run; a hero runs `dash:serve`. Writes go through DASH_NOSEDIVE (JSON
// `{command, args}`), else `nosedive` on the PATH.
import { envLauncher, nosediveWith } from "./nosedive.ts";
import { serve } from "./server.ts";

const arg = (name: string) => {
	const i = process.argv.indexOf(name);
	return i >= 0 ? process.argv[i + 1] : undefined;
};
try {
	const port = arg("--port");
	const idle = arg("--idle-ms");
	const s = await serve({ cwd: process.env.NOSEDIVE_HERO || process.cwd(), ...(port === undefined ? {} : { port: Number(port) }), ...(idle === undefined ? {} : { idleMs: Number(idle) }), nosedive: nosediveWith(envLauncher()), err: (l) => console.error(l) });
	console.log(JSON.stringify({ ok: true, url: s.url, port: s.port, pid: s.pid, since: s.since }));
	const bye = () => s.stop("signal");
	process.once("SIGTERM", bye);
	process.once("SIGINT", bye);
	console.error(`dash: stopped (${await s.done})`);
} catch (e) {
	const d = e as { message?: string; code?: string; status?: number };
	console.log(JSON.stringify({ ok: false, error: d.message ?? String(e), code: d.code ?? "failed", status: d.status ?? 500 }));
	process.exitCode = 1;
}
