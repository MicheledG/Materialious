// A DASH manifest for the plain streams the backend found
// (src/routes/api/plainPlayer, docs/PLAYBACK-CLIENTS.md): the formats name
// their init and index byte ranges, so each one is a single file described by
// `SegmentBase`, and Shaka reads the rest from the file's own index.
//
// Each address is passed through `toUrl`, which is where the page sends it
// through this backend's proxy: a signed googlevideo address only works from
// the address that asked for it, and a browser cannot fetch it directly.
//
// Pure, so it is unit tested with `node --test` (test/plain-dash.test.ts).

export interface PlainStreamFormat {
	itag: number;
	url: string;
	mimeType: string;
	bitrate: number;
	width?: number;
	height?: number;
	fps?: number;
	initRange?: { start: number; end: number };
	indexRange?: { start: number; end: number };
	approxDurationMs?: number;
	audioSampleRate?: number;
	audioChannels?: number;
	audioTrack?: { id: string; displayName: string; isDefault: boolean; isOriginal?: boolean };
	muxed: boolean;
}

const escapeXml = (value: string): string =>
	value
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;');

/** `video/mp4; codecs="avc1.4d401f"` -> its container and codecs. */
export function splitMimeType(mimeType: string): { container: string; codecs: string } {
	const [container, ...rest] = mimeType.split(';');
	const codecs = /codecs="?([^"]+)"?/.exec(rest.join(';'))?.[1] ?? '';
	return { container: container.trim().toLowerCase(), codecs: codecs.trim() };
}

/** A language tag from an audio track id such as `en.4` or `it-IT.10`. */
export function audioLanguage(trackId: string | undefined): string {
	const tag = trackId?.split('.')[0];
	return tag && /^[a-z]{2,3}(-[A-Za-z0-9]+)*$/.test(tag) ? tag : 'und';
}

export interface PlainManifestInput {
	formats: PlainStreamFormat[];
	/** The video's length, which the manifest must state. */
	durationSeconds?: number;
	toUrl: (url: string) => string;
}

function representation(format: PlainStreamFormat, toUrl: (url: string) => string): string {
	const { codecs } = splitMimeType(format.mimeType);
	const attributes = [
		// Two audio tracks can share an itag: the id names the track too.
		`id="${format.itag}${format.audioTrack ? `-${escapeXml(format.audioTrack.id)}` : ''}"`,
		codecs ? `codecs="${escapeXml(codecs)}"` : '',
		`bandwidth="${Math.max(1, Math.round(format.bitrate))}"`,
		format.width && format.height ? `width="${format.width}" height="${format.height}"` : '',
		format.fps ? `frameRate="${format.fps}"` : '',
		format.audioSampleRate ? `audioSamplingRate="${format.audioSampleRate}"` : ''
	]
		.filter(Boolean)
		.join(' ');
	const channels = format.audioChannels
		? `<AudioChannelConfiguration schemeIdUri="urn:mpeg:dash:23003:3:audio_channel_configuration:2011" value="${format.audioChannels}"/>`
		: '';
	return (
		`<Representation ${attributes}>${channels}` +
		`<BaseURL>${escapeXml(toUrl(format.url))}</BaseURL>` +
		`<SegmentBase indexRange="${format.indexRange!.start}-${format.indexRange!.end}">` +
		`<Initialization range="${format.initRange!.start}-${format.initRange!.end}"/>` +
		`</SegmentBase></Representation>`
	);
}

/**
 * The manifest, or `null` when the formats cannot make a playable one: it
 * needs at least one video and one audio format with both byte ranges.
 */
export function buildPlainManifest(input: PlainManifestInput): string | null {
	const usable = input.formats.filter((f) => !f.muxed && f.initRange && f.indexRange && f.url);
	const video = usable.filter((f) => splitMimeType(f.mimeType).container.startsWith('video/'));
	const audio = usable.filter((f) => splitMimeType(f.mimeType).container.startsWith('audio/'));
	if (video.length === 0 || audio.length === 0) return null;

	const durationMs =
		(input.durationSeconds ?? 0) * 1000 ||
		Math.max(0, ...usable.map((format) => format.approxDurationMs ?? 0));
	if (!durationMs) return null;

	const sets: string[] = [];
	let id = 0;

	const groups = new Map<string, PlainStreamFormat[]>();
	for (const format of video) {
		const key = splitMimeType(format.mimeType).container;
		groups.set(key, [...(groups.get(key) ?? []), format]);
	}
	for (const [container, formats] of groups) {
		sets.push(
			`<AdaptationSet id="${id++}" contentType="video" mimeType="${container}" subsegmentAlignment="true" subsegmentStartsWithSAP="1">` +
				formats
					.sort((a, b) => a.bitrate - b.bitrate)
					.map((format) => representation(format, input.toUrl))
					.join('') +
				'</AdaptationSet>'
		);
	}

	const tracks = new Map<string, PlainStreamFormat[]>();
	for (const format of audio) {
		const key = `${splitMimeType(format.mimeType).container}|${format.audioTrack?.id ?? ''}`;
		tracks.set(key, [...(tracks.get(key) ?? []), format]);
	}
	// A dubbed video lists its original track among the dubs, and which one is
	// flagged default follows the viewer's locale: the original plays first.
	const hasOriginal = audio.some((format) => format.audioTrack?.isOriginal);
	for (const [key, formats] of tracks) {
		const container = key.split('|')[0];
		const track = formats[0].audioTrack;
		const lang = audioLanguage(track?.id);
		const label = track?.displayName ? ` label="${escapeXml(track.displayName)}"` : '';
		const role =
			!track || (hasOriginal ? track.isOriginal : track.isDefault)
				? '<Role schemeIdUri="urn:mpeg:dash:role:2011" value="main"/>'
				: '<Role schemeIdUri="urn:mpeg:dash:role:2011" value="alternate"/>';
		sets.push(
			`<AdaptationSet id="${id++}" contentType="audio" mimeType="${container}" lang="${lang}"${label} subsegmentAlignment="true" subsegmentStartsWithSAP="1">` +
				role +
				formats
					.sort((a, b) => a.bitrate - b.bitrate)
					.map((format) => representation(format, input.toUrl))
					.join('') +
				'</AdaptationSet>'
		);
	}

	const seconds = (durationMs / 1000).toFixed(3);
	return (
		'<?xml version="1.0" encoding="UTF-8"?>' +
		'<MPD xmlns="urn:mpeg:dash:schema:mpd:2011" profiles="urn:mpeg:dash:profile:isoff-on-demand:2011" ' +
		`type="static" mediaPresentationDuration="PT${seconds}S" minBufferTime="PT2S">` +
		`<Period id="0" start="PT0S" duration="PT${seconds}S">${sets.join('')}</Period></MPD>`
	);
}

/**
 * The language of the video's own audio, from the original track of a dubbed
 * video or the only track there is; undefined when it cannot be told.
 */
export function originalAudioLanguage(formats: readonly PlainStreamFormat[]): string | undefined {
	const tracks = formats.map((format) => format.audioTrack).filter((track) => !!track);
	const original = tracks.find((track) => track.isOriginal);
	const ids = new Set(tracks.map((track) => track.id));
	const chosen = original ?? (ids.size === 1 ? tracks[0] : undefined);
	const language = audioLanguage(chosen?.id);
	return language === 'und' ? undefined : language;
}
