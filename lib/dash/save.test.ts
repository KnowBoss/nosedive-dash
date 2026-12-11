import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { parseDoc } from "./doc.ts";
import { newDash, saveDash } from "./save.ts";
import { findDoc } from "./store.ts";
import { commitAll, coreNosedive, dropHero, fakeNosedive, git, makeHero } from "./test-hero.ts";

const nosedive = coreNosedive();

/** A hero with one dash minted by core's crud, its title, efforts and a link set. */
function heroWithDash() {
	const hero = makeHero({ origin: true });
	git(hero, "push", "-q", "--no-verify", "origin", "main");
	const made = newDash(hero, { start: "2030-01-07", end: "2030-01-11", title: "Widget week" }, { nosedive });
	writeFileSync(join(hero, "kb", "goal.md"), "---\nkind: goal\nid: 01a30000-0000-7000-8000-000000000777\nname: widget\ngist: Ship the widget\n---\n\n# Ship the widget\n");
	commitAll(hero, "a goal");
	const d = findDoc(hero, made.id)!;
	const r = saveDash(hero, { id: made.id, hash: d.hash, efforts: { widget: "sam-lee" }, links: [{ target: "kb/goal.md", rel: "tier-1", note: "the alpha" }] }, { nosedive });
	assert.equal(r.saved, true);
	return { hero, id: made.id };
}

const text = (hero: string, id: string) => readFileSync(join(hero, "kb", `${id}.md`), "utf8");
const head = (hero: string) => git(hero, "rev-parse", "HEAD");

