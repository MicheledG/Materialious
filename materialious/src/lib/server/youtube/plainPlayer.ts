// The server-side player-response path: ask YouTube for the video through the
// plain-URL clients (plainClients.ts) and hand the page the stream formats,
// or say "use SABR" and why. Nothing here touches the network, the disk or
// SvelteKit: they are arguments (`PlainPlayerDeps`), so the order of the
// clients, the wall handling and the memory of what failed are unit tested
// with `node --test` (test/plain-player.test.ts).
//
// The flow follows TubeHaus (https://github.com/tubehaus, AGPL-3.0,
// server/parts/engine_video.py `eng_player`): each client in turn; every
// client walled -> one new visitor identity and one more pass; still walled ->
// a global exponential pause and a 90 s memo of the video. docs/PLAYBACK-CLIENTS.md.

import { isBotWall, isSorryUrl, type WallCooldown, type WalledMemo } from '../../youtube/botWall';
import type { PlainClient } from './plainClients';
import type { SabrPreference } from './sabrPreference';
import type { VisitorStore } from './visitorStore';

export interface ByteRange {
	start: number;
	end: number;
}

export interface PlainFormat {
	itag: number;
	/** The signed googlevideo address, to be fetched through this backend's proxy. */
	url: string;
	mimeType: string;
	bitrate: number;
	width?: number;
	height?: number;
	fps?: number;
	qualityLabel?: string;
	initRange?: ByteRange;
	indexRange?: ByteRange;
	contentLength?: number;
	approxDurationMs?: number;
	audioQuality?: string;
	audioSampleRate?: number;
	audioChannels?: number;
	audioTrack?: { id: string; displayName: string; isDefault: boolean; isOriginal?: boolean };
	/** One file with video and sound (plays as is, no manifest). */
	muxed: boolean;
}

export interface PlainCaptionTrack {
	baseUrl: string;
	name: string;
	languageCode: string;
}

/** What the lookup already knows of the video itself, so the page can show it before its own responses arrive. */
export interface PlainVideoDetails {
	title?: string;
	author?: string;
	channelId?: string;
	viewCount?: number;
	thumbnails?: { url: string; width: number; height: number }[];
}

export type SabrReason =
	| 'disabled'
	| 'sabr-preferred'
	| 'cooldown'
	| 'walled'
	| 'no-plain-formats'
	/** On air: `live` has its playlist, which needs no session. */
	| 'live'
	/** Scheduled: nothing to play yet. */
	| 'upcoming'
	| 'unplayable'
	| 'error';

export type PlainPlayerResult =
	| {
			source: 'plain';
			client: string;
			videoId: string;
			formats: PlainFormat[];
			lengthSeconds?: number;
			/** The video's caption tracks, so the page needs no player response of its own for them. */
			captionTracks?: PlainCaptionTrack[];
			details?: PlainVideoDetails;
			/** Seconds the addresses live, as YouTube says. */
			expiresInSeconds: number;
	  }
	| {
			source: 'sabr';
			reason: SabrReason;
			detail?: string;
			/** A live's HLS playlist: a page whose own client is walled plays it from here. */
			live?: { client: string; hlsUrl: string };
			/** When an upcoming video starts, seconds since the epoch. */
			startsAt?: number;
			/** The facts of a live or upcoming video. */
			details?: PlainVideoDetails;
	  };

/** What a client's /player call came back with. */
export interface PlayerCallResult {
	status: number;
	/** The address the answer came from, after redirects. */
	url?: string;
	json?: unknown;
}

export interface PlainPlayerDeps {
	enabled(): boolean;
	clients(): PlainClient[];
	visitor: VisitorStore;
	cooldown: WallCooldown;
	walled: WalledMemo;
	sabrPrefer: SabrPreference;
	/** One InnerTube /player request. Throws on a network failure. */
	callPlayer(client: PlainClient, videoId: string, visitorData: string | undefined): Promise<PlayerCallResult>;
	log?: (message: string) => void;
}

