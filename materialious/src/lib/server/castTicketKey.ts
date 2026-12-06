import { deriveMediaTicketKey } from './mediaTicket';
import { castUpstreamAllows, type CastUpstreamPolicy } from './castMediaRules';

import { COOKIE_SECRET } from '$app/env/private';
import {
	PUBLIC_DEFAULT_COMPANION_INSTANCE,
	PUBLIC_DEFAULT_INVIDIOUS_INSTANCE
} from '$app/env/public';

import { error } from '@sveltejs/kit';

// The cast upstream policy and the key tickets are signed with. Kept out of
// `mediaTicket.ts` and `castMediaRules.ts` so those stay pure and `node --test`
// can drive them; both routes import this one module, so both agree.

let policy: CastUpstreamPolicy | undefined;

/**
 * The Invidious and companion instances this server was configured for, as
 * the app itself points at them. Every ticketed fetch must stay on one of
 * them; nothing a client sends widens the set.
 */
export function castPolicy(): CastUpstreamPolicy {
	policy ??= castUpstreamAllows([
		PUBLIC_DEFAULT_INVIDIOUS_INSTANCE,
		PUBLIC_DEFAULT_COMPANION_INSTANCE
	]);
	return policy;
}

let key: Buffer | undefined;

/**
 * The key every ticket is signed with: derived from `COOKIE_SECRET` with a
 * context of its own, so it can never stand in for a session cookie. A server
 * without a secret cannot mint or check a ticket — a configuration error, not
 * a request one.
 */
export function castTicketKey(): Buffer {
	if (!COOKIE_SECRET) throw error(500, 'COOKIE_SECRET is not set: media tickets cannot be signed');
	key ??= deriveMediaTicketKey(COOKIE_SECRET);
	return key;
}
