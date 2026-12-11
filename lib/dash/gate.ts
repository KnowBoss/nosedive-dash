import { dashProblems } from "./doc.ts";

/**
 * The dates gate on `dash:dash`: throws, naming each problem, when the doc as crud will write it has no real `start` or
 * `end` day, or `end` before `start`. Nothing to check (a drop) passes. The rest of the meta is the schema's.
 */
export function datesGate(fm: Record<string, unknown> | undefined): void {
	if (!fm) return;
	const meta = (fm.meta && typeof fm.meta === "object" ? fm.meta : {}) as Record<string, unknown>;
	const problems = dashProblems(meta).filter((p) => /meta\.(start|end)\b/.test(p));
	if (problems.length) throw new Error(`dash: ${problems.join("; ")}`);
}
