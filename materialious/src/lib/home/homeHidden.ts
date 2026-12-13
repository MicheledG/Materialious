// What the viewer chose to keep off Home on this device: single videos (newest last) and whole channels.
// Subscriptions still lists them. Pure list handling; the stores persist it.

/** Older hidden videos fall away past this many; a video is hidden for good reason only while it is still around. */
export const MAX_HIDDEN_VIDEOS = 500;

export function addHiddenVideo(list: readonly string[], videoId: string): string[] {
	return [...list.filter((id) => id !== videoId), videoId].slice(-MAX_HIDDEN_VIDEOS);
}

export function removeHiddenVideo(list: readonly string[], videoId: string): string[] {
	return list.filter((id) => id !== videoId);
}

export function addHiddenChannel(list: readonly string[], channelId: string): string[] {
	return [...list.filter((id) => id !== channelId), channelId];
}

export function removeHiddenChannel(list: readonly string[], channelId: string): string[] {
	return list.filter((id) => id !== channelId);
}
