import { error } from '@sveltejs/kit';
import { readJson, relay, requireUser } from '#lib/server/remote';

export async function POST({ locals, request, getClientAddress }) {
	const userId = requireUser(locals);
	const body = await readJson(request);
	const code = typeof body === 'object' && body !== null ? (body as { code?: unknown }).code : null;
	if (typeof code !== 'string' || code.length > 32) throw error(400, 'Invalid request');

	const result = relay.pair(userId, getClientAddress(), code);
	if (!result.ok) {
		throw error(result.reason === 'limited' ? 429 : 404, 'Code not valid');
	}
	return Response.json(
		{ id: result.id, name: result.name },
		{ headers: { 'Cache-Control': 'no-store' } }
	);
}
