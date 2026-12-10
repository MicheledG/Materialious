// Chapter navigation for the player (Ctrl+Left / Ctrl+Right, as on youtube.com).
// Pure so it is unit tested with `node --test`.

export interface ChapterLike {
	title: string;
	time: number;
}

/** Seconds into a chapter after which "previous" restarts it instead of leaving it. */
export const CHAPTER_RESTART_AFTER = 3;

/** Index of the chapter playing at `time`, or -1 before the first. */
export function chapterIndexAt(chapters: readonly ChapterLike[], time: number): number {
	let index = -1;
	for (let i = 0; i < chapters.length; i++) {
		if (chapters[i].time <= time) index = i;
		else break;
	}
	return index;
}

/** Start of the previous chapter, or of this one when already past its first seconds. */
export function previousChapterTime(chapters: readonly ChapterLike[], time: number): number {
	const index = chapterIndexAt(chapters, time);
	if (index < 0) return 0;
	if (time - chapters[index].time > CHAPTER_RESTART_AFTER) return chapters[index].time;
	return index === 0 ? 0 : chapters[index - 1].time;
}

/** Start of the next chapter, or none after the last. */
export function nextChapterTime(
	chapters: readonly ChapterLike[],
	time: number
): number | undefined {
	return chapters[chapterIndexAt(chapters, time) + 1]?.time;
}
