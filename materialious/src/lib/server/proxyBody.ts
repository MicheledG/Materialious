// How a proxied request body travels, and how the proxy reads it back.
//
// A protocol body — a SABR request is a protobuf — must reach the upstream byte
// for byte. A body that reaches the proxy as bytes is used as it arrived; one
// that a caller could only send as text is marked `__is_base64_encoded` and
// decoded here. The alphabet is decided by the text itself: a page writes the
// standard one (`btoa`, libsodium's `ORIGINAL`), and some a URL-safe one.
// Decoding with the wrong alphabet throws, and the SABR server then answers its
// caller with `sabr.malformed_config` for a body that never arrived.
//
// Pure, so it is unit tested with `node --test` (test/proxy-rules.test.ts).

/** The header a caller sets to say its body is base64 text. */
export const BASE64_MARKER = '__is_base64_encoded';

/** Whether every byte of `bytes` is ASCII, which base64 always is. */
export function isAsciiText(bytes: Uint8Array): boolean {
	for (const byte of bytes) if (byte > 0x7f) return false;
	return true;
}

/** Which of libsodium's alphabets `text` is written in. */
export function base64VariantsFor(
	text: string,
	variants: { ORIGINAL: number; URLSAFE: number; URLSAFE_NO_PADDING: number; ORIGINAL_NO_PADDING: number }
): number[] {
	// A writer that pads first, then one that does not.
	return /[-_]/.test(text)
		? [variants.URLSAFE, variants.URLSAFE_NO_PADDING]
		: [variants.ORIGINAL, variants.ORIGINAL_NO_PADDING];
}
