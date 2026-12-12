import { get } from 'svelte/store';
import { Capacitor } from '@capacitor/core';
import { createGlobalStorage } from '#lib/stores/storage';
import { randomUuid } from '#lib/uuid';
import { videoQueueStore, type QueuedVideo } from '#lib/store';
import { RemoteReceiver } from '#lib/remote/receiver';
import type { Command, QueueItem } from '#lib/remote/protocol';
import { _ } from '#lib/i18n/index';
import { openVideo, showToast } from './nav';

// The TV's end of "phone as remote" (docs/REMOTE-AND-CAST.md): one receiver per
// app run. Chromium 69: no optional chaining.

let receiver: RemoteReceiver | undefined;
let lastFrom = '';

function deviceId(): string {
	const storage = createGlobalStorage();
	const held = storage.getValue('remoteDeviceId');
	if (typeof held === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(held)) return held;
	const made = randomUuid();
	storage.setValue('remoteDeviceId', made);
	return made;
}

function deviceName(): string {
	const agent = typeof navigator === 'undefined' ? '' : navigator.userAgent;
	if (/SMART-TV|Tizen/i.test(agent)) return 'Samsung TV';
	if (Capacitor.getPlatform() === 'android') return 'Android TV';
	return 'TV';
}

export function toQueued(item: QueueItem): QueuedVideo {
	return { videoId: item.videoId, title: item.title || item.videoId, author: item.author || '' };
}

export function queueItems(): QueueItem[] {
	return get(videoQueueStore).map((item) => ({
		videoId: item.videoId,
		title: item.title.slice(0, 200),
		author: item.author.slice(0, 120)
	}));
}

/** The queue commands, which are the same with or without a player on screen. */
export function applyQueueCommand(command: Command): boolean {
	if (command.type === 'queueAdd') {
		const queued = toQueued(command.item);
		videoQueueStore.update((queue) => {
			const rest = queue.filter((entry) => entry.videoId !== queued.videoId);
			return command.playNext ? [queued, ...rest] : [...rest, queued];
		});
		return true;
	}
	if (command.type === 'queueRemove') {
		videoQueueStore.update((queue) => queue.filter((_entry, index) => index !== command.index));
		return true;
	}
	if (command.type === 'queuePlay') {
		const queue = get(videoQueueStore);
		const entry = queue[command.index];
		if (!entry) return true;
		videoQueueStore.set(queue.filter((_entry, index) => index !== command.index));
		openVideo(entry.videoId);
		return true;
	}
	return false;
}

/** Opens a video the phone sent, with the queue it brought. */
export function applyLoad(command: Extract<Command, { type: 'load' }>): void {
	if (command.queue) videoQueueStore.set(command.queue.map(toQueued));
	openVideo(command.videoId, command.playlistId || null, command.startTime);
	// Name the phone, not the video id: the title is not known until the player has loaded.
	if (lastFrom) showToast(get(_)('tv.castFrom', { name: lastFrom }));
}

export function tvReceiver(): RemoteReceiver {
	if (!receiver) {
		receiver = new RemoteReceiver(deviceId(), deviceName(), {
			commandFrom(name) {
				lastFrom = name.slice(0, 40);
			},
			controllerJoined(name) {
				showToast(get(_)('remote.connected', { name }));
			},
			idle(command) {
				if (command.type === 'load') applyLoad(command);
				else applyQueueCommand(command);
			}
		});
	}
	return receiver;
}
