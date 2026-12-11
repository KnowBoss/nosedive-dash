import type { Args, Ctx } from "nosedive-core";
import { stopAction } from "../lib/dash/cli.ts";

/**
 * Stops the hero's running dash page, if any, and prints what it stopped as one line of JSON
 *
 * SIGTERM to the pid in `.nosedive/local/dash/serve.json`, then waits for it (10 s): `{"ok":true,"stopped":true,"pid","port","since"}`, or `"stopped":false` with why when none runs.
 *
 * @param args What the usage matched: nothing.
 * @param ctx Where it runs, and how it prints.
 * @returns Nothing; it throws to fail.
 */
export async function i0915d96639775279984ea6d17dc743dd(args: Args, ctx: Ctx): Promise<void> {
	return stopAction(args, ctx);
}
