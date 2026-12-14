// The history search: a video matches when the query is in its title or its channel's name,
// ignoring case and surrounding spaces. Pure, so it runs under `node --test`.
export function filterHistory<T extends { title: string; author: string }>(
	videos: readonly T[],
	query: string
): T[] {
	const needle = query.trim().toLowerCase();
	if (!needle) return [...videos];
	return videos.filter(
		(video) =>
			video.title.toLowerCase().includes(needle) || video.author.toLowerCase().includes(needle)
	);
}
