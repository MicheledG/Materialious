// A random UUID for the browser, without assuming `crypto.randomUUID`.
//
// The TV's Chromium 69 has `crypto.getRandomValues` and no `crypto.randomUUID`
// (Chrome 92), which the default build calls directly. This is the pure part of
// that, free of browser and SvelteKit imports, so it can be unit tested with
// `node --test`.

/** The `<uuid>` of a UUID version 4, from 16 random bytes. */
export function formatUuidV4(bytes: ArrayLike<number>): string {
	if (bytes.length !== 16) throw new RangeError('a UUID v4 is made of 16 bytes');

	// Version 4 and the RFC 4122 variant, as the spec sets them.
	const hex = Array.from(bytes, (byte, index) => {
		if (index === 6) byte = (byte & 0x0f) | 0x40;
		else if (index === 8) byte = (byte & 0x3f) | 0x80;
		return byte.toString(16).padStart(2, '0');
	}).join('');

	return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * `crypto.randomUUID()` where the browser has it; otherwise a version 4 UUID
 * from `crypto.getRandomValues`, or, with no Web Crypto at all, from
 * `Math.random` — which says nothing about the id being secret, and every caller
 * here only needs it unique.
 */
export function randomUuid(): string {
	const webCrypto = globalThis.crypto;
	if (typeof webCrypto?.randomUUID === 'function') return webCrypto.randomUUID();

	const bytes = new Uint8Array(16);
	if (typeof webCrypto?.getRandomValues === 'function') webCrypto.getRandomValues(bytes);
	else for (let index = 0; index < bytes.length; index++) bytes[index] = Math.random() * 256;

	return formatUuidV4(bytes);
}
