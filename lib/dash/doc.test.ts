import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { parse } from "yaml";
import { addDays, daysBetween, isIsoDate, todayIn } from "./dates.ts";
import { DASH_CAPE_ID, DASH_META, dashProblems, isDash, linkTargetProblem, parseDoc } from "./doc.ts";
import { KIND_ID, REPO } from "./test-hero.ts";

test("the kind's closed schema and dash's own check agree, and the kind links its dates gate", () => {
	const text = readFileSync(join(REPO, ".nosedive", "kinds", `${KIND_ID}.md`), "utf8");
	const fm = parse(/^---\n([\s\S]*?)\n---/.exec(text)![1]!) as { name: string; meta: { schema: { required: string[]; additionalProperties: boolean; properties: Record<string, unknown> } }; links: Record<string, { rel: string }>[] };
	assert.equal(fm.name, "dash");
	assert.deepEqual(fm.meta.schema.required, ["start", "end"]);
	assert.equal(fm.meta.schema.additionalProperties, false);
	assert.deepEqual(Object.keys(fm.meta.schema.properties), [...DASH_META]);
	const gate = Object.entries(fm.links[0]!)[0]!;
	assert.equal(gate[1].rel, "crud.gate");
	assert.match(readFileSync(join(REPO, gate[0]), "utf8"), /^name: dates$/m);
	const root = readFileSync(join(REPO, "kb", `${DASH_CAPE_ID}.md`), "utf8");
	assert.match(root, /^name: dash$/m, "worn as dash, so its kind reads dash:dash");
});

test("dates: real days only, inclusive arithmetic, and today in a zone", () => {
	assert.equal(isIsoDate("2030-02-28"), true);
	assert.equal(isIsoDate("2030-02-29"), false);
	assert.equal(isIsoDate("2032-02-29"), true);
	assert.equal(isIsoDate("2030-1-07"), false);
	assert.equal(addDays("2030-01-07", 4), "2030-01-11");
	assert.equal(addDays("2030-12-30", 3), "2031-01-02");
	assert.equal(daysBetween("2030-01-07", "2030-01-11"), 4);
	const t = new Date("2030-01-12T01:00:00Z");
	assert.deepEqual([todayIn("America/New_York", t), todayIn("UTC", t), todayIn("Asia/Tokyo", t)], ["2030-01-11", "2030-01-12", "2030-01-12"]);
});

test("a dash's meta: dates required and ordered, a short title, an efforts map, nothing else", () => {
	assert.deepEqual(dashProblems({ start: "2030-01-07", end: "2030-01-11", title: "Week", previous: "kb/x.md", efforts: { widget: "sam-lee" } }), []);
	assert.deepEqual(dashProblems({}), ["meta.start is required", "meta.end is required"]);
	assert.deepEqual(dashProblems({ start: "2030-01-11", end: "2030-01-07" }), ["meta.end (2030-01-07) comes before meta.start (2030-01-11)"]);
	assert.deepEqual(dashProblems({ start: "2030-01-07", end: "2030-01-07", "week-of": "2030-01-07" }), ["meta.week-of isn't a dash's (it holds start, end, title, previous, efforts)"]);
});

test("a link may name the hero's own docs or an https: URL, nothing else", () => {
	assert.equal(linkTargetProblem("kb/01a30000-0000-7000-8000-000000000001.md"), null);
	assert.equal(linkTargetProblem("efforts/widget/01a30000-0000-7000-8000-000000000001.md"), null);
	assert.equal(linkTargetProblem("https://example.com/issues/1"), null);
	for (const bad of ["http://example.com", "javascript:alert(1)", "file:///etc/passwd", "../x.md", "/abs.md", "kb/.hidden.md", "kb/x.txt", "other-repo:kb/x.md"]) assert.notEqual(linkTargetProblem(bad), null, bad);
});

test("which docs are dashes: the cape's kind by its canonical scope, never a hero's own `dash` kind", () => {
	const doc = (fm: string) => parseDoc(`---\n${fm}\n---\n\n# T\n`, "kb/x.md")!;
	assert.equal(isDash(doc(`kind: dash\nid: x\nscopes:\n  - ${DASH_CAPE_ID}:\n      canonical: true`), "01a30000-0000-7000-8000-0000000000f0"), true);
	assert.equal(isDash(doc("kind: dash:dash\nid: x"), "hero"), true);
	assert.equal(isDash(doc("kind: dash\nid: x"), "01a30000-0000-7000-8000-0000000000f0"), false, "the hero's own legacy kind");
	assert.equal(isDash(doc("kind: dash\nid: x"), DASH_CAPE_ID), true, "the cape's own repo");
	assert.equal(isDash(doc("kind: goal\nid: x"), DASH_CAPE_ID), false);
});
