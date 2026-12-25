import { derived, get, writable, type Readable, type Writable } from 'svelte/store';
import { persist } from '@macfja/svelte-persistent-store';
import { createGlobalStorage } from '../stores/storage';
import { isTizenTv } from '../platform';
import { activeProfileIdStore, profilesStore } from '../profiles/store';
import {
	afterAttempt,
	hasPin,
	makePinRecord,
	noAttempts,
	parsePins,
	pinLockedFor,
	verifyPin,
	withPin,
	withoutPin,
	type PinAttempts,
	type PinMap
} from './pin';
import { shouldShowPicker, type Book } from './book';

// Device storage on purpose: the picker renders before any account is chosen,
// and switching profile must not flip the interface.
export const newInterfaceStore: Writable<boolean> = persist(
	writable(true),
	createGlobalStorage(),
	'newInterface'
);

/**
 * The new interface is on: the default since 2026-12-24, a device that turned it off
 * keeps its choice. A Tizen TV has an interface of its own, whatever the switch says.
 */
export const newInterfaceActive: Readable<boolean> = derived(
	newInterfaceStore,
	(on) => on && !isTizenTv()
);

export const pinsStore: Writable<PinMap> = writable(
	parsePins(createGlobalStorage().getValue('profilePins'))
);
pinsStore.subscribe((pins) => createGlobalStorage().setValue('profilePins', pins));

export function currentBook(): Book {
	return {
		profiles: get(profilesStore),
		activeId: get(activeProfileIdStore),
		pins: get(pinsStore)
	};
}

const CHOSEN_KEY = 'newUiChosen';
const UNLOCKED_KEY = 'newUiUnlocked';
const ATTEMPTS_KEY = 'newUiPinAttempts';

function readSession<T>(key: string, fallback: T): T {
	try {
		const raw = sessionStorage.getItem(key);
		return raw ? (JSON.parse(raw) as T) : fallback;
	} catch {
		return fallback;
	}
}

function writeSession(key: string, value: unknown): void {
	try {
		sessionStorage.setItem(key, JSON.stringify(value));
	} catch {
		// Session storage unavailable: the picker may reappear after a reload.
	}
}

export function pickerWanted(): boolean {
	return shouldShowPicker(currentBook(), readSession<boolean>(CHOSEN_KEY, false));
}

export function markChosen(): void {
	writeSession(CHOSEN_KEY, true);
}

/** The choice made at launch no longer holds: the picker is asked again. */
export function clearChosen(): void {
	writeSession(CHOSEN_KEY, false);
}

/** A profile whose PIN has not been entered yet: it is never opened on the viewer's behalf. */
export function profileLocked(profileId: string): boolean {
	return profileHasPin(profileId) && !unlockedProfiles().has(profileId);
}

/** Profiles whose PIN was entered in this browser session. */
export function unlockedProfiles(): Set<string> {
	return new Set(readSession<string[]>(UNLOCKED_KEY, []));
}

export function profileHasPin(profileId: string): boolean {
	return hasPin(get(pinsStore), profileId);
}

export async function setProfilePin(profileId: string, pin: string): Promise<void> {
	const record = await makePinRecord(pin);
	pinsStore.set(withPin(get(pinsStore), profileId, record));
	unlock(profileId);
}

export function clearProfilePin(profileId: string): void {
	pinsStore.set(withoutPin(get(pinsStore), profileId));
}

function unlock(profileId: string): void {
	writeSession(UNLOCKED_KEY, [...new Set([...unlockedProfiles(), profileId])]);
}

export function waitSeconds(now = Date.now()): number {
	return Math.ceil(pinLockedFor(readSession<PinAttempts>(ATTEMPTS_KEY, noAttempts), now) / 1000);
}

/** Checks a PIN for a profile. A wait after three wrong tries makes it return `'wait'`. */
export async function tryProfilePin(
	profileId: string,
	pin: string
): Promise<'ok' | 'wrong' | 'wait'> {
	const now = Date.now();
	const attempts = readSession<PinAttempts>(ATTEMPTS_KEY, noAttempts);
	if (pinLockedFor(attempts, now) > 0) return 'wait';

	const ok = await verifyPin(get(pinsStore)[profileId], pin);
	writeSession(ATTEMPTS_KEY, afterAttempt(attempts, ok, Date.now()));
	if (ok) unlock(profileId);
	return ok ? 'ok' : 'wrong';
}
