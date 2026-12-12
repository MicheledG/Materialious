import { error } from '@sveltejs/kit';
import { relay, requireUser } from '#lib/server/remote';

// The code a TV shows so a phone of another account can link to it.
export function POST({ locals, params }) {
	const userId = requireUser(locals);
	const minted = relay.mintPairing(userId, params.id);
	if (!minted) throw error(404, 'Not found');
	return Response.json(minted, { headers: { 'Cache-Control': 'no-store' } });
}
