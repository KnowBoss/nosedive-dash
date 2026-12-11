// The dash page's editor: Milkdown (MIT), bundled from the pinned @milkdown/kit by `npm run vendor` into
// vendor/dash-editor.js, which dash serves at /vendor/dash-editor.js (no CDN, no build when it serves). preserveSource
// keeps every block the pilot didn't touch byte for byte, so opening and saving a dash unchanged writes no diff.
import { defaultValueCtx, Editor, editorViewCtx, editorViewOptionsCtx, preserveSourceCtx, remarkStringifyOptionsCtx, rootCtx } from "@milkdown/kit/core";
import { history, redoCommand, undoCommand } from "@milkdown/kit/plugin/history";
import { listener, listenerCtx } from "@milkdown/kit/plugin/listener";
import {
	commonmark,
	toggleEmphasisCommand,
	toggleInlineCodeCommand,
	toggleStrongCommand,
	wrapInBlockquoteCommand,
	wrapInBulletListCommand,
	wrapInHeadingCommand,
	wrapInOrderedListCommand,
	turnIntoTextCommand,
} from "@milkdown/kit/preset/commonmark";
import { gfm, toggleStrikethroughCommand } from "@milkdown/kit/preset/gfm";
import { callCommand, getMarkdown, replaceAll } from "@milkdown/kit/utils";

const COMMANDS = {
	bold: [toggleStrongCommand],
	italic: [toggleEmphasisCommand],
	strike: [toggleStrikethroughCommand],
	code: [toggleInlineCodeCommand],
	h2: [wrapInHeadingCommand, 2],
	h3: [wrapInHeadingCommand, 3],
	text: [turnIntoTextCommand],
	bullets: [wrapInBulletListCommand],
	numbers: [wrapInOrderedListCommand],
	quote: [wrapInBlockquoteCommand],
	undo: [undoCommand],
	redo: [redoCommand],
};

/**
 * Makes an editor in `root` holding `markdown`. `onChange(markdown)` runs after each edit the pilot makes. Answers
 * `{ markdown(), set(md), type(text, pos?), run(name), setEditable(bool), destroy() }`.
 */
async function create({ root, markdown, onChange, editable = true }) {
	let canEdit = editable;
	const editor = await Editor.make()
		.config((ctx) => {
			ctx.set(rootCtx, root);
			ctx.set(defaultValueCtx, markdown);
			ctx.set(preserveSourceCtx, true);
			ctx.update(remarkStringifyOptionsCtx, (o) => ({ ...o, bullet: "-", rule: "-" }));
			ctx.update(editorViewOptionsCtx, (o) => ({ ...o, editable: () => canEdit }));
			if (onChange) ctx.get(listenerCtx).markdownUpdated((_ctx, md, prev) => md !== prev && onChange(md));
		})
		.use(commonmark)
		.use(gfm)
		.use(history)
		.use(listener)
		.create();
	return {
		markdown: () => editor.action(getMarkdown()),
		set: (md) => editor.action(replaceAll(md)),
		// Types text at a document position (default: the selection), as the pilot would; the round-trip tests use it.
		type: (text, pos) =>
			editor.action((ctx) => {
				const view = ctx.get(editorViewCtx);
				const at = pos ?? view.state.selection.from;
				view.dispatch(view.state.tr.insertText(text, at));
			}),
		run: (name) => {
			const c = COMMANDS[name];
			if (!c) return false;
			const done = editor.action(callCommand(c[0].key, c[1]));
			editor.action((ctx) => ctx.get(editorViewCtx).focus());
			return done;
		},
		setEditable: (v) => {
			canEdit = Boolean(v);
			editor.action((ctx) => {
				const view = ctx.get(editorViewCtx);
				view.setProps({ editable: () => canEdit });
			});
		},
		destroy: () => editor.destroy(),
	};
}

globalThis.DashEditor = { create, commands: Object.keys(COMMANDS) };
