// The keyValue rows of the synced recommendation profile: `feedProfile.0` .. `feedProfile.N-1`
// and `feedProfile.n`. The server only accepts keys it knows, so the largest profile has to fit.
import { KEYVALUE_CHUNK, MAX_PROFILE_BYTES } from './engine/constants.js';

export const FEED_PROFILE_MAX_CHUNKS = Math.ceil(MAX_PROFILE_BYTES / KEYVALUE_CHUNK);

export const feedProfileKeys: string[] = [
	...Array.from({ length: FEED_PROFILE_MAX_CHUNKS }, (_, i) => `feedProfile.${i}`),
	'feedProfile.n'
];
