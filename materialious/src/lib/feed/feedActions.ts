// What the viewer and the clients do to the recommendation profile.
import {
	deleteGroup,
	setDiscovery,
	setHidden,
	priorityOf,
	setPriority,
	setTopicPref,
	upsertGroup,
	type Group,
	type Priority
} from './engine/profile';
import {
	ImpressionTracker,
	recordClick,
	recordDontRecommend,
	recordImpressions,
	recordNotInterested,
	recordWatch,
	undoNotInterested,
	type NotInterestedSignal
} from './engine/signals';
import { IMPRESSION_MIN_MS } from './engine/constants';
import { feedProfileStore, feedSeenStore, updateProfile } from './profileStore';
import { addSeen } from './seen';
import { get } from 'svelte/store';

export function hideVideo(videoId: string): () => void {
	updateProfile((p, now) => setHidden(p, 'hiddenVideos', videoId, true, now));
	return () => updateProfile((p, now) => setHidden(p, 'hiddenVideos', videoId, false, now));
}

/**
 * "Not interested": the video is hidden, its channel gets a "less" push (a second one makes it Never on Home)
 * and its topics lose weight. Returns what takes it back.
 */
export function notInterested(video: NotInterestedSignal): () => void {
	const before = priorityOf(get(feedProfileStore), video.channelId);
	updateProfile((p, now, device) => recordNotInterested(p, device, now, video));
	return () => updateProfile((p, now, device) => undoNotInterested(p, device, now, video, before));
}

/** "Don't recommend channel": Never on Home at once. Returns what takes it back. */
export function dontRecommendChannel(channelId: string): () => void {
	const before = priorityOf(get(feedProfileStore), channelId);
	updateProfile((p, now) => recordDontRecommend(p, now, channelId));
	return () =>
		updateProfile((p, now) =>
			setPriority(setHidden(p, 'hiddenChannels', channelId, false, now), channelId, before, now)
		);
}

/** Brings hidden channels back: no longer hidden, and no longer Never on Home. */
export function unhideAllChannels(ids: readonly string[]): void {
	updateProfile((p, now) =>
		ids.reduce((acc, id) => {
			const shown = setHidden(acc, 'hiddenChannels', id, false, now);
			return priorityOf(shown, id) === 'never' ? setPriority(shown, id, 'normal', now) : shown;
		}, p)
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
let pendingVideos: string[] = [];
let flushTimer: ReturnType<typeof setTimeout> | undefined;

function flush() {
	const channels = pending;
	pending = [];
	const videos = pendingVideos;
	pendingVideos = [];
	if (videos.length) feedSeenStore.update((seen) => addSeen(seen ?? {}, videos, Date.now()));
	if (channels.length)
		updateProfile((p, now, device) => recordImpressions(p, device, now, channels));
}

/** A visibility report for a card; true when it completed an impression. */
export function reportVisible(videoId: string, channelId: string, ratio: number): boolean {
	const counted = tracker.report(videoId, ratio, Date.now());
	if (counted) count(videoId, channelId);
	return counted;
}

function count(videoId: string, channelId: string) {
	if (channelId) pending.push(channelId);
	pendingVideos.push(videoId);
	clearTimeout(flushTimer);
	flushTimer = setTimeout(flush, 3000);
}

/** A card the TV has kept on screen or in focus: counted once per session, as `reportVisible` does. */
export function noteShown(videoId: string, channelId: string): void {
	const now = Date.now();
	tracker.report(videoId, 1, now - IMPRESSION_MIN_MS);
	if (tracker.report(videoId, 1, now)) count(videoId, channelId);
}
