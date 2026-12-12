// Server side of the layout diagnostic (`/diag`, `?diag=1`): a rate limiter and a sanitiser, so
// the endpoint logs one bounded line and never anything the page did not measure itself.

const MAX_STRING = 400;
const MAX_DEPTH = 4;
const MAX_KEYS = 40;
const SECRET_KEY = /cookie|token|authorization|password|secret|session|key/i;

export const DIAG_LIMIT = 30;
export const DIAG_WINDOW_MS = 60_000;

const hits = new Map<string, number[]>();

/** True when `who` may log one more line: at most DIAG_LIMIT per minute. */
export function diagAllowed(who: string, now = Date.now()): boolean {
	const recent = (hits.get(who) ?? []).filter((at) => now - at < DIAG_WINDOW_MS);
	if (recent.length >= DIAG_LIMIT) {
		hits.set(who, recent);
		return false;
	}
	recent.push(now);
	hits.set(who, recent);
	if (hits.size > 500) {
		for (const [key, times] of hits) {
			if (times.every((at) => now - at >= DIAG_WINDOW_MS)) hits.delete(key);
		}
	}
	return true;
}

export function resetDiagLimiter(): void {
	hits.clear();
}

/** A bounded copy of `value`: plain data only, strings cut, secret-looking keys dropped. */
export function sanitizeDiag(value: unknown, depth = 0): unknown {
	if (value === null || typeof value === 'boolean') return value;
	if (typeof value === 'number') return Number.isFinite(value) ? value : null;
	if (typeof value === 'string') return value.slice(0, MAX_STRING);
	if (depth >= MAX_DEPTH) return undefined;
	if (Array.isArray(value)) {
		return value.slice(0, MAX_KEYS).map((item) => sanitizeDiag(item, depth + 1));
	}
	if (typeof value === 'object') {
		const out: Record<string, unknown> = {};
		for (const [key, item] of Object.entries(value as Record<string, unknown>).slice(0, MAX_KEYS)) {
			if (SECRET_KEY.test(key)) continue;
			const clean = sanitizeDiag(item, depth + 1);
			if (clean !== undefined) out[key.slice(0, 60)] = clean;
		}
		return out;
	}
	return undefined;
}

/** The one log line: `[diag] {json}`; the page's URL loses its query and fragment. */
export function diagLine(value: unknown): string {
	const clean = sanitizeDiag(value) as Record<string, unknown> | null;
	if (clean && typeof clean === 'object' && typeof clean.url === 'string') {
		clean.url = clean.url.split(/[?#]/)[0];
	}
	return `[diag] ${JSON.stringify(clean)}`;
}
