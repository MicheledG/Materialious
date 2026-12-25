// Which entry of a playlist comes after, or before, the one playing.

/** The id after `current`, the first one again with loop on; undefined when the list is over. */
export function nextInPlaylist(ids: string[], current: string, loop: boolean): string | undefined {
	const index = ids.indexOf(current);
	if (index !== -1 && index + 1 < ids.length) return ids[index + 1];
	return loop ? ids[0] : undefined;
}

/** The id before `current`, the last one with loop on; undefined on the first or an unknown entry. */
export function previousInPlaylist(
	ids: string[],
	current: string,
	loop: boolean
): string | undefined {
	const index = ids.indexOf(current);
	if (index > 0) return ids[index - 1];
	return loop && index === 0 ? ids[ids.length - 1] : undefined;
}
