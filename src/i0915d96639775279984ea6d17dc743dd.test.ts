import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { test } from "node:test";
import { holderFile } from "../lib/dash/server.ts";
import { dropHero, makeHero, runImpl } from "../lib/dash/test-hero.ts";
import { i0915d96639775279984ea6d17dc743dd as stop } from "./i0915d96639775279984ea6d17dc743dd.ts";

test("stop with no page running says so; a stale record is removed and named", async () => {
	const hero = makeHero();
	try {
		assert.deepEqual((await runImpl(stop, hero)).json, { ok: true, stopped: false, running: false, why: "dash isn't running for this hero" });
		const dead = Number(spawnSync(process.execPath, ["-e", "process.stdout.write(String(process.pid))"], { encoding: "utf8" }).stdout);
		mkdirSync(dirname(holderFile(hero)), { recursive: true });
		writeFileSync(holderFile(hero), JSON.stringify({ pid: dead, port: 48001, since: "2030-01-07T00:00:00Z" }));
		const r = (await runImpl(stop, hero)).json;
		assert.deepEqual([r.stopped, r.stale], [false, dead]);
		assert.equal(existsSync(holderFile(hero)), false);
	} finally {
		dropHero(hero);
	}
});
