import type { Args, Ctx } from "nosedive-core";
import { statusAction } from "../lib/dash/cli.ts";

/**
 * Whether the hero's dash page runs (its pid, port, link and since) or why it stopped, as one line of JSON
 *
 * `{"ok":true,"running":true,"url","port","pid","since"}`, or `{"ok":true,"running":false}` with `stopped` (`why: "idle"`) when it stopped itself.
 *
 * @param args What the usage matched: nothing.
 * @param ctx Where it runs, and how it prints.
 * @returns Nothing; it throws to fail.
 */
export async function ia6fddf778408596d807467d534ef46c1(args: Args, ctx: Ctx): Promise<void> {
	return statusAction(args, ctx);
}
