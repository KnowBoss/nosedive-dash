import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import type { Ctx } from "nosedive-core";
import { holderFile } from "../lib/dash/server.ts";
import { call, core, dropHero, makeHero } from "../lib/dash/test-hero.ts";
import { i259767dc23ef5774a263c7a1ccab873f as foreground } from "./i259767dc23ef5774a263c7a1ccab873f.ts";

test("serve --foreground runs the page in this process, prints its link once it listens, and stops on SIGTERM", async () => {
	const hero = makeHero();
	const prev = process.env.DASH_NOSEDIVE;
	process.env.DASH_NOSEDIVE = JSON.stringify(core);
	try {
		const out: string[] = [];
		let listening!: () => void;
		const ready = new Promise<void>((ok) => (listening = ok));
		const ctx = { cwd: hero, out: (l: string) => (out.push(l), listening()), err: () => undefined, stdin: async () => "", capes: [] } as Ctx;
		const running = foreground({ foreground: true, port: "0" }, ctx);
		await ready;
		const line = JSON.parse(out[0]!);
		assert.equal(line.ok, true);
		assert.equal(line.pid, process.pid);
		const port = Number(line.port);
		assert.equal((await call(port, "GET", "/", { "x-dash-token": new URL(line.url).searchParams.get("t")! })).status, 200);
		assert.equal(existsSync(holderFile(hero)), true);
		process.emit("SIGTERM", "SIGTERM");
		await running;
		assert.equal(existsSync(holderFile(hero)), false);
	} finally {
		if (prev === undefined) delete process.env.DASH_NOSEDIVE;
		else process.env.DASH_NOSEDIVE = prev;
		dropHero(hero);
	}
});