interface RawFormat {
	itag?: number;
	url?: string;
	mimeType?: string;
	bitrate?: number;
	averageBitrate?: number;
	width?: number;
	height?: number;
	fps?: number;
	qualityLabel?: string;
	initRange?: { start?: string; end?: string };
	indexRange?: { start?: string; end?: string };
	contentLength?: string;
	approxDurationMs?: string;
	audioQuality?: string;
	audioSampleRate?: string;
	audioChannels?: number;
	audioTrack?: { id?: string; displayName?: string; audioIsDefault?: boolean };
	xtags?: string;
	isDrc?: boolean;
}

interface RawPlayer {
	playabilityStatus?: {
		status?: string;
		reason?: string;
		liveStreamability?: {
			liveStreamabilityRenderer?: {
				offlineSlate?: { liveStreamOfflineSlateRenderer?: { scheduledStartTime?: string } };
			};
		};
	};
	videoDetails?: {
		videoId?: string;
		lengthSeconds?: string;
		isLive?: boolean;
		isUpcoming?: boolean;
		isLiveContent?: boolean;
		title?: string;
		author?: string;
		channelId?: string;
		viewCount?: string;
		thumbnail?: { thumbnails?: { url?: string; width?: number; height?: number }[] };
	};
	captions?: {
		playerCaptionsTracklistRenderer?: {
			captionTracks?: {
				baseUrl?: string;
				languageCode?: string;
				name?: { simpleText?: string; runs?: { text?: string }[] };
			}[];
		};
	};
	streamingData?: {
		formats?: RawFormat[];
		adaptiveFormats?: RawFormat[];
		hlsManifestUrl?: string;
		expiresInSeconds?: string;
	};
}

function range(value: { start?: string; end?: string } | undefined): ByteRange | undefined {
	if (!value) return undefined;
	const start = Number(value.start);
	const end = Number(value.end);
	return Number.isFinite(start) && Number.isFinite(end) ? { start, end } : undefined;
}

function num(value: string | number | undefined): number | undefined {
	if (value === undefined) return undefined;
	const n = Number(value);
	return Number.isFinite(n) ? n : undefined;
}

/**
 * Whether an audio format is the video's original track rather than an
 * automatic dub. YouTube names it in the format's `xtags` (a base64 protobuf
 * holding `acont` = `original`) and in the display name ("English original").
 */
