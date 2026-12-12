import { relay, requireUser } from '#lib/server/remote';

export function GET({ locals }) {
	const userId = requireUser(locals);
	return Response.json(
		{ receivers: relay.listReceivers(userId) },
		{ headers: { 'Cache-Control': 'no-store' } }
	);
}
