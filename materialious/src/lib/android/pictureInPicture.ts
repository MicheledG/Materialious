// What the Android picture-in-picture window shows, kept free of the DOM so it
// can be tested with plain `node --test`.
//
// The window is a window of the Activity, not of the page: it shows whatever
// the WebView painted at the video's place in the layout. Android draws the
// video into a rounded, slightly inset surface, so anything else painted in
// that rectangle — the page behind the top bar, a control, the site's own
// background — shows as a band or a corner beside it. The source rectangle is
// the video's place in the WebView's own coordinates, edge to edge, in the
// viewport whose size the window is given its aspect ratio from.

export interface VideoRect {
	/** Pixels from the WebView's left edge. */
	left: number;
	/** Pixels from the WebView's top edge. */
	top: number;
	width: number;
	height: number;
}

export interface PiPLayout {
	/** The video's place in the WebView, clipped to what the WebView shows. */
	sourceRect: VideoRect | null;
	/** The window's width over its height, from the video. */
	aspectRatio: number;
}

function isPositive(value: unknown): value is number {
	return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

/**
 * The picture-in-picture geometry for a video in a WebView `viewportWidth` x
 * `viewportHeight` pixels: the visible part of `rect`, and the aspect ratio to
 * size the window with. A rect Android cannot draw a window from falls back
 * to the viewport and its ratio, so the window still shows the video.
 */
export function pipLayout(
	rect: VideoRect | null | undefined,
	viewportWidth: number,
	viewportHeight: number
): PiPLayout {
	const fallbackRatio = isPositive(viewportWidth) && isPositive(viewportHeight)
		? viewportWidth / viewportHeight
		: VIDEO_ASPECT_RATIO;
	if (!rect || !isPositive(rect.width) || !isPositive(rect.height)) {
		return { sourceRect: null, aspectRatio: fallbackRatio };
	}

	const left = Math.max(0, Math.floor(rect.left));
	const top = Math.max(0, Math.floor(rect.top));
	const right = isPositive(viewportWidth)
		? Math.min(Math.ceil(rect.left + rect.width), Math.floor(viewportWidth))
		: Math.ceil(rect.left + rect.width);
	const bottom = isPositive(viewportHeight)
		? Math.min(Math.ceil(rect.top + rect.height), Math.floor(viewportHeight))
		: Math.ceil(rect.top + rect.height);
	const width = right - left;
	const height = bottom - top;

	if (!isPositive(width) || !isPositive(height)) {
		return { sourceRect: null, aspectRatio: rect.width / rect.height };
	}

	// Android refuses a window wider than 2.39:1 or taller than 1:2.39.
	const videoRatio = width / height;
	const aspectRatio = Math.min(Math.max(videoRatio, MIN_WINDOW_RATIO), MAX_WINDOW_RATIO);
	return { sourceRect: { left, top, width, height }, aspectRatio };
}

/** The ratio a window shows when the video's place cannot be read: 16:9. */
export const VIDEO_ASPECT_RATIO = 16 / 9;
/** Android's own limits for a picture-in-picture window. */
export const MIN_WINDOW_RATIO = 0.418410;
export const MAX_WINDOW_RATIO = 2.390000;
