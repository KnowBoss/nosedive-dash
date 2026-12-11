import type { Args, Ctx } from "nosedive-core";
import { brijMountAction } from "../lib/dash/cli.ts";

/**
 * The brij mount contract for the dash page, version 1, as one line of JSON: its path, module and title
 *
 * `{"ok":true,"version":1,"path":"/dash","module":"lib/dash/mount.ts","title":"Dash"}`: the module exports `handle(req, res, ctx)` and `header(ctx)`.
 *
 * @param args What the usage matched: nothing.
 * @param ctx Where it runs, and how it prints.
 * @returns Nothing; it throws to fail.
 */
export async function i8b6ba2fdfa1d566c943a7fc55662ecde(args: Args, ctx: Ctx): Promise<void> {
	return brijMountAction(args, ctx);
}
