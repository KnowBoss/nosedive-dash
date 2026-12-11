import type { ActionCall } from "nosedive-core";
import { i0915d96639775279984ea6d17dc743dd } from "./i0915d96639775279984ea6d17dc743dd.ts";

export async function i01a262d5b2627dac8b5a25e157d1ee67(call: ActionCall): Promise<void> {
	switch (call.usage) {
		case "u0915d96639775279984ea6d17dc743dd": // stop
			return i0915d96639775279984ea6d17dc743dd(call.args, call.ctx);
		default:
			throw new Error(`stop has no impl for ${call.usage}`);
	}
}
