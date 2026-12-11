import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { start } from "../lib/dash/cli.ts";
import { pidAlive } from "../lib/dash/hero.ts";
import { core, dropHero, makeHero, runImpl } from "../lib/dash/test-hero.ts";
import { i0915d96639775279984ea6d17dc743dd as stop } from "./i0915d96639775279984ea6d17dc743dd.ts";
import { ia6fddf778408596d807467d534ef46c1 as status } from "./ia6fddf778408596d807467d534ef46c1.ts";

const SERVE_MAIN = fileURLToPath(new URL("../lib/dash/serve-main.ts", import.meta.url));

test("serve starts the page detached and prints its link; a second serve names the running one; stop stops it", async () => {
	const hero = makeHero();
	try {
		const launch = { command: process.execPath, args: [SERVE_MAIN, "--port", "0"] };
		const first = await start(hero, { launch, nosedive: core });
		assert.deepEqual([first.running, first.started], [true, true]);
		assert.match(String(first.url), /^http:\/\/localhost:\d+\/\?t=[\w-]{20,}$/);
		assert.ok(pidAlive(Number(first.pid)));
		const again = await start(hero, { launch, nosedive: core });
		assert.deepEqual([again.started, again.pid, again.url], [false, first.pid, first.url]);
		const st = (await runImpl(status, hero)).json;
		assert.deepEqual([st.running, st.pid, st.url], [true, first.pid, first.url]);
		const stopped = (await runImpl(stop, hero)).json;
		assert.deepEqual([stopped.stopped, stopped.pid], [true, first.pid]);
		assert.equal(pidAlive(Number(first.pid)), false);
		assert.deepEqual((await runImpl(status, hero)).json, { ok: true, running: false });
	} finally {
		dropHero(hero);
	}
});
