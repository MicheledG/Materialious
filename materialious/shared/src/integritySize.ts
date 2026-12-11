// The size of the integrity token YouTube hands back says how it judged the
// BotGuard answer: 64 or 65 bytes when trusted, 66 or 68 when YouTube will keep
// a new visitor waiting (stream protection status 2, about 70 seconds into a
// video). An untrusted answer can be asked for again with a fresh challenge;
// the smallest of a few tries is kept. Heuristic from TubeHaus
// (https://github.com/tubehaus, AGPL-3.0, server/sabr/botguard.mjs
// `makeJsdomMinter`); there it is measured on the `att/log` token, here it is
// read from GenerateIT's, so the sizes are logged to confirm the same bands
// hold (docs/PLAYBACK-CLIENTS.md).

/** Largest integrity token, in bytes, that counts as trusted. */
export const TRUSTED_INTEGRITY_BYTES = 65;

/** Tries per mint when the answer is not trusted (1 = never retry). */
export const DEFAULT_TRUST_ATTEMPTS = 2;
const MAX_TRUST_ATTEMPTS = 5;

/** Decoded size of a base64 (standard or URL-safe) token, or undefined if it is not base64. */
export function integrityTokenBytes(token: unknown): number | undefined {
	if (typeof token !== 'string' || token === '') return undefined;
	try {
		return atob(token.replace(/-/g, '+').replace(/_/g, '/')).length;
	} catch {
		return undefined;
	}
}

/** An unknown size is never held against a mint: only a measured one above the band is. */
export function isTrustedIntegritySize(bytes: number | undefined): boolean {
	return bytes === undefined || bytes <= TRUSTED_INTEGRITY_BYTES;
}

export function trustAttempts(
	configured: string | undefined = typeof process !== 'undefined'
		? process.env.PO_TOKEN_TRUST_ATTEMPTS
		: undefined
): number {
	const n = Number.parseInt(configured ?? '', 10);
	if (!Number.isFinite(n) || n < 1) return DEFAULT_TRUST_ATTEMPTS;
	return Math.min(n, MAX_TRUST_ATTEMPTS);
}

/**
 * Runs `attempt` until one is trusted or `attempts` are spent, keeping the one
 * with the smallest integrity token (the first on a tie).
 */
export async function mintPreferringTrusted<T extends { integrityBytes?: number }>(
	attempt: () => Promise<T>,
	attempts: number
): Promise<T> {
	let best: T | undefined;
	for (let i = 0; i < Math.max(1, attempts); i++) {
		const result = await attempt();
		if (!best || (result.integrityBytes ?? 0) < (best.integrityBytes ?? 0)) best = result;
		if (isTrustedIntegritySize(result.integrityBytes)) break;
	}
	return best!;
}
