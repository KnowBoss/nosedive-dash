import type { ActionCall } from "nosedive-core";
import { i3690fd84b3b35a01b2643d29a58b28f9 } from "./i3690fd84b3b35a01b2643d29a58b28f9.ts";
import { i259767dc23ef5774a263c7a1ccab873f } from "./i259767dc23ef5774a263c7a1ccab873f.ts";

export async function i01a262d5b0307f9d9f0159316e3e89aa(call: ActionCall): Promise<void> {
	switch (call.usage) {
		case "u3690fd84b3b35a01b2643d29a58b28f9": // serve [--port <n>]
			return i3690fd84b3b35a01b2643d29a58b28f9(call.args, call.ctx);
		case "u259767dc23ef5774a263c7a1ccab873f": // serve --foreground [--port <n>]
			return i259767dc23ef5774a263c7a1ccab873f(call.args, call.ctx);
		default:
			throw new Error(`serve has no impl for ${call.usage}`);
	}
}
