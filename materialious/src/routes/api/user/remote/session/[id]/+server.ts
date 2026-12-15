import type { SessionEvent } from '#lib/remote/protocol';
import { eventStream, relay, requireUser } from '#lib/server/remote';

// A controller's view of one receiver: its state, as it changes.
export function GET({ locals, params, getClientAddress, url }) {
	const userId = requireUser(locals);
	return eventStream<SessionEvent>(
		getClientAddress(),
		(send) => relay.attachController(userId, params.id, send, url.searchParams.get('name') ?? ''),
		{ userId, sessionId: locals.sessionId }
	);
}
