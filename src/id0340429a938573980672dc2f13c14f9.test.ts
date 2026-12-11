import assert from "node:assert/strict";
import { test } from "node:test";
import type { GateCtx } from "nosedive-core";
import { id0340429a938573980672dc2f13c14f9 as gate } from "./id0340429a938573980672dc2f13c14f9.ts";

const run = (meta: Record<string, unknown> | null) => gate({ after: meta === null ? undefined : { fm: { kind: "dash:dash", meta }, body: "" } } as unknown as GateCtx);

test("the dates gate: start and end required, real days, end on or after start; a one-day dash passes; a drop passes", async () => {
	await run({ start: "2030-01-07", end: "2030-01-11" });
	await run({ start: "2030-01-07", end: "2030-01-07" });
	await run(null);
	await assert.rejects(run({ start: "2030-01-11", end: "2030-01-07" }), /meta\.end \(2030-01-07\) comes before meta\.start \(2030-01-11\)/);
	await assert.rejects(run({ start: "2030-01-07" }), /meta\.end is required/);
	await assert.rejects(run({ end: "2030-01-07" }), /meta\.start is required/);
	await assert.rejects(run({ start: "2030-02-30", end: "2030-03-01" }), /meta\.start must be a calendar day/);
	await assert.rejects(run({ start: "next monday", end: "2030-03-01" }), /meta\.start must be a calendar day/);
});
