import type { Args, Ctx } from "nosedive-core";
import { currentAction } from "../lib/dash/cli.ts";

/**
 * The hero's current dash, the one whose dates hold the pilot's today, read from the trunk, as one line of JSON
 *
 * The dash whose dates hold today in the pilot doc's time zone (or `--date`), from the checkout on the trunk and from the trunk as last fetched off it: `{"ok":true,"current":{id,path,name,title,start,end,daysLeft},"today","timezone","from":{ref,commit,fetchedAt}}`, or `"current":null` with `last` and `next`.
 *
 * @param args What the usage matched: --date <iso>, a day to read in place of today.
 * @param ctx Where it runs, and how it prints.
 * @returns Nothing; it throws to fail.
 */
export async function i408ec6f5ce9f5a82b57afdb048a1bc22(args: Args, ctx: Ctx): Promise<void> {
	return currentAction(args, ctx);
}
