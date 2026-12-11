import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { test } from "node:test";
import { stoppedFile } from "../lib/dash/server.ts";
import { dropHero, makeHero, runImpl } from "../lib/dash/test-hero.ts";
import { ia6fddf778408596d807467d534ef46c1 as status } from "./ia6fddf778408596d807467d534ef46c1.ts";

test("status says the page isn't running, and that it stopped idle when it did; outside a hero it fails as JSON", async () => {
	const hero = makeHero();
	try {
		assert.deepEqual((await runImpl(status, hero)).json, { ok: true, running: false });
		mkdirSync(dirname(stoppedFile(hero)), { recursive: true });
		writeFileSync(stoppedFile(hero), JSON.stringify({ why: "idle", at: "2030-01-07T12:00:00.000Z", idleMinutes: 30 }));
		assert.deepEqual((await runImpl(status, hero)).json, { ok: true, running: false, stopped: { why: "idle", at: "2030-01-07T12:00:00.000Z", idleMinutes: 30 } });
		const outside = await runImpl(status, "/");
		assert.equal(outside.failed, true);
		assert.equal(outside.json.code, "no-hero");
	} finally {
		dropHero(hero);
	}
});
