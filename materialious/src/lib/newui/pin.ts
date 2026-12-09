// A PIN that locks a profile on this device. It is a lock for a shared tablet,
// not security: whoever can read the device storage can switch profile by hand.
//
// Pure and free of app, browser and SvelteKit imports, so it runs under
// `node --test`. It needs `crypto.subtle`, which browsers and Node have.

export type PinRecord = { salt: string; hash: string; iterations: number };
export type PinMap = Record<string, PinRecord>;

export const PIN_LENGTH = 4;
export const PIN_ITERATIONS = 100_000;
export const PIN_MAX_FAILURES = 3;
export const PIN_LOCKOUT_MS = 30_000;

export function isValidPin(pin: string): boolean {
	return new RegExp(`^[0-9]{${PIN_LENGTH}}$`).test(pin);
}

function toHex(bytes: Uint8Array): string {
	return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function fromHex(hex: string): Uint8Array {
	const bytes = new Uint8Array(hex.length / 2);
	for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
	return bytes;
}

async function derive(pin: string, salt: Uint8Array, iterations: number): Promise<string> {
	const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, [
		'deriveBits'
	]);
	const bits = await crypto.subtle.deriveBits(
		{ name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations },
		key,
		256
	);
	return toHex(new Uint8Array(bits));
}

/** Hashes a PIN with a fresh random salt. Throws on anything but four digits. */
export async function makePinRecord(
	pin: string,
	iterations = PIN_ITERATIONS,
	salt: Uint8Array = crypto.getRandomValues(new Uint8Array(16))
): Promise<PinRecord> {
	if (!isValidPin(pin)) throw new Error('A PIN is four digits');
	return { salt: toHex(salt), hash: await derive(pin, salt, iterations), iterations };
}

/** Whether `pin` opens `record`. The comparison does not stop at the first difference. */
export async function verifyPin(record: PinRecord | undefined, pin: string): Promise<boolean> {
	if (!record || !isValidPin(pin)) return false;
	const candidate = await derive(pin, fromHex(record.salt), record.iterations);
	if (candidate.length !== record.hash.length) return false;
	let diff = 0;
	for (let i = 0; i < candidate.length; i++) {
		diff |= candidate.charCodeAt(i) ^ record.hash.charCodeAt(i);
	}
	return diff === 0;
}

export function parsePins(raw: unknown): PinMap {
	let value = raw;
	if (typeof value === 'string') {
		try {
			value = JSON.parse(value);
		} catch {
			return {};
		}
	}
	if (!value || typeof value !== 'object' || Array.isArray(value)) return {};

	const pins: PinMap = {};
	for (const [id, record] of Object.entries(value as Record<string, unknown>)) {
		const r = record as Partial<PinRecord> | null;
		if (
			r &&
			typeof r.salt === 'string' &&
			typeof r.hash === 'string' &&
			typeof r.iterations === 'number' &&
			r.iterations > 0
		) {
			pins[id] = { salt: r.salt, hash: r.hash, iterations: r.iterations };
		}
	}
	return pins;
}

export function withPin(pins: PinMap, profileId: string, record: PinRecord): PinMap {
	return { ...pins, [profileId]: record };
}

export function withoutPin(pins: PinMap, profileId: string): PinMap {
	const next = { ...pins };
	delete next[profileId];
	return next;
}

export function hasPin(pins: PinMap, profileId: string): boolean {
	return Object.prototype.hasOwnProperty.call(pins, profileId);
}

/** Wrong tries in a row, and until when the next try must wait. */
export type PinAttempts = { failures: number; lockedUntil: number };

export const noAttempts: PinAttempts = { failures: 0, lockedUntil: 0 };

export function pinLockedFor(attempts: PinAttempts, now: number): number {
	return Math.max(0, attempts.lockedUntil - now);
}

/** The state after a try: a right one clears it, the third wrong one starts a wait. */
export function afterAttempt(attempts: PinAttempts, ok: boolean, now: number): PinAttempts {
	if (ok) return noAttempts;
	const failures = attempts.failures + 1;
	if (failures >= PIN_MAX_FAILURES) return { failures: 0, lockedUntil: now + PIN_LOCKOUT_MS };
	return { failures, lockedUntil: attempts.lockedUntil };
}
