import { deriveMediaTicketKey } from './mediaTicket';

import { COOKIE_SECRET } from '$app/env/private';

import { error } from '@sveltejs/kit';

// The process's media ticket key: `deriveMediaTicketKey(COOKIE_SECRET)`,
// computed once. Kept out of `mediaTicket.ts` so that module stays pure and
// `node --test` can drive it.

let castKey: Buffer | undefined;

/**
 * The key both routes sign and verify with. A server without a secret cannot
 * mint or check a ticket: that is a configuration error, not a request one.
 */
export function castTicketKey(): Buffer {
	if (!COOKIE_SECRET) throw error(500, 'COOKIE_SECRET is not set: media tickets cannot be signed');
	castKey ??= deriveMediaTicketKey(COOKIE_SECRET);
	return castKey;
}
