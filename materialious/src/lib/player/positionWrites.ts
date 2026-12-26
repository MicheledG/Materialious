/**
 * Sends a video's position to the history only when it moved since the last one taken: a video left paused must not
 * write over what another device has watched in the meantime. A write that failed is sent again by the next call.
 */
export function createPositionWrites(
	write: (videoId: string, progress: number) => Promise<unknown>
) {
	let taken: string | undefined;

	return async (videoId: string, progress: number): Promise<void> => {
		const position = `${videoId} ${Math.floor(progress)}`;
		if (position === taken) return;
		taken = position;
		try {
			await write(videoId, progress);
		} catch (error) {
			if (taken === position) taken = undefined;
			throw error;
		}
	};
}
