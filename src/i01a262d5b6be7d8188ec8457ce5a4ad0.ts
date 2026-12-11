import type { ActionCall } from "nosedive-core";
import { i408ec6f5ce9f5a82b57afdb048a1bc22 } from "./i408ec6f5ce9f5a82b57afdb048a1bc22.ts";

export async function i01a262d5b6be7d8188ec8457ce5a4ad0(call: ActionCall): Promise<void> {
	switch (call.usage) {
		case "u408ec6f5ce9f5a82b57afdb048a1bc22": // current [--date <iso>]
			return i408ec6f5ce9f5a82b57afdb048a1bc22(call.args, call.ctx);
		default:
			throw new Error(`current has no impl for ${call.usage}`);
	}
}
