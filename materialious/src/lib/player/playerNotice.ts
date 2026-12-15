// The one transient notice of the player on every interface (web, installed app, TV): a single
// short line on an inverse-surface pill, at most one at a time, gone after four seconds.
import { writable } from 'svelte/store';

export const NOTICE_MILLISECONDS = 4000;

export interface PlayerNotice {
	id: number;
	text: string;
	action?: { text: string; run: () => void };
}

export const playerNotice = writable<PlayerNotice | null>(null);

let counter = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

/** Shows `text`, replacing whatever notice is up. */
export function showPlayerNotice(text: string, action?: PlayerNotice['action']): void {
	clearTimeout(timer);
	counter += 1;
	const id = counter;
	playerNotice.set({ id, text, action });
	timer = setTimeout(() => {
		playerNotice.update((current) => (current?.id === id ? null : current));
	}, NOTICE_MILLISECONDS);
}

export function dismissPlayerNotice(): void {
	clearTimeout(timer);
	playerNotice.set(null);
}

/** The "Skip <category>" button of a segment set to manual, while playback is inside it. */
export interface SkipOffer {
	id?: string;
	label: string;
	run: () => void;
}

export const skipOffer = writable<SkipOffer | null>(null);
