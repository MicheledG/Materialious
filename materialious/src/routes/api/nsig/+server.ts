import { answerNsigRequest, NsigService } from '@materialious/shared/nsig';
import { error, json } from '@sveltejs/kit';
import { isOwnBackend } from '#lib/shared/index';

// One service per process: the player script is fetched and analysed once per
// player id, not once per request.
const service = new NsigService();

// Solves YouTube's `n` challenge for clients with no JavaScript engine of their
// own (the native Android app). Authenticated like `/api/poToken`.
export async function POST({ request, locals }) {
	if (isOwnBackend()?.requireAuth && !locals.userId) {
		throw error(401);
	}

	let body: unknown;
	try {
		body = await request.json();
	} catch {
		throw error(400, 'Invalid request');
	}

	const answer = await answerNsigRequest(body, service);
	return json(answer.body, { status: answer.status });
}
