import { error, json } from '@sveltejs/kit';
import { isOwnBackend } from '#lib/shared/index';
import { diagAllowed, diagLine } from '#lib/server/diagLog';

// Receives the layout measurements of `/diag` and `?diag=1` and writes one `[diag]` line to the
// server console. Cookies, headers and tokens are never read; the rate limit is per session
// (per address without one): 30 lines a minute.
export async function POST({ request, locals, getClientAddress }) {
	if (isOwnBackend()?.requireAuth && !locals.userId) {
		throw error(401);
	}

	const who = locals.sessionId ? `s:${locals.sessionId}` : `ip:${getClientAddress()}`;
	if (!diagAllowed(who)) throw error(429, 'Too many requests');

	const text = await request.text();
	if (text.length > 16_000) throw error(413, 'Too large');
	let body: unknown;
	try {
		body = JSON.parse(text);
	} catch {
		throw error(400, 'Invalid request');
	}

	console.log(diagLine(body));
	return json({ ok: true });
}
