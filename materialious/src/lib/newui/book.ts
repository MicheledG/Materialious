// What the profile picker and the switcher decide, apart from the browser.
//
// A "book" is the device's profile state: the saved profiles, the one in use
// and the PINs. The functions here return the next book or a decision, and the
// app applies it through `auth.ts` (`switchProfile`, `addAccount`, `signOut`).
// Pure, so it runs under `node --test`.

import { GUEST_PROFILE_ID, LEGACY_PROFILE_ID } from '../profiles/credentialKeys';
import {
	removeProfileById,
	renameProfileById,
	resolveActiveProfileId,
	uniqueProfileLabel,
	upsertProfile,
	type Profile,
	type ProfileDetails,
	type ProfileKind
} from '../profiles/registry';
import { hasPin, withoutPin, type PinMap } from './pin';

export { GUEST_PROFILE_ID };

export type Book = {
	profiles: Profile[];
	/** The id in use; `null` is profile #1, as in the registry. */
	activeId: string | null;
	pins: PinMap;
};

export function currentId(book: Book): string {
	return book.activeId ?? LEGACY_PROFILE_ID;
}

export function isGuest(book: Book): boolean {
	return currentId(book) === GUEST_PROFILE_ID;
}

export function addToBook(
	book: Book,
	id: string,
	kind: ProfileKind,
	details: Omit<ProfileDetails, 'label'> & { label?: string },
	now: number
): { book: Book; id: string } {
	const label = uniqueProfileLabel(
		book.profiles,
		details.label?.trim() || details.username?.trim() || 'Profile'
	);
	const result = upsertProfile(book.profiles, id, kind, { ...details, label }, now);
	return { book: { ...book, profiles: result.profiles }, id: result.id };
}

export type SwitchDecision =
	| { kind: 'stay' }
	| { kind: 'unknown' }
	| { kind: 'pin'; id: string }
	| { kind: 'switch'; id: string };

/** What choosing `id` should do: nothing, ask for a PIN first, or switch. */
export function chooseProfile(
	book: Book,
	id: string,
	unlocked: ReadonlySet<string>
): SwitchDecision {
	const known = id === GUEST_PROFILE_ID || book.profiles.some((profile) => profile.id === id);
	if (!known && id !== currentId(book)) return { kind: 'unknown' };
	if (id === currentId(book)) return { kind: 'stay' };
	if (hasPin(book.pins, id) && !unlocked.has(id)) return { kind: 'pin', id };
	return { kind: 'switch', id };
}

export function switchInBook(book: Book, id: string): Book {
	return { ...book, activeId: id };
}

/** Removing a profile also drops its PIN; the active one hands over to another. */
export function removeFromBook(book: Book, id: string): Book {
	const profiles = removeProfileById(book.profiles, id);
	const activeId = currentId(book) === id ? resolveActiveProfileId(profiles, null) : book.activeId;
	return { profiles, activeId, pins: withoutPin(book.pins, id) };
}

export function renameInBook(book: Book, id: string, label: string): Book {
	return { ...book, profiles: renameProfileById(book.profiles, id, label) };
}

/**
 * Whether the picker opens at launch: when there is a choice to make (two or
 * more profiles) or a saved profile is locked, and nobody has chosen yet
 * in this browser session.
 */
export function shouldShowPicker(book: Book, chosenThisSession: boolean): boolean {
	if (chosenThisSession) return false;
	if (book.profiles.length >= 2) return true;
	// The one saved profile may not be the one in use (signed out of that): its PIN opens it.
	return (
		hasPin(book.pins, currentId(book)) ||
		book.profiles.some((profile) => hasPin(book.pins, profile.id))
	);
}

export function avatarInitial(label: string): string {
	return label.trim().charAt(0).toUpperCase() || '?';
}

/** A stable hue per name, so a profile keeps its colour on every device. */
export function avatarHue(label: string): number {
	let hash = 0;
	for (const char of label.trim().toLowerCase()) hash = (hash * 31 + char.charCodeAt(0)) % 360;
	return hash;
}

export type PickerRow = {
	id: string;
	label: string;
	username?: string;
	locked: boolean;
	active: boolean;
};

/**
 * The profiles to list. The account in use is always there, even before the
 * server has named it, so the list is never empty on a signed-in device.
 */
export function pickerRows(book: Book, accountLabel: string): PickerRow[] {
	const active = currentId(book);
	const rows: PickerRow[] = book.profiles.map((profile) => ({
		id: profile.id,
		label: profile.label.trim() || profile.username || accountLabel,
		username: profile.username,
		locked: hasPin(book.pins, profile.id),
		active: profile.id === active
	}));

	if (active !== GUEST_PROFILE_ID && !book.profiles.some((profile) => profile.id === active)) {
		rows.unshift({
			id: active,
			label: accountLabel,
			locked: hasPin(book.pins, active),
			active: true
		});
	}

	return rows;
}
