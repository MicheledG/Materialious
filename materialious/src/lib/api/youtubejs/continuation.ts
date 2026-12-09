// Paging through YouTube.js feeds without running past their end.
//
// `getContinuation()` throws `There are no continuations.` on a feed's last
// page. A caller that offers "more" unconditionally ends every list in that
// error: it surfaced as an uncaught page error, and a playlist that fits one
// request never finished loading. Offer the next page only while the feed says
// it has one.
//
// Pure, so it is unit tested with `node --test` (test/youtube-continuation.test.ts).

import { listOf } from './lockup';

interface Pageable {
	has_continuation?: boolean;
}

/** Whether `feed` has another page to fetch. */
export function hasNextPage(feed: Pageable | undefined | null): boolean {
	return feed?.has_continuation === true;
}

/**
 * The items of a feed's list, however the tab nests them: a section list holds
 * item sections which hold a grid, while a continuation holds the items
 * directly. `accept` returns an item for a node it recognises and nothing for
 * any other, which is searched inside in turn.
 */
export function collectItems<T>(
	root: { contents?: unknown } | undefined | null,
	accept: (node: unknown) => T | undefined,
	maxDepth = 6
): T[] {
	const found: T[] = [];
	const visit = (node: { contents?: unknown } | undefined | null, depth: number) => {
		if (!node || depth > maxDepth) return;
		const children = Array.isArray(node.contents)
			? node.contents
			: node.contents && typeof node.contents === 'object'
				? listOf((node.contents as { contents?: unknown[] }).contents)
				: [];
		for (const child of children) {
			const item = accept(child);
			if (item !== undefined) found.push(item);
			else visit(child as { contents?: unknown }, depth + 1);
		}
	};
	visit(root, 0);
	return found;
}

/**
 * YouTube.js throws when the response carries no comment section at all —
 * comments turned off, or a video nobody has commented on yet. That is an
 * empty list, not a failure.
 */
export function isEmptyCommentsError(error: unknown): boolean {
	return error instanceof Error && /comments page did not have any content/i.test(error.message);
}
