import { error } from '@sveltejs/kit';
import { isOwnBackend } from '#lib/shared/index';
import { createQuickConnectPairing } from '#lib/server/quickConnect';
import z from 'zod';

const zPairing = z.object({
	publicKey: z.string().min(40).max(64)
});

// A device with no keyboard (the TV app) asks for a code of its own and shows
// it; a signed-in device then reads the receiver's key from the code's status
// and sends its credentials, as it does for a code it made itself.
//
// No captcha: the proof of work costs a TV minutes, and what it guards here is
// only a short-lived row, which the strictest per-address rate limit
// (hooks.server.ts) already bounds. Guessing a code is guarded where it always
// was: a signed-in device must name it, and a receiver cannot be registered twice.
export async function POST({ request }) {
	if (!isOwnBackend()?.internalAuth || !isOwnBackend()?.quickConnect) {
		throw error(500);
	}

	const body = zPairing.safeParse(await request.json());
	if (!body.success) throw error(400);

	return Response.json(await createQuickConnectPairing(body.data.publicKey));
}
