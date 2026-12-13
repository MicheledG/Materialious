// What the viewer and the clients do to the recommendation profile.
import {
	deleteGroup,
	setDiscovery,
	setHidden,
	setPriority,
	setTopicPref,
	upsertGroup,
	type Group,
	type Priority
} from './engine/profile';
import { ImpressionTracker, recordClick, recordImpressions, recordWatch } from './engine/signals';
import { updateProfile } from './profileStore';

export function hideVideo(videoId: string): () => void {
	updateProfile((p, now) => setHidden(p, 'hiddenVideos', videoId, true, now));
	return () => updateProfile((p, now) => setHidden(p, 'hiddenVideos', videoId, false, now));
}

export function hideChannel(channelId: string): () => void {
	updateProfile((p, now) => setHidden(p, 'hiddenChannels', channelId, true, now));
	return () => updateProfile((p, now) => setHidden(p, 'hiddenChannels', channelId, false, now));
}

export function unhideAllChannels(ids: readonly string[]): void {
	updateProfile((p, now) =>
		ids.reduce((acc, id) => setHidden(acc, 'hiddenChannels', id, false, now), p)
	);
}

export function prioritise(channelId: string, priority: Priority): void {
	updateProfile((p, now) => setPriority(p, channelId, priority, now));
}

export function changeDiscovery(value: number): void {
	updateProfile((p, now) => setDiscovery(p, value, now));
}

export function topicPref(kind: 'follow' | 'block', phrase: string, on: boolean): void {
	updateProfile((p, now) => setTopicPref(p, kind, phrase, on, now));
}

export function saveGroup(id: string, group: Group): void {
	updateProfile((p, now) => upsertGroup(p, id, group, now));
}

export function removeGroup(id: string): void {
	updateProfile((p, now) => deleteGroup(p, id, now));
}

export function newGroupId(): string {
	return `g${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
}

export function noteClick(channelId: string): void {
	if (channelId) updateProfile((p, now, device) => recordClick(p, device, now, channelId));
}

export function noteWatch(video: {
	authorId?: string;
	title?: string;
	keywords?: string[];
	watchedSeconds: number;
	durationSeconds: number;
}): void {
	if (!video.authorId) return;
	const channelId = video.authorId;
	updateProfile((p, now, device) =>
		recordWatch(p, device, now, {
			channelId,
			title: video.title ?? '',
			keywords: video.keywords,
			watchedSeconds: video.watchedSeconds,
			durationSeconds: video.durationSeconds
		})
	);
}

// Impressions: counted once per video per session, and written in batches.
const tracker = new ImpressionTracker();
let pending: string[] = [];
let flushTimer: ReturnType<typeof setTimeout> | undefined;

function flush() {
	const channels = pending;
	pending = [];
	if (channels.length)
		updateProfile((p, now, device) => recordImpressions(p, device, now, channels));
}

/** A visibility report for a card; true when it completed an impression. */
export function reportVisible(videoId: string, channelId: string, ratio: number): boolean {
	const counted = tracker.report(videoId, ratio, Date.now());
	if (counted && channelId) {
		pending.push(channelId);
		clearTimeout(flushTimer);
		flushTimer = setTimeout(flush, 3000);
	}
	return counted;
}
