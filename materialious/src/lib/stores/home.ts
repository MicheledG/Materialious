import { writable, type Writable } from 'svelte/store';
import { persist } from '@macfja/svelte-persistent-store';
import { createStorage } from './storage';

// Per account and on this device only: not part of the synced settings.
export const homeHiddenVideosStore: Writable<string[]> = persist(
	writable<string[]>([]),
	createStorage(),
	'homeHiddenVideos'
);

export const homeHiddenChannelsStore: Writable<string[]> = persist(
	writable<string[]>([]),
	createStorage(),
	'homeHiddenChannels'
);
