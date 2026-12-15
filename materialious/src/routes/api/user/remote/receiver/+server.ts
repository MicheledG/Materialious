import { error } from '@sveltejs/kit';
import type { ReceiverEvent } from '#lib/remote/protocol';
import { eventStream, relay, requireUser } from '#lib/server/remote';

// A receiver (the TV app) keeps this stream open: commands arrive on it.
export function GET({ locals, url, getClientAddress }) {
	const userId = requireUser(locals);
	const id = url.searchParams.get('id') ?? '';
	const name = url.searchParams.get('name') ?? '';
	if (!/^[A-Za-z0-9_-]{8,64}$/.test(id)) throw error(400, 'Invalid device id');

	return eventStream<ReceiverEvent>(
		getClientAddress(),
		(send) => relay.registerReceiver(userId, id, name, send),
		{ userId, sessionId: locals.sessionId }
	);
}
