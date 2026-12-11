import assert from "node:assert/strict";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { newDash } from "./save.ts";
import { coreNosedive, dropHero, makeHero, REPO } from "./test-hero.ts";

// katy:effort --assign <dash> reads a dash's meta.efforts (katy's dashEfforts): a dash:dash doc written by crud through
// dash keeps the shape katy reads. katy comes from the pinned dev dependency, copied out of node_modules (node strips
// types only outside it).

test("katy's --assign reads meta.efforts from a dash:dash doc dash wrote", async () => {
	const from = join(REPO, "node_modules", "nosedive-katy", "lib", "katy");
	assert.ok(existsSync(join(from, "efforts.ts")), "npm ci installs nosedive-katy (a dev dependency)");
	const copy = mkdtempSync(join(tmpdir(), "dash-katy-"));
	cpSync(from, join(copy, "lib", "katy"), { recursive: true });
	cpSync(join(REPO, "node_modules", "nosedive-katy", "package.json"), join(copy, "package.json"));
	const hero = makeHero();
	try {
		const { dashEfforts } = (await import(join(copy, "lib", "katy", "efforts.ts"))) as { dashEfforts: (text: string) => Map<string, string> };
		const nosedive = coreNosedive();
		const first = newDash(hero, { start: "2030-01-14", end: "2030-01-18" }, { nosedive });
		const set = nosedive(hero, ["crud", first.id, "--meta", "-"], JSON.stringify({ efforts: { widget: "sam-lee", "date-picker": "ana-ruiz" } }));
		assert.equal(set.code, 0, set.err);
		// The next dash carries them, as New dash does.
		const next = newDash(hero, { start: "2030-01-21", end: "2030-01-25" }, { nosedive });
		for (const d of [first.id, next.id]) {
			const map = dashEfforts(readFileSync(join(hero, "kb", `${d}.md`), "utf8"));
			assert.deepEqual(Object.fromEntries(map), { widget: "sam-lee", "date-picker": "ana-ruiz" });
		}
	} finally {
		dropHero(hero);
		rmSync(copy, { recursive: true, force: true });
	}
});
