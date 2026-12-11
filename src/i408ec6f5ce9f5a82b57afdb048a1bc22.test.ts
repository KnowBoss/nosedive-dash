import assert from "node:assert/strict";
import { test } from "node:test";
import { currentDash } from "../lib/dash/current.ts";
import { DASH_CAPE_ID } from "../lib/dash/doc.ts";
import { commitAll, dropHero, git, id, makeHero, OTHER_HERO, runImpl, writeDash } from "../lib/dash/test-hero.ts";
import { i408ec6f5ce9f5a82b57afdb048a1bc22 as current } from "./i408ec6f5ce9f5a82b57afdb048a1bc22.ts";

// 2030-01-07 is a Monday; 2030-01-12T01:00Z is Friday 2030-01-11, 20:00 in New York, and already Saturday in UTC.
const FRIDAY_EVENING_NY = new Date("2030-01-12T01:00:00Z");

test("dash:current picks by the pilot doc's time zone, not UTC: a Friday evening in New York is still Friday", async () => {
	const hero = makeHero();
	try {
		writeDash(hero, { n: 1, start: "2030-01-07", end: "2030-01-11", title: "Week two" });
		commitAll(hero);
		const ny = currentDash(hero, { now: FRIDAY_EVENING_NY });
		assert.equal(ny.today, "2030-01-11");
		assert.deepEqual(ny.timezone, { zone: "America/New_York", pilot: "sam-lee", fallback: false });
		assert.deepEqual(ny.current, { id: id(1), path: `kb/${id(1)}.md`, name: "dash.2030-01-07", title: "Week two", start: "2030-01-07", end: "2030-01-11", daysLeft: 1 });
		assert.equal(ny.from?.ref, "main");
		assert.equal(ny.from?.commit, git(hero, "rev-parse", "HEAD"));
		// Another git user has no pilot doc: UTC, which says why, and it is Saturday there.
		git(hero, "config", "user.email", "someone@example.com");
		const utc = currentDash(hero, { now: FRIDAY_EVENING_NY });
		assert.equal(utc.today, "2030-01-12");
		assert.equal(utc.timezone.fallback, true);
		assert.match(utc.timezone.why!, /no pilot doc has meta\.git-email someone@example\.com/);
		assert.equal(utc.current, null);
		assert.equal(utc.last?.id, id(1));
		assert.equal(utc.next, null);
	} finally {
		dropHero(hero);
	}
});

test("a pilot doc without meta.timezone falls back to UTC and says so", () => {
	const hero = makeHero({ pilot: { email: "sam.lee@example.com" } });
	try {
		const a = currentDash(hero, { now: FRIDAY_EVENING_NY });
		assert.deepEqual(a.timezone, { zone: "UTC", pilot: "sam-lee", fallback: true, why: "your pilot doc (sam-lee) has no meta.timezone" });
	} finally {
		dropHero(hero);
	}
});

test("in the primary root: none (with the last and next), one, and an overlap, where the later start wins; other roots hold none", async () => {
	const hero = makeHero();
	try {
		writeDash(hero, { n: 1, start: "2030-01-07", end: "2030-01-11" });
		writeDash(hero, { n: 2, start: "2030-01-21", end: "2030-02-01" });
		// An effort root's directory is not the primary root's: a dash there is no dash of the hero.
		writeDash(hero, { n: 3, start: "2030-01-01", end: "2030-12-31", dir: "efforts/widget" });
		commitAll(hero);
		let r = (await runImpl(current, hero, { date: "2030-01-15" })).json;
		assert.equal(r.ok, true);
		assert.equal(r.current, null);
		assert.equal(r.last.id, id(1));
		assert.equal(r.next.id, id(2));
		r = (await runImpl(current, hero, { date: "2030-01-09" })).json;
		assert.equal(r.current.id, id(1));
		assert.equal(r.current.daysLeft, 3);
		writeDash(hero, { n: 4, start: "2030-01-09", end: "2030-01-23", title: "Overlapping" });
		commitAll(hero);
		r = (await runImpl(current, hero, { date: "2030-01-10" })).json;
		assert.equal(r.current.id, id(4));
		assert.deepEqual(r.overlaps.map((d: { id: string }) => d.id), [id(1)]);
		r = (await runImpl(current, hero, { date: "2030-01-21" })).json;
		assert.equal(r.current.id, id(2), "a later start wins");
		const bad = await runImpl(current, hero, { date: "Friday" });
		assert.equal(bad.failed, true);
		assert.equal(bad.json.code, "invalid");
	} finally {
		dropHero(hero);
	}
});

test("only the cape's kind counts: a hero's own legacy `dash` kind isn't a dash:dash", async () => {
	const hero = makeHero({ heroId: OTHER_HERO });
	try {
		writeDash(hero, { n: 1, start: "2030-01-07", end: "2030-01-11", owner: DASH_CAPE_ID, title: "The cape's" });
		writeDash(hero, { n: 2, start: "2030-01-07", end: "2030-01-11", name: "dash.legacy", legacy: { "week-of": "2030-01-07", start: "2030-01-07", end: "2030-01-11" } });
		commitAll(hero);
		const r = (await runImpl(current, hero, { date: "2030-01-08" })).json;
		assert.equal(r.current.id, id(1));
		assert.equal(r.overlaps, undefined);
	} finally {
		dropHero(hero);
	}
});

test("off the trunk, the trunk's tip as last fetched is read, not the branch's", async () => {
	const hero = makeHero({ origin: true });
	try {
		writeDash(hero, { n: 1, start: "2030-01-07", end: "2030-01-11", title: "On the trunk" });
		const trunk = commitAll(hero);
		git(hero, "push", "-q", "--no-verify", "origin", "main");
		git(hero, "fetch", "-q", "origin");
		git(hero, "switch", "-q", "-c", "feature");
		writeDash(hero, { n: 1, start: "2030-01-07", end: "2030-01-11", title: "On the branch" });
		writeDash(hero, { n: 2, start: "2030-01-08", end: "2030-01-09", title: "Branch only" });
		commitAll(hero);
		const r = (await runImpl(current, hero, { date: "2030-01-08" })).json;
		assert.equal(r.current.title, "On the trunk");
		assert.equal(r.overlaps, undefined);
		assert.deepEqual([r.from.ref, r.from.commit, r.from.checkout], ["origin/main", trunk, false]);
	} finally {
		dropHero(hero);
	}
});
