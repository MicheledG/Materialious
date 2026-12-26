/**
 * Sends a video's position to the history only when it moved since the last one taken: a video left paused must not
 * write over what another device has watched in the meantime. A write that failed is sent again by the next call.
 */
export function createPositionWrites(
	write: (videoId: string, progress: number) => Promise<unknown>
) {
	let taken: string | undefined;
	const at = (videoId: string, progress: number) => `${videoId} ${Math.floor(progress)}`;

	const save = async (videoId: string, progress: number): Promise<void> => {
		const position = at(videoId, progress);
		if (position === taken) return;
		taken = position;
		try {
			await write(videoId, progress);
		} catch (error) {
			if (taken === position) taken = undefined;
			throw error;
		}
	};

	/** A position the history already has: a video that starts there is not written until it moves. */
	const holds = (videoId: string, progress: number) => {
		taken = at(videoId, progress);
	};

	return Object.assign(save, { holds });
}
