// No runtime imports: this module is unit tested with Node's type stripping.

/**
 * Removes formats SABR playback cannot use.
 *
 * Voice-boost audio (xtag `vb=1`) is unsupported
 * (https://github.com/LuanRT/googlevideo/issues/42). On multi-language videos
 * its xtags also carry the language and track type, so it must be detected by
 * the parsed flag, not by comparing the whole xtags string. If it slips
 * through, googlevideo gives it the same unique id as its normal twin, the
 * adapter reports the wrong audio format as selected and fully buffered, and
 * the server answers every request with a backoff and no media.
 */
export function removeUnsupportedSabrFormats<T extends { is_vb?: boolean }>(formats: T[]): T[] {
	return formats.filter((format) => !format.is_vb);
}

interface AudioChoice {
	width?: number;
	hasAudio?: boolean;
	mimeType?: string;
	bitrate?: number;
	averageBitrate?: number;
	isVb?: boolean;
	isDrc?: boolean;
	isOriginal?: boolean;
}

/**
 * The audio format to name in a SABR request when the player's active variant
 * gives none.
 *
 * Every request must select an audio format: with none the server answers
 * `sabr.no_audio_selected` and playback stalls. The variant lookup comes up
 * empty when the player has dropped the variant the segment belongs to (a
 * client without AAC keeps only the Opus ones). The choice then falls to a
 * format this client can play: the original track, without voice boost or
 * dynamic range compression, at the highest bitrate.
 */
export function pickFallbackAudioFormat<T extends AudioChoice>(
	formats: T[],
	isSupported: (mimeType: string) => boolean
): T | undefined {
	const audio = formats.filter((format) => !format.width && format.hasAudio !== false);
	const playable = audio.filter((format) => !format.mimeType || isSupported(format.mimeType));
	const pool = playable.length > 0 ? playable : audio;
	const rank = (format: T) =>
		(format.isVb ? 0 : 4) + (format.isDrc ? 0 : 2) + (format.isOriginal === false ? 0 : 1);
	return [...pool].sort(
		(a, b) =>
			rank(b) - rank(a) ||
			(b.averageBitrate ?? b.bitrate ?? 0) - (a.averageBitrate ?? a.bitrate ?? 0)
	)[0];
}
