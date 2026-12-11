import type { Args, Ctx } from "nosedive-core";
import { serveAction } from "../lib/dash/cli.ts";

/**
 * Starts the hero's dash page, detached until dash:stop or 30 idle minutes, and prints its link as one line of JSON
 *
 * Runs `dash:serve --foreground` detached and prints `{"ok":true,"running":true,"started":true,"url","port","pid","since"}` once it listens; one already running is left alone and named (`"started":false`).
 *
 * @param args What the usage matched: --port <n>, else the hero's fixed port.
 * @param ctx Where it runs, and how it prints.
 * @returns Nothing; it throws to fail.
 */
export async function i3690fd84b3b35a01b2643d29a58b28f9(args: Args, ctx: Ctx): Promise<void> {
	return serveAction(args, ctx);
}
