import assert from "node:assert/strict";
import { test } from "node:test";
import { runImpl } from "../lib/dash/test-hero.ts";
import { i8b6ba2fdfa1d566c943a7fc55662ecde as brijMount } from "./i8b6ba2fdfa1d566c943a7fc55662ecde.ts";

test("brij-mount prints one JSON line: version 1, the /dash path, its module in the cape and its title", async () => {
	const r = await runImpl(brijMount, process.cwd());
	assert.equal(r.failed, false);
	assert.deepEqual(r.json, { ok: true, version: 1, path: "/dash", module: "lib/dash/mount.ts", title: "Dash" });
});
