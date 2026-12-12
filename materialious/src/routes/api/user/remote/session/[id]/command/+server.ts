import { error } from '@sveltejs/kit';
import { commandSchema } from '#lib/remote/protocol';
import { readJson, relay, requireUser } from '#lib/server/remote';

export async function POST({ locals, params, request, url }) {
	const userId = requireUser(locals);
	const command = commandSchema.safeParse(await readJson(request));
	if (!command.success) throw error(400, 'Invalid command');
	const result = relay.sendCommand(
		userId,
		params.id,
		command.data,
		url.searchParams.get('from') ?? ''
	);
	if (result === 'notfound') throw error(404, 'Not found');
	if (result === 'limited') throw error(429, 'Too many commands');
	return new Response(null, { status: 202 });
}
