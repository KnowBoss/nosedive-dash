import type { GateCtx } from "nosedive-core";
import { datesGate } from "../lib/dash/gate.ts";

/**
 * Refuses a dash whose dates are not real calendar days, or whose end comes before its start
 *
 * Runs before crud writes a `dash:dash` doc (a mint, an edit, a kind change, a batch): the doc as it will be must have
 * `meta.start` and `meta.end` as real `YYYY-MM-DD` days, `end` on or after `start` (the kind's schema can't order them).
 * A drop passes.
 *
 * @param ctx What crud gives the gate: the doc as it was and as it will be.
 * @returns Nothing; it throws to refuse the write.
 */
export async function id0340429a938573980672dc2f13c14f9(ctx: GateCtx): Promise<void> {
	datesGate(ctx.after?.fm);
}
