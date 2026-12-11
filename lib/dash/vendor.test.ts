import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { bundle, OUT } from "../../scripts/vendor.ts";

test("the committed editor bundle is what `npm run vendor` builds from the pinned @milkdown/kit and esbuild", async () => {
	const committed = readFileSync(OUT, "utf8");
	assert.ok(committed === (await bundle()), "vendor/dash-editor.js is stale: run npm run vendor and commit it");
	assert.match(committed, /^\/\*! dash-editor: @milkdown\/kit 7\.25\.0 \(MIT\)/);
	assert.doesNotMatch(committed, /\beval\(|new Function\(/, "nothing a strict CSP would need 'unsafe-eval' for");
	assert.doesNotMatch(committed, /https?:\/\/(cdn|unpkg|esm\.sh|jsdelivr)/i, "no CDN");
});
