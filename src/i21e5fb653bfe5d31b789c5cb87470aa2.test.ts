import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { parse } from "yaml";
import { migrate } from "../lib/dash/migrate.ts";
import { commitAll, dropHero, fakeNosedive, git, id, makeHero, OTHER_HERO, runImpl, writeDash } from "../lib/dash/test-hero.ts";
import { i21e5fb653bfe5d31b789c5cb87470aa2 as migrateUsage } from "./i21e5fb653bfe5d31b789c5cb87470aa2.ts";

const LEGACY_KIND = "01a30000-0000-7000-8000-0000000000aa";

/** A hero with its own open `dash` kind and three weekly dashes of it, as a hero kept them before the cape. */
function legacyHero(extra?: (hero: string) => void) {
	const hero = makeHero({ heroId: OTHER_HERO });
	writeFileSync(join(hero, ".nosedive", "kinds", `${LEGACY_KIND}.md`), `---\nkind: kind\nid: ${LEGACY_KIND}\nname: dash\ngist: "One week's team priorities; kept as history"\nmeta:\n  schema:\n    type: object\n---\n\n# Dash\n`);
	writeDash(hero, { n: 34, start: "", end: "", name: "dash.2030-w02", legacy: { "week-of": "2030-01-07" } });
	writeDash(hero, { n: 49, start: "", end: "", name: "dash.2030-w03", legacy: { "week-of": "2030-01-14", previous: `kb/${id(34)}.md` } });
	writeDash(hero, { n: 50, start: "", end: "", name: "dash.2030-w04", legacy: { "week-of": "2030-01-21", start: "2030-01-21", end: "2030-01-24", previous: `kb/${id(49)}.md`, efforts: { widget: "sam-lee" } } });
	extra?.(hero);
	commitAll(hero, "legacy dashes");
	return hero;
}

test("migrate re-kinds every legacy dash to dash:dash with its dates in one crud batch, then drops the hero's dash kind", () => {
	const hero = legacyHero();
	try {
		const fake = fakeNosedive();
		const r = migrate(hero, { nosedive: fake.run });
		assert.deepEqual(r.moved.map((m) => [m.name, m.start, m.end]), [
			["dash.2030-w02", "2030-01-07", "2030-01-11"],
			["dash.2030-w03", "2030-01-14", "2030-01-18"],
			["dash.2030-w04", "2030-01-21", "2030-01-24"],
		]);
		assert.equal(r.dropped, true);
		const crud = fake.calls.filter((c) => c.args[0] === "crud");
		assert.deepEqual(crud.map((c) => c.args), [["crud", "--batch", "-"], ["crud", "--drop", LEGACY_KIND, "--sure", "--hard"]]);
		assert.deepEqual(parse(crud[0]!.stdin!), [
			{ quid: id(34), kind: "dash:dash" },
			{ quid: id(34), meta: { start: "2030-01-07", end: "2030-01-11", "week-of": null } },
			{ quid: id(49), kind: "dash:dash" },
			{ quid: id(49), meta: { start: "2030-01-14", end: "2030-01-18", "week-of": null } },
			{ quid: id(50), kind: "dash:dash" },
			{ quid: id(50), meta: { "week-of": null } },
		]);
	} finally {
		dropHero(hero);
	}
});

test("migrate fails closed: one doc that won't validate and nothing is written, the kind kept, the doc named with why", async () => {
	const hero = legacyHero((h) => writeDash(h, { n: 51, start: "", end: "", name: "dash.2030-w05", legacy: { "week-of": "2030-01-28", color: "red" } }));
	try {
		const before = git(hero, "rev-parse", "HEAD");
		const fake = fakeNosedive();
		assert.throws(
			() => migrate(hero, { nosedive: fake.run }),
			(e: any) => e.code === "migration-refused" && /nothing migrated/.test(e.message) && e.details.failed.length === 1 && e.details.failed[0].name === "dash.2030-w05" && /meta\.color isn't a dash's/.test(e.details.failed[0].problems[0]),
		);
		assert.deepEqual(fake.calls, [], "neither crud nor katy ran");
		assert.equal(git(hero, "rev-parse", "HEAD"), before);
		assert.equal(git(hero, "status", "--porcelain"), "");
		assert.match(readFileSync(join(hero, "kb", `${id(51)}.md`), "utf8"), /^kind: dash$/m);
	} finally {
		dropHero(hero);
	}
});

test("a bad week-of, a missing date and an end before its start each refuse the whole migration", () => {
	for (const legacy of [{ "week-of": "the first week" }, {}, { "week-of": "2030-01-07", end: "2030-01-01" }]) {
		const hero = legacyHero((h) => writeDash(h, { n: 60, start: "", end: "", name: "dash.odd", legacy }));
		try {
			const fake = fakeNosedive();
			assert.throws(() => migrate(hero, { nosedive: fake.run }), (e: any) => e.code === "migration-refused" && e.details.failed.map((f: any) => f.name).join() === "dash.odd");
			assert.deepEqual(fake.calls, []);
		} finally {
			dropHero(hero);
		}
	}
});

test("--dry-run plans only; a dirty checkout or katy's Stop refuses; a hero with nothing legacy has nothing to do", async () => {
	const hero = legacyHero();
	try {
		const dry = await runImpl(migrateUsage, hero, { dryRun: true });
		assert.deepEqual([dry.json.ok, dry.json.dryRun, dry.json.moved.length, dry.json.dropped], [true, true, 3, false]);
		assert.equal(git(hero, "status", "--porcelain"), "");
		writeFileSync(join(hero, "stray.txt"), "x");
		const fake = fakeNosedive();
		assert.throws(() => migrate(hero, { nosedive: fake.run }), (e: any) => e.code === "dirty");
		git(hero, "clean", "-qf");
		const stop = fakeNosedive((a) => (a[0] === "katy:presence" ? { code: 0, out: '{"ok":true,"presence":"stop"}\n', err: "" } : undefined));
		assert.throws(() => migrate(hero, { nosedive: stop.run }), (e: any) => e.code === "stopped");
		// The current katy answers an object: Stop and a missing presence refuse, Here migrates.
		const answer = (out: string) => fakeNosedive((a) => (a[0] === "katy:presence" ? { code: 0, out, err: "" } : undefined));
		const stopObject = answer('{"ok":true,"presence":{"presence":"stop","since":"2030-01-08T10:00:00Z"}}\n');
		assert.throws(() => migrate(hero, { nosedive: stopObject.run }), (e: any) => e.code === "stopped" && /presence is stop/.test(e.message));
		const missing = answer('{"ok":true,"presence":{}}\n');
		assert.throws(() => migrate(hero, { nosedive: missing.run }), (e: any) => e.code === "stopped" && /unknown/.test(e.message));
		assert.deepEqual([...fake.calls, ...stop.calls, ...stopObject.calls, ...missing.calls].filter((c) => c.args[0] === "crud"), []);
		const here = answer('{"ok":true,"presence":{"presence":"here","since":"2030-01-08T10:00:00Z"}}\n');
		assert.equal(migrate(hero, { nosedive: here.run }).moved.length, 3);
		assert.equal(here.calls.filter((c) => c.args[0] === "crud").length, 2, "the re-kind batch and the kind's drop");
	} finally {
		dropHero(hero);
	}
	const plain = makeHero({ heroId: OTHER_HERO });
	try {
		assert.deepEqual(migrate(plain, { nosedive: fakeNosedive().run }), { kind: null, moved: [], dropped: false });
	} finally {
		dropHero(plain);
	}
});
