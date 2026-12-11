import type { ActionCall } from "nosedive-core";
import { ia6fddf778408596d807467d534ef46c1 } from "./ia6fddf778408596d807467d534ef46c1.ts";

export async function i01a262d5b49e7b85832aebe6045e51f1(call: ActionCall): Promise<void> {
	switch (call.usage) {
		case "ua6fddf778408596d807467d534ef46c1": // status
			return ia6fddf778408596d807467d534ef46c1(call.args, call.ctx);
		default:
			throw new Error(`status has no impl for ${call.usage}`);
	}
}
