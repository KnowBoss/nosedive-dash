// Builds vendor/dash-editor.js from the pinned @milkdown/kit (devDependency) with the pinned esbuild: `npm run vendor`.
// The bundle is committed, since a cape's packages install with `npm ci --ignore-scripts` and dash serves no build of its
// own; vendor.test.ts rebuilds it and fails when the committed file differs.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const ENTRY = fileURLToPath(new URL("./editor-entry.js", import.meta.url));
export const OUT = fileURLToPath(new URL("../vendor/dash-editor.js", import.meta.url));

/** The bundle's text, as `npm run vendor` writes it. */
export async function bundle(): Promise<string> {
	const esbuild = await import("esbuild");
	const pkg = (name: string) => (JSON.parse(readFileSync(fileURLToPath(new URL(`../node_modules/${name}/package.json`, import.meta.url)), "utf8")) as { version: string }).version;
	const r = await esbuild.build({
		entryPoints: [ENTRY],
		bundle: true,
		minify: true,
		format: "iife",
		target: "es2022",
		legalComments: "eof",
		write: false,
		banner: { js: `/*! dash-editor: @milkdown/kit ${pkg("@milkdown/kit")} (MIT) and its dependencies, bundled by esbuild ${pkg("esbuild")}; see https://github.com/KnowBoss/nosedive-dash */` },
	});
	return r.outputFiles[0]!.text;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
	writeFileSync(OUT, await bundle());
	console.log(`wrote ${OUT}`);
}
