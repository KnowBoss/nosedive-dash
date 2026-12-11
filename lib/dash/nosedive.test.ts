import assert from "node:assert/strict";
import { test } from "node:test";
import { katyPresence, type Nosedive } from "./nosedive.ts";

// katyPresence reads `katy:presence`: an older katy answers `presence` as a string, the current one as an object with a
// `presence` string. Both read the same; a missing or unreadable presence is unknown (a save or migrate refuses).

const answering = (out: string, code = 0, err = ""): Nosedive => (_cwd, args) => {
	assert.deepEqual(args, ["katy:presence"]);
	return { code, out, err };
};

test("katyPresence reads the string shape", () => {
	assert.deepEqual(katyPresence(answering('{"ok":true,"presence":"here","since":"2030-01-08T10:00:00Z"}\n'), "/x"), { worn: true, presence: "here" });
	assert.deepEqual(katyPresence(answering('{"ok":true,"presence":"stop"}\n'), "/x"), { worn: true, presence: "stop" });
});

test("katyPresence reads the object shape", () => {
	assert.deepEqual(katyPresence(answering('{"ok":true,"presence":{"presence":"here","since":"2030-01-08T10:00:00Z"}}\n'), "/x"), { worn: true, presence: "here" });
	assert.deepEqual(katyPresence(answering('{"ok":true,"presence":{"presence":"away"}}\n'), "/x"), { worn: true, presence: "away" });
	assert.deepEqual(katyPresence(answering('{"ok":true,"presence":{"presence":"stop","since":"2030-01-08T10:00:00Z"}}\n'), "/x"), { worn: true, presence: "stop" });
});

test("katyPresence leaves a missing or malformed presence unknown", () => {
	for (const out of ['{"ok":true}', '{"ok":true,"presence":null}', '{"ok":true,"presence":{}}', '{"ok":true,"presence":{"presence":3}}', '{"ok":true,"presence":42}', '{"ok":false,"presence":"here"}', '{"ok":false,"presence":{"presence":"here"}}']) {
		const p = katyPresence(answering(`${out}\n`), "/x");
		assert.equal(p.worn, true, out);
		assert.equal((p as { presence: unknown }).presence, null, out);
	}
});
