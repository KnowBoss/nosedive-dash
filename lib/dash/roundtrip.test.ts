import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { JSDOM } from "jsdom";
import { view } from "./app.ts";
import { newDash, saveDash } from "./save.ts";
import { findDoc } from "./store.ts";
import { coreNosedive, dropHero, git, makeHero, REPO } from "./test-hero.ts";

// The editor's round trip: a dash's body, edited by crud in every way crud edits one, goes into the page's editor (the
// committed Milkdown bundle, in jsdom) and comes back out byte for byte, and saving it unchanged writes nothing.

const nosedive = coreNosedive();
const BUNDLE = readFileSync(join(REPO, "vendor", "dash-editor.js"), "utf8");

type Ed = { markdown(): string; type(text: string, pos?: number): void; run(name: string): boolean; destroy(): void };
async function throughEditor(markdown: string, edit?: (ed: Ed, win: any) => void): Promise<string> {
	const dom = new JSDOM("<!doctype html><body><div id=e></div></body>", { runScripts: "outside-only", pretendToBeVisual: true });
	try {
		dom.window.eval(BUNDLE);
		const ed: Ed = await (dom.window as any).DashEditor.create({ root: dom.window.document.getElementById("e"), markdown });
		edit?.(ed, dom.window);
		return ed.markdown();
	} finally {
		dom.window.close();
	}
}

const SAMPLE = `# Dash: 2030-01-07 to 2030-01-11

The plan for this sprint. Ship the **alpha** of the widget, and keep \`ops\` quiet.
A second line of the same paragraph, hard-wrapped.

## Tier 1

- Widget alpha: finish the [settings page](../efforts/widget/01a30000-0000-7000-8000-000000000001.md) and its tests.
  - Nested: review it with design.
- Ticket [ABC-123](https://example.com/issues/123): fix the date picker.

1. Docs for \`widget:serve\`.
2. Clean up notes_with_underscores and dash.2030-w02.

> A quote, kept as is.

| Effort | Pilot |
| --- | --- |
| widget | sam-lee |

\`\`\`sh
nosedive dash:current
\`\`\`

---

* a star bullet, and *emphasis* with a bare URL: https://example.com/x
`;

test("docs edited by crud (--body, --section, --meta:*, --links) round-trip through the editor with no diff, and an unchanged save writes nothing", async () => {
	const hero = makeHero();
	try {
		const made = newDash(hero, { start: "2030-01-07", end: "2030-01-11", title: "Widget week" }, { nosedive });
		const id = made.id;
		const crud = (args: string[], stdin?: string) => {
			const r = nosedive(hero, ["crud", id, ...args], stdin);
			assert.equal(r.code, 0, r.err);
		};
		crud(["--body", "-"], SAMPLE);
		crud(["--section", "Notes", "-"], "- a note crud added\n- another, with a [link](https://example.com/n)\n");
		crud(["--section:Tier 1.Stretch", "-"], "Only if the alpha lands early.\n");
		crud(["--meta:efforts.widget", "sam-lee"]);
		crud(["--meta:title", "Widget week, again"]);
		crud(["--links", "-"], "https://example.com/issues/123:\n  rel: tier-1\n  note: the date picker\n");
		const file = join(hero, "kb", `${id}.md`);
		const before = readFileSync(file, "utf8");
		const at = git(hero, "rev-parse", "HEAD");
		const v = view({ main: hero, base: "/", nonce: "n", pageKey: "k", nosedive }, id);
		assert.ok(v.doc);
		const body = v.doc.body;
		assert.match(body, /^# Dash: 2030-01-07 to 2030-01-11\n/);
		assert.match(body, /### Stretch/);
		const out = await throughEditor(body);
		assert.equal(out, body, "the editor gives back the body it was given");
		const saved = saveDash(hero, { id, hash: v.doc.hash, body: out, title: v.doc.metaTitle, start: v.doc.start, end: v.doc.end, efforts: v.doc.efforts, links: v.doc.links.map(({ target, rel, note }) => ({ target, rel, ...(note ? { note } : {}) })) }, { nosedive });
		assert.equal(saved.saved, false);
		assert.equal(readFileSync(file, "utf8"), before, "no diff");
		assert.equal(git(hero, "rev-parse", "HEAD"), at, "no commit");
		assert.equal(git(hero, "status", "--porcelain"), "");
	} finally {
		dropHero(hero);
	}
});

test("an edit in the editor changes only the block it touches; saving it writes that and keeps the rest byte for byte", async () => {
	const hero = makeHero();
	try {
		const made = newDash(hero, { start: "2030-01-07", end: "2030-01-11" }, { nosedive });
		assert.equal(nosedive(hero, ["crud", made.id, "--body", "-"], SAMPLE).code, 0);
		const d = findDoc(hero, made.id)!;
		const body = d.body.replace(/^\n+/, "");
		// The pilot types into the title (position 1 is its first character).
		const out = await throughEditor(body, (ed) => ed.type("Our ", 1));
		const lines = (s: string) => s.split("\n");
		const changed = lines(out).filter((l, i) => l !== lines(body)[i]);
		assert.deepEqual(changed, ["# Our Dash: 2030-01-07 to 2030-01-11"], "only the block typed into changes");
		const r = saveDash(hero, { id: made.id, hash: d.hash, body: out }, { nosedive });
		assert.equal(r.saved, true);
		const diff = git(hero, "diff", "HEAD~1", "--", `kb/${made.id}.md`).split("\n").filter((l) => /^[+-](?![+-]{2})/.test(l));
		assert.deepEqual(diff, ["-# Dash: 2030-01-07 to 2030-01-11", "+# Our Dash: 2030-01-07 to 2030-01-11"]);
	} finally {
		dropHero(hero);
	}
});
