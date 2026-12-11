import type { Args, Ctx } from "nosedive-core";
import { foregroundAction } from "../lib/dash/cli.ts";

/**
 * Runs the hero's dash page in this process until SIGTERM, Ctrl+C or 30 idle minutes
 *
 * Prints `{"ok":true,"url","port","pid","since"}` once it listens; idle for 30 minutes, it stops and records that it stopped idle.
 *
 * @param args What the usage matched: --port <n>, else the hero's fixed port.
 * @param ctx Where it runs, and how it prints.
 * @returns Nothing; it throws to fail.
 */
export async function i259767dc23ef5774a263c7a1ccab873f(args: Args, ctx: Ctx): Promise<void> {
	return foregroundAction(args, ctx);
}
