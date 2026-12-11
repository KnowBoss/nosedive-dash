import type { ActionCall } from "nosedive-core";
import { i8b6ba2fdfa1d566c943a7fc55662ecde } from "./i8b6ba2fdfa1d566c943a7fc55662ecde.ts";

export async function i01a262d5b8dd7d19b79b3f838c394e90(call: ActionCall): Promise<void> {
	switch (call.usage) {
		case "u8b6ba2fdfa1d566c943a7fc55662ecde": // brij-mount
			return i8b6ba2fdfa1d566c943a7fc55662ecde(call.args, call.ctx);
		default:
			throw new Error(`brij-mount has no impl for ${call.usage}`);
	}
}
