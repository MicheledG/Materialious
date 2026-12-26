// Keeps the focused element on screen. The TV interface scrolls by moving a
// container with `transform: translate`, never by the browser's own scrolling:
// Chromium 69 has no scroll-snap or smooth options worth relying on, and a
// transform is the one thing that animates cheaply there.
import { tick } from 'svelte';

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

/**
 * Like `nextOffset`, for a row of equal cards `pitch` apart: the offset is always a whole
 * number of cards, so the left edge of the row shows a whole card (or the gap before the
 * next), never a sliver of the one that scrolled away. The row moves only when the item
 * would leave the frame.
 */
export function cardOffset(
	current: number,
	start: number,
	end: number,
	size: number,
	after: number,
	pitch: number
): number {
	let offset = current;
	if (start < offset) offset = Math.floor((start + 1) / pitch) * pitch;
	else if (end - offset > size - after) offset = Math.ceil((end - size + after) / pitch) * pitch;
	return Math.max(0, offset);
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
		const cells = track.querySelectorAll<HTMLElement>('.tv-row-cell');
		// Home rows, shelves and chip strips hold equal cells: they move a cell at a time, so none
		// is ever left partly cut. The player's strip moves by the pixel.
		const pitch =
			cells.length > 1 && !row.classList.contains('tv-upnext')
				? cells[1].offsetLeft - cells[0].offsetLeft
				: 0;
		setOffset(
			track,
			'x',
			pitch > 0
				? cardOffset(offsetOf(track), spot.left, spot.left + spot.width, limit, SIDE_ROOM, pitch)
				: nextOffset(
						offsetOf(track),
						spot.left,
						spot.left + spot.width,
						limit,
						SIDE_ROOM,
						SIDE_ROOM,
						track.offsetWidth - limit
					)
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

/** Runs `change` on the cards of the screen; when it takes the focused one, its place has the focus. */
export async function keepingFocus(change: () => void): Promise<void> {
	const cards = Array.from(document.querySelectorAll<HTMLElement>('.tv-screen-top .tv-card'));
	const at = cards.indexOf(document.activeElement as HTMLElement);
	change();
	if (at < 0) return;
	await tick();
	if (document.activeElement && document.activeElement !== document.body) return;
	if (!focusCardAt(at)) document.querySelector<HTMLElement>('.tv-screen-top .tv-tab-on')?.focus();
}

/** After a card leaves a grid of the top screen: focus the one that took its place. */
export function focusCardAt(index: number): boolean {
	const cards = document.querySelectorAll<HTMLElement>('.tv-screen-top .tv-card');
	const card = cards[Math.min(index, cards.length - 1)];
	card?.focus({ preventScroll: true });
	return !!card;
}
