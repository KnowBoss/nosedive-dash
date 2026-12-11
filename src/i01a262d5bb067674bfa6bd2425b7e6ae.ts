import type { ActionCall } from "nosedive-core";
import { i21e5fb653bfe5d31b789c5cb87470aa2 } from "./i21e5fb653bfe5d31b789c5cb87470aa2.ts";

export async function i01a262d5bb067674bfa6bd2425b7e6ae(call: ActionCall): Promise<void> {
	switch (call.usage) {
		case "u21e5fb653bfe5d31b789c5cb87470aa2": // migrate [--dry-run]
			return i21e5fb653bfe5d31b789c5cb87470aa2(call.args, call.ctx);
		default:
			throw new Error(`migrate has no impl for ${call.usage}`);
	}
}
