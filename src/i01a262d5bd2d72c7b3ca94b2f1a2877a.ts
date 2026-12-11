import type { ActionCall } from "nosedive-core";
import { id0340429a938573980672dc2f13c14f9 } from "./id0340429a938573980672dc2f13c14f9.ts";

export async function i01a262d5bd2d72c7b3ca94b2f1a2877a(call: ActionCall): Promise<void> {
	switch (call.usage) {
		case "ud0340429a938573980672dc2f13c14f9": // +before crud dash
			return id0340429a938573980672dc2f13c14f9(call.gate!);
		default:
			throw new Error(`dates has no impl for ${call.usage}`);
	}
}
