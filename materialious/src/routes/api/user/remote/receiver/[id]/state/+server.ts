import { error } from '@sveltejs/kit';
import { stateSchema } from '#lib/remote/protocol';
import { readJson, relay, requireUser } from '#lib/server/remote';

export async function POST({ locals, params, request }) {
	const userId = requireUser(locals);
	const state = stateSchema.safeParse(await readJson(request));
	if (!state.success) throw error(400, 'Invalid state');
	const result = relay.publishState(userId, params.id, state.data);
	if (result === 'notfound') throw error(404, 'Not found');
	if (result === 'limited') throw error(429, 'Too many updates');
	return new Response(null, { status: 204 });
}
