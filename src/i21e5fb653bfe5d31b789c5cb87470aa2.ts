import type { Args, Ctx } from "nosedive-core";
import { migrateAction } from "../lib/dash/cli.ts";

/**
 * Re-kinds a hero's own legacy dash docs to dash:dash and drops the hero's dash kind, failing closed, run by the pilot
 *
 * Validates every legacy doc first and writes nothing unless all pass, naming each that fails; then one `crud --batch` and `crud --drop` of the kind. `--dry-run` prints the plan only.
 *
 * @param args What the usage matched: --dry-run.
 * @param ctx Where it runs, and how it prints.
 * @returns Nothing; it throws to fail.
 */
export async function i21e5fb653bfe5d31b789c5cb87470aa2(args: Args, ctx: Ctx): Promise<void> {
	return migrateAction(args, ctx);
}