export function isOriginalAudio(raw: {
	xtags?: string;
	audioTrack?: { displayName?: string };
}): boolean {
	if (/original/i.test(raw.audioTrack?.displayName ?? '')) return true;
	if (!raw.xtags) return false;
	try {
		const decoded = Buffer.from(raw.xtags.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString(
			'latin1'
		);
		return /acont[^a-z]{0,4}original/.test(decoded) || /acont=original/.test(raw.xtags);
	} catch {
		return false;
	}
}

/** A raw format as the page needs it; null when it has no address or no type. */
export function toPlainFormat(raw: RawFormat, muxed: boolean): PlainFormat | null {
	if (!raw.url || !raw.mimeType || typeof raw.itag !== 'number') return null;
	// Loudness-compressed duplicates of an audio track: the plain one is kept.
	if (raw.isDrc || /drc=1/.test(raw.xtags ?? '')) return null;
	return {
		itag: raw.itag,
		url: raw.url,
		mimeType: raw.mimeType,
		bitrate: raw.bitrate ?? raw.averageBitrate ?? 0,
		width: raw.width,
		height: raw.height,
		fps: raw.fps,
		qualityLabel: raw.qualityLabel,
		initRange: range(raw.initRange),
		indexRange: range(raw.indexRange),
		contentLength: num(raw.contentLength),
		approxDurationMs: num(raw.approxDurationMs),
		audioQuality: raw.audioQuality,
		audioSampleRate: num(raw.audioSampleRate),
		audioChannels: raw.audioChannels,
		audioTrack: raw.audioTrack?.id
			? {
					id: raw.audioTrack.id,
					displayName: raw.audioTrack.displayName ?? raw.audioTrack.id,
					isDefault: !!raw.audioTrack.audioIsDefault,
					isOriginal: isOriginalAudio(raw)
				}
			: undefined,
		muxed
	};
}

/** The formats of a player answer that can play over plain URLs; empty when none. */
export function plainFormatsOf(data: RawPlayer | undefined): PlainFormat[] {
	const streaming = data?.streamingData;
	if (!streaming) return [];
	const adaptive = (streaming.adaptiveFormats ?? [])
		.map((format) => toPlainFormat(format, false))
		// An adaptive format a manifest can describe has both ranges.
		.filter((format): format is PlainFormat => !!format?.initRange && !!format.indexRange);
	const muxed = (streaming.formats ?? [])
		.map((format) => toPlainFormat(format, true))
		.filter((format): format is PlainFormat => !!format);
	return [...adaptive, ...muxed];
}

/** The caption tracks a player answer lists. */
/** The video's own facts from a player response, for the page to show at once. */
export function videoDetailsOf(data: RawPlayer | undefined): PlainVideoDetails | undefined {
	const details = data?.videoDetails;
	if (!details) return undefined;
	const thumbnails = (details.thumbnail?.thumbnails ?? []).flatMap((thumbnail) =>
		thumbnail.url && thumbnail.width && thumbnail.height
			? [{ url: thumbnail.url, width: thumbnail.width, height: thumbnail.height }]
			: []
	);
	return {
		title: details.title || undefined,
		author: details.author || undefined,
		channelId: details.channelId || undefined,
		viewCount: num(details.viewCount),
		thumbnails: thumbnails.length > 0 ? thumbnails : undefined
	};
}

export function captionTracksOf(data: RawPlayer | undefined): PlainCaptionTrack[] {
	const tracks = data?.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? [];
	const out: PlainCaptionTrack[] = [];
	for (const track of tracks) {
		if (!track.baseUrl || !track.languageCode) continue;
		out.push({
			baseUrl: track.baseUrl,
			languageCode: track.languageCode,
			name: track.name?.simpleText ?? track.name?.runs?.map((r) => r.text ?? '').join('') ?? ''
		});
	}
	return out;
}

/** Whether `videoId` is what the answer is for: YouTube now and then answers for another video. */
function answersFor(data: RawPlayer, videoId: string): boolean {
	const id = data.videoDetails?.videoId;
	return !id || id === videoId;
}

type ClientVerdict =
	| { kind: 'ok'; client: PlainClient; data: RawPlayer; formats: PlainFormat[] }
	| { kind: 'live'; client: PlainClient; data: RawPlayer; hlsUrl: string }
	| { kind: 'upcoming'; data: RawPlayer }
	| { kind: 'walled' }
	| { kind: 'other'; detail: string; unplayable?: boolean };

async function askClient(
	deps: PlainPlayerDeps,
	client: PlainClient,
	videoId: string,
	visitorData: string | undefined
): Promise<ClientVerdict> {
	let call: PlayerCallResult;
	try {
		call = await deps.callPlayer(client, videoId, visitorData);
	} catch (error) {
		return { kind: 'other', detail: `${client.name}: ${error instanceof Error ? error.message : String(error)}` };
	}
	if (isSorryUrl(call.url) || call.status === 429) return { kind: 'walled' };
	if (call.status >= 400 || !call.json || typeof call.json !== 'object') {
		return { kind: 'other', detail: `${client.name}: HTTP ${call.status}` };
	}
	const data = call.json as RawPlayer;
	if (!answersFor(data, videoId)) {
		return { kind: 'other', detail: `${client.name}: answered for another video` };
	}
	if (isBotWall(data)) return { kind: 'walled' };
	if (
		data.playabilityStatus?.status === 'LIVE_STREAM_OFFLINE' &&
		data.videoDetails?.isUpcoming === true
	) {
		return { kind: 'upcoming', data };
	}
	if (data.playabilityStatus?.status !== 'OK') {
		return {
			kind: 'other',
			unplayable: true,
			detail: `${client.name}: ${data.playabilityStatus?.status ?? 'no status'} ${data.playabilityStatus?.reason ?? ''}`.trim()
		};
	}
	const hlsUrl = data.streamingData?.hlsManifestUrl;
	if (data.videoDetails?.isLive && hlsUrl) return { kind: 'live', client, data, hlsUrl };
	const formats = plainFormatsOf(data);
	// A live without a playlist and anything without formats a manifest can describe stay on the existing path.
	if (data.videoDetails?.isLive || formats.length === 0) {
		return { kind: 'other', detail: `${client.name}: no plain formats` };
	}
	return { kind: 'ok', client, data, formats };
}

/**
 * The plain answer for a video, or the reason to use SABR. Never throws: a
 * failure here must only ever cost the plain path, not the playback.
 */
export async function resolvePlainPlayer(
	deps: PlainPlayerDeps,
	videoId: string
): Promise<PlainPlayerResult> {
	if (!deps.enabled()) return { source: 'sabr', reason: 'disabled' };
	if (deps.sabrPrefer.has(videoId)) return { source: 'sabr', reason: 'sabr-preferred' };
	if (deps.cooldown.active()) {
		return { source: 'sabr', reason: 'cooldown', detail: `${deps.cooldown.remainingSeconds()}s left` };
	}
	if (deps.walled.has(videoId)) return { source: 'sabr', reason: 'walled' };

	try {
		let visitorData = await deps.visitor.get();
		let lastDetail = '';
		let unplayable = false;
		for (let pass = 0; pass < 2; pass++) {
			let everyClientWalled = true;
			for (const client of deps.clients()) {
				const verdict = await askClient(deps, client, videoId, visitorData);
				if (verdict.kind === 'ok') {
					deps.cooldown.clear();
					deps.walled.delete(videoId);
					const sd = verdict.data.streamingData;
					return {
						source: 'plain',
						client: client.name,
						videoId,
						formats: verdict.formats,
						lengthSeconds: num(verdict.data.videoDetails?.lengthSeconds),
						captionTracks: captionTracksOf(verdict.data),
						details: videoDetailsOf(verdict.data),
						expiresInSeconds: num(sd?.expiresInSeconds) ?? 6 * 3600
					};
				}
				if (verdict.kind === 'live' || verdict.kind === 'upcoming') {
					deps.cooldown.clear();
					deps.walled.delete(videoId);
					const details = videoDetailsOf(verdict.data);
					if (verdict.kind === 'live') {
						return {
							source: 'sabr',
							reason: 'live',
							live: { client: verdict.client.name, hlsUrl: verdict.hlsUrl },
							details
						};
					}
					return {
						source: 'sabr',
						reason: 'upcoming',
						detail: verdict.data.playabilityStatus?.reason,
						startsAt: num(
							verdict.data.playabilityStatus?.liveStreamability?.liveStreamabilityRenderer
								?.offlineSlate?.liveStreamOfflineSlateRenderer?.scheduledStartTime
						),
						details
					};
				}
				if (verdict.kind === 'other') {
					everyClientWalled = false;
					lastDetail = verdict.detail;
					unplayable = unplayable || !!verdict.unplayable;
				}
			}
			if (!everyClientWalled) {
				return {
					source: 'sabr',
					reason: unplayable ? 'unplayable' : 'no-plain-formats',
					detail: lastDetail
				};
			}
			// Every client walled: one new identity and one more pass, no more.
			if (pass === 0 && (await deps.visitor.reroll())) {
				visitorData = await deps.visitor.get();
				continue;
			}
			break;
		}
		const seconds = deps.cooldown.trip();
		deps.walled.add(videoId);
		deps.log?.(`YouTube asks for a sign-in on every plain client: pausing plain lookups and prefetch for ${seconds} s`);
		return { source: 'sabr', reason: 'walled', detail: `paused ${seconds}s` };
	} catch (error) {
		return { source: 'sabr', reason: 'error', detail: error instanceof Error ? error.message : String(error) };
	}
}

/** A stream the plain path gave was cut off part way: SABR for this video for six hours. */
export function reportCutOff(deps: Pick<PlainPlayerDeps, 'sabrPrefer' | 'log'>, videoId: string): void {
	if (deps.sabrPrefer.mark(videoId)) {
		deps.log?.(`Video ${videoId}: plain stream cut off, SABR from now on`);
	}
}

/**
 * The page's own WEB /player met the bot wall. That says nothing about the
 * plain clients (a different client identity, which is the way round the
 * wall), so it only counts and logs: the global pause and the per-video memo
 * are kept for walls the plain clients themselves meet.
 */
export function reportWall(deps: Pick<PlainPlayerDeps, 'log'>, videoId: string | undefined): void {
	deps.log?.(`The page's WEB client met the bot wall${videoId ? ` on ${videoId}` : ''}; plain lookups go on`);
}
