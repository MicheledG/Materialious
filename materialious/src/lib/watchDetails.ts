// A watch page that starts from the plain streams alone (`VideoPlay.detailsPending`)
// gets its title, channel, description and recommendations later. The playback
// half of the page (streams, captions, session) is handed to the player at its
// own pace, so the details must never overwrite it. No imports beyond types, so
// it is unit tested with `node --test`.

import type { VideoPlay } from '#lib/api/model';

/** `details` (the page's own responses) over `current` (what the page and the player hold now). */
export function mergeWatchDetails(current: VideoPlay, details: VideoPlay): VideoPlay {
	return {
		...details,
		dashUrl: current.dashUrl ?? details.dashUrl,
		adaptiveFormats: current.adaptiveFormats?.length
			? current.adaptiveFormats
			: details.adaptiveFormats,
		captions: current.captions?.length ? current.captions : details.captions,
		hlsUrl: current.hlsUrl ?? details.hlsUrl,
		plain: current.plain ?? details.plain,
		audioLanguage: current.audioLanguage ?? details.audioLanguage,
		ytjs: details.ytjs ?? current.ytjs,
		detailsPending: undefined
	};
}
