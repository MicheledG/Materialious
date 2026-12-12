import { error } from '@sveltejs/kit';
import { relay, requireUser } from '#lib/server/remote';

export function DELETE({ locals, params }) {
	const userId = requireUser(locals);
	if (!relay.revokeLinks(userId, params.id)) throw error(404, 'Not found');
	return new Response(null, { status: 204 });
}