test("a save goes through nosedive crud as one local commit, and keeps meta.title and meta.efforts", () => {
	const { hero, id } = heroWithDash();
	try {
		const before = findDoc(hero, id)!;
		const originMain = git(hero, "rev-parse", "origin/main");
		const r = saveDash(hero, { id, hash: before.hash, body: "# Dash: 2030-01-07 to 2030-01-11\n\nShip the widget's alpha.\n" }, { nosedive });
		assert.equal(r.saved, true);
		assert.equal(r.commit, head(hero));
		assert.equal(git(hero, "log", "-1", "--format=%s"), "crud: body");
		assert.equal(git(hero, "status", "--porcelain"), "");
		assert.equal(git(hero, "rev-parse", "origin/main"), originMain, "nothing is pushed");
		const after = parseDoc(text(hero, id), `kb/${id}.md`)!;
		assert.equal(after.meta.title, "Widget week");
		assert.deepEqual(after.meta.efforts, { widget: "sam-lee" });
		assert.deepEqual(after.links, [{ target: "kb/goal.md", rel: "tier-1", note: "the alpha" }]);
		assert.match(after.body, /Ship the widget's alpha\./);
		assert.equal(r.hash, after.hash);
		// Links and efforts change by patch: a note dropped, a URL added, an effort removed, the title cleared.
		const r2 = saveDash(hero, { id, hash: r.hash, title: null, efforts: {}, links: [{ target: "kb/goal.md", rel: "tier-2" }, { target: "https://example.com/issues/12", rel: "tier-3", note: "stretch" }] }, { nosedive });
		const again = parseDoc(text(hero, id), `kb/${id}.md`)!;
		assert.equal(r2.saved, true);
		assert.equal(again.meta.title, undefined);
		assert.equal(again.meta.efforts, undefined);
		assert.deepEqual(again.links, [{ target: "kb/goal.md", rel: "tier-2" }, { target: "https://example.com/issues/12", rel: "tier-3", note: "stretch" }]);
		assert.equal(git(hero, "log", "-1", "--format=%s"), "crud: meta, links");
	} finally {
		dropHero(hero);
	}
});

test("a save is refused, with nothing written, when the main checkout is dirty, off the trunk or mid-operation", () => {
	const { hero, id } = heroWithDash();
	try {
		const d = findDoc(hero, id)!;
		const fake = fakeNosedive();
		const tryIt = () => saveDash(hero, { id, hash: d.hash, body: "# Changed\n" }, { nosedive: fake.run });
		// .nosedive/local/ doesn't count.
		mkdirSync(join(hero, ".nosedive", "local"), { recursive: true });
		writeFileSync(join(hero, ".nosedive", "local", "note.md"), "mine\n");
		writeFileSync(join(hero, "stray.txt"), "x\n");
		assert.throws(tryIt, (e: any) => e.code === "dirty" && /stray\.txt/.test(e.message));
		git(hero, "add", "stray.txt");
		assert.throws(tryIt, (e: any) => e.code === "dirty");
		git(hero, "rm", "-q", "--cached", "stray.txt");
		git(hero, "clean", "-q", "-f", "stray.txt");
		git(hero, "switch", "-q", "-c", "feature");
		assert.throws(tryIt, (e: any) => e.code === "off-trunk" && /on feature, not main/.test(e.message) && /git -C .* switch main/.test(e.message));
		git(hero, "switch", "-q", "--detach", "main");
		assert.throws(tryIt, (e: any) => e.code === "off-trunk" && /detached HEAD/.test(e.message));
		git(hero, "switch", "-q", "main");
		writeFileSync(join(git(hero, "rev-parse", "--git-dir").replace(/^(?!\/)/, `${hero}/`), "MERGE_HEAD"), `${head(hero)}\n`);
		assert.throws(tryIt, (e: any) => e.code === "in-progress" && /a merge/.test(e.message));
		assert.deepEqual(fake.calls.filter((c) => c.args[0] === "crud"), [], "crud never ran");
		assert.equal(text(hero, id), readFileSync(join(hero, "kb", `${id}.md`), "utf8"));
	} finally {
		dropHero(hero);
	}
});

test("katy's Stop presence refuses a save; an unreadable presence refuses too (fail closed)", () => {
	const { hero, id } = heroWithDash();
	try {
		const d = findDoc(hero, id)!;
		const stop = fakeNosedive((args) => (args[0] === "katy:presence" ? { code: 0, out: '{"ok":true,"presence":"stop","since":"2030-01-08T10:00:00Z"}\n', err: "" } : undefined));
		assert.throws(() => saveDash(hero, { id, hash: d.hash, body: "# X\n" }, { nosedive: stop.run }), (e: any) => e.code === "stopped");
		const broken = fakeNosedive((args) => (args[0] === "katy:presence" ? { code: 1, out: "", err: "nosedive: katy crashed\n" } : undefined));
		assert.throws(() => saveDash(hero, { id, hash: d.hash, body: "# X\n" }, { nosedive: broken.run }), (e: any) => e.code === "presence-unknown");
		const here = fakeNosedive((args) => (args[0] === "katy:presence" ? { code: 0, out: '{"ok":true,"presence":"here"}\n', err: "" } : undefined));
		assert.equal(saveDash(hero, { id, hash: d.hash }, { nosedive: here.run }).saved, false);
		assert.deepEqual([...stop.calls, ...broken.calls].filter((c) => c.args[0] === "crud"), []);
	} finally {
		dropHero(hero);
	}
});

test("the current katy's object presence reads the same: Here saves, Stop and a missing presence refuse", () => {
	const { hero, id } = heroWithDash();
	try {
		const answer = (out: string) => fakeNosedive((args, stdin) => (args[0] === "katy:presence" ? { code: 0, out, err: "" } : nosedive(hero, args, stdin)));
		const stop = answer('{"ok":true,"presence":{"presence":"stop","since":"2030-01-08T10:00:00Z"}}\n');
		assert.throws(() => saveDash(hero, { id, hash: findDoc(hero, id)!.hash, body: "# X\n" }, { nosedive: stop.run }), (e: any) => e.code === "stopped");
		const missing = answer('{"ok":true,"presence":{}}\n');
		assert.throws(() => saveDash(hero, { id, hash: findDoc(hero, id)!.hash, body: "# X\n" }, { nosedive: missing.run }), (e: any) => e.code === "presence-unknown");
		assert.deepEqual([...stop.calls, ...missing.calls].filter((c) => c.args[0] === "crud"), []);
		const here = answer('{"ok":true,"presence":{"presence":"here","since":"2030-01-08T10:00:00Z"}}\n');
		const r = saveDash(hero, { id, hash: findDoc(hero, id)!.hash, body: "# Dash\n\nSaved while Here.\n" }, { nosedive: here.run });
		assert.equal(r.saved, true);
		assert.match(text(hero, id), /Saved while Here\./);
	} finally {
		dropHero(hero);
	}
});

test("a doc changed on disk since the page loaded it is refused as a conflict, with its new version to show beside the edits", () => {
	const { hero, id } = heroWithDash();
	try {
		const loaded = findDoc(hero, id)!;
		// Someone else's crud lands first.
		const other = nosedive(hero, ["crud", id, "--section", "Notes", "-"], "Theirs.\n");
		assert.equal(other.code, 0, other.err);
		const at = head(hero);
		assert.throws(
			() => saveDash(hero, { id, hash: loaded.hash, body: "# Dash: 2030-01-07 to 2030-01-11\n\nMine.\n" }, { nosedive }),
			(e: any) => e.code === "conflict" && e.status === 409 && /changed since you opened it/.test(e.message) && /Theirs\./.test(e.details.doc.body) && e.details.doc.hash !== loaded.hash,
		);
		assert.equal(head(hero), at, "nothing written");
		assert.doesNotMatch(text(hero, id), /Mine\./);
	} finally {
		dropHero(hero);
	}
});

test("meta and links that wouldn't validate are refused before crud runs", () => {
	const { hero, id } = heroWithDash();
	try {
		const d = findDoc(hero, id)!;
		const fake = fakeNosedive();
		const bad = (input: object, re: RegExp) => assert.throws(() => saveDash(hero, { id, hash: d.hash, ...input }, { nosedive: fake.run }), (e: any) => e.code === "invalid" && re.test(e.message));
		bad({ end: "2030-01-01" }, /meta\.end \(2030-01-01\) comes before meta\.start/);
		bad({ links: [{ target: "http://example.com/x", rel: "tier-1" }] }, /only the hero's own docs or https: URLs/);
		bad({ links: [{ target: "../outside.md", rel: "tier-1" }] }, /isn't one of the hero's docs/);
		bad({ links: [{ target: "kb/missing.md", rel: "tier-1" }] }, /isn't a plain file in the hero's checkout/);
		bad({ links: [{ target: "kb/goal.md", rel: "parent.feat" }] }, /isn't a tier/);
		bad({ title: "x".repeat(81) }, /meta\.title must be 1 to 80/);
		bad({ efforts: { "Not An Effort": "sam" } }, /isn't an effort name/);
		assert.deepEqual(fake.calls.filter((c) => c.args[0] === "crud"), []);
	} finally {
		dropHero(hero);
	}
});

test("New dash mints dash.<start> through crud, carrying the previous dash and its efforts, and refuses a second for the same start", () => {
	const { hero, id } = heroWithDash();
	try {
		const made = newDash(hero, { start: "2030-01-14", end: "2030-01-18" }, { nosedive });
		const doc = parseDoc(text(hero, made.id), `kb/${made.id}.md`)!;
		assert.equal(doc.name, "dash.2030-01-14");
		assert.equal(doc.title, "Dash: 2030-01-14 to 2030-01-18");
		assert.deepEqual(doc.meta, { start: "2030-01-14", end: "2030-01-18", previous: `kb/${id}.md`, efforts: { widget: "sam-lee" } });
		assert.throws(() => newDash(hero, { start: "2030-01-14", end: "2030-01-20" }, { nosedive }), (e: any) => e.code === "exists");
		assert.throws(() => newDash(hero, { start: "2030-01-25", end: "2030-01-21" }, { nosedive }), (e: any) => e.code === "invalid");
		assert.deepEqual(made.overlaps, []);
		const overlap = newDash(hero, { start: "2030-01-17", end: "2030-01-24" }, { nosedive });
		assert.deepEqual(overlap.overlaps.map((o) => o.name), ["dash.2030-01-14"]);
	} finally {
		dropHero(hero);
	}
});
