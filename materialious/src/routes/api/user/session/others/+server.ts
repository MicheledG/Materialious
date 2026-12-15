import { error } from '@sveltejs/kit';
import { isOwnBackend } from '#lib/shared/index';
import { revokeOtherSessions } from '#lib/server/session';
import { closeOtherStreams } from '#lib/server/remote';

// "Sign out of all other devices": every session of this account except the one
// asking ends, so each of those devices is refused on its next request. That
// covers the sessions Quick Connect handed to a TV or a second phone (they are
// ordinary sessions), and the open remote-control streams of the sessions that
// just ended, which are only checked when they open.
export async function DELETE({ locals }) {
	if (!isOwnBackend()?.internalAuth || !locals.userId || !locals.sessionId) throw error(401);

	const sessions = await revokeOtherSessions(locals.userId, locals.sessionId);
	const streams = closeOtherStreams(locals.userId, locals.sessionId);

	return Response.json({ sessions, streams }, { headers: { 'Cache-Control': 'no-store' } });
}
