// Keeps the focused element on screen. The TV interface scrolls by moving a
// container with `transform: translate`, never by the browser's own scrolling:
// Chromium 69 has no scroll-snap or smooth options worth relying on, and a
// transform is the one thing that animates cheaply there.

/**
 * The scroll offset that shows [start, end] inside a frame `size` long, moving
 * as little as possible and leaving `before` / `after` of room around the item.
 */
export function nextOffset(
	current: number,
	start: number,
	end: number,
	size: number,
	before: number,
	after: number,
	max: number
): number {
	let offset = current;
	if (end - offset > size - after) offset = end - size + after;
	if (start - offset < before) offset = start - before;
	return Math.max(0, Math.min(offset, Math.max(0, max)));
}

const offsets = new WeakMap<HTMLElement, number>();

export function offsetOf(body: HTMLElement): number {
	return offsets.get(body) ?? 0;
}

/** Position of `element` inside `ancestor`, ignoring transforms (the focus scale included). */
export function positionWithin(element: HTMLElement, ancestor: HTMLElement) {
	let left = 0;
	let top = 0;
	let node: HTMLElement | null = element;
	while (node && node !== ancestor) {
		left += node.offsetLeft;
		top += node.offsetTop;
		node = node.offsetParent as HTMLElement | null;
	}
	return { left, top, width: element.offsetWidth, height: element.offsetHeight };
}

export function setOffset(body: HTMLElement, axis: 'x' | 'y', value: number) {
	offsets.set(body, value);
	const move = axis === 'x' ? `translate3d(${-value}px,0,0)` : `translate3d(0,${-value}px,0)`;
	body.style.webkitTransform = move;
	body.style.transform = move;
}

const SIDE_ROOM = 24;

/**
 * Brings `element` into view in the nearest vertical frame (`.tv-vframe`, whose
 * `.tv-vbody` moves) and the nearest row (`.tv-row`, whose `.tv-row-track` moves).
 */
export function reveal(element: HTMLElement) {
	const row = element.closest('.tv-row, .tv-upnext') as HTMLElement | null;
	const track = row?.querySelector('.tv-row-track, .tv-upnext-track') as HTMLElement | null;
	if (row && track) {
		const spot = positionWithin(element, track);
		// A home row runs under the screen's right margin; the player's strip ends at it.
		const limit = row.clientWidth - (row.classList.contains('tv-upnext') ? 40 : 96);
		setOffset(
			track,
			'x',
			nextOffset(offsetOf(track), spot.left, spot.left + spot.width, limit, SIDE_ROOM, SIDE_ROOM, track.offsetWidth - limit)
		);
	}
	const frame = element.closest('.tv-vframe') as HTMLElement | null;
	const body = frame?.querySelector('.tv-vbody') as HTMLElement | null;
	if (frame && body) {
		const spot = positionWithin(element, body);
		// Room below keeps the next row's thumbnails in sight.
		setOffset(
			body,
			'y',
			nextOffset(
				offsetOf(body),
				spot.top,
				spot.top + spot.height,
				frame.clientHeight,
				40,
				150,
				body.offsetHeight - frame.clientHeight
			)
		);
	}
}
