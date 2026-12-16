// Which video codecs the Tizen player may pick, and in what order.
//
// Left alone, Shaka 5 keeps one codec per resolution and frame rate: the one with the
// lowest bandwidth, then its own efficiency ranking (AV1, then VP9, then H.264). On a
// 2019 Samsung set that decodes H.264 and VP9 in hardware but not AV1, an engine that
// answers "yes" to AV1 would get a software decoder, and 1080p motion would stutter at
// full sharpness. So the order is named: H.264 first, VP9 second, AV1 only when it was
// asked for. Frame rates stay free: 60 fps variants are never filtered out here.
//
// No runtime imports: this module is unit tested with Node's type stripping.

export const TIZEN_CODEC_ORDER: readonly string[] = ['avc1', 'vp09'];

/** The codec families a stored order may name. */
const KNOWN = ['avc1', 'vp09', 'av01', 'hvc1'];

/**
 * An order stored by hand for a live A/B test (`localStorage.tvCodecOrder = 'vp09,avc1'`),
 * or undefined when it is empty or names no known codec.
 */
export function parseCodecOrder(stored: string | null | undefined): string[] | undefined {
	if (!stored) return undefined;
	const order = stored
		.split(/[\s,]+/)
		.map((part) => part.trim().toLowerCase())
		.filter((part) => KNOWN.includes(part));
	return order.length > 0 ? order : undefined;
}

/**
 * Shaka matches a preference against the start of a track's codec string, and YouTube's DASH
 * spells VP9 `vp9` where its format list says `vp09.00.40.08`: a `vp09` entry alone matched
 * nothing on the Q60 and the A/B test silently kept H.264. Both spellings are named, in place.
 */
export function withCodecAliases(order: readonly string[]): string[] {
	const named: string[] = [];
	for (const codec of order) named.push(...(codec === 'vp09' ? ['vp09', 'vp9'] : [codec]));
	return named;
}

/** Shaka's `preferredVideo` entries, highest priority first. */
export function tvVideoPreference(order: readonly string[]) {
	return withCodecAliases(order).map((codec) => ({
		label: '',
		role: '',
		language: '',
		codec,
		hdrLevel: '',
		layout: ''
	}));
}

/** True for a MIME type of a codec that is not in the order (only AV1 is ever refused). */
export function isRefusedMime(mimeType: string, order: readonly string[]): boolean {
	return /codecs\s*=\s*"?[^"]*\bav01\b/i.test(mimeType) && !order.includes('av01');
}

let guarded = false;

/**
 * Makes `MediaSource.isTypeSupported` answer "no" for AV1, so no part of the player
 * (Shaka's variant filter, the SABR adapter) can choose a codec the set decodes in software.
 */
export function guardRefusedCodecs(order: readonly string[]): void {
	if (guarded || typeof MediaSource === 'undefined') return;
	guarded = true;
	const original = MediaSource.isTypeSupported.bind(MediaSource);
	MediaSource.isTypeSupported = (mimeType: string) =>
		isRefusedMime(mimeType, order) ? false : original(mimeType);
}

/** The order for this TV: a stored override, else the default. */
export function tvCodecOrder(stored?: string | null): readonly string[] {
	return parseCodecOrder(stored) ?? TIZEN_CODEC_ORDER;
}
