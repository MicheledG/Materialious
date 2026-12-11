// Pointer gesture state machine for the video surface: double tap to seek
// (taps accumulate), press and hold for 2x, double click for fullscreen.
// Pure logic with an injected clock so it can be unit tested; the Svelte layer
// only forwards pointer events and renders what the callbacks report.

export type GestureSide = 'left' | 'right';
export type GesturePointer = 'touch' | 'mouse';

export const DOUBLE_TAP_MS = 250;
export const SEEK_IDLE_MS = 800;
export const HOLD_MS = 500;
export const MOVE_SLOP_PX = 10;

export interface GestureTimers {
	setTimeout(fn: () => void, ms: number): unknown;
	clearTimeout(handle: unknown): void;
}

export interface GestureHandlers {
	/** A lone tap or click once no second one can follow. */
	onSingleTap(pointer: GesturePointer): void;
	/** A seek step; `count` is how many taps have accumulated on this side. */
	onSeek(side: GestureSide, count: number, x: number, y: number): void;
	/** Accumulated seeking ended (idle, other side, hold, cancel). */
	onSeekEnd(): void;
	onHoldStart(): void;
	onHoldEnd(): void;
	/** Two quick mouse clicks. */
	onDoubleClick(): void;
}

export interface GestureOptions {
	timers?: GestureTimers;
	/** Whether a hold may start (e.g. video is playing). */
	canHold?: () => boolean;
}

const realTimers: GestureTimers = {
	setTimeout: (fn, ms) => setTimeout(fn, ms),
	clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>)
};

export function createGestureTracker(handlers: GestureHandlers, options: GestureOptions = {}) {
	const timers = options.timers ?? realTimers;

	let activePointer: number | undefined;
	let pointerKind: GesturePointer = 'touch';
	let startX = 0;
	let startY = 0;
	let downSide: GestureSide = 'left';
	let moved = false;
	let holding = false;
	let holdTimer: unknown;

	// A tap waiting to learn whether a second one follows.
	let pendingTap: { side: GestureSide; handle: unknown; pointer: GesturePointer } | undefined;
	let seekSide: GestureSide | undefined;
	let seekCount = 0;
	let seekIdleTimer: unknown;

	function clearHold() {
		if (holdTimer !== undefined) timers.clearTimeout(holdTimer);
		holdTimer = undefined;
	}

	function clearPending() {
		if (pendingTap) timers.clearTimeout(pendingTap.handle);
		pendingTap = undefined;
	}

	function endSeek() {
		if (seekIdleTimer !== undefined) timers.clearTimeout(seekIdleTimer);
		seekIdleTimer = undefined;
		if (seekSide === undefined) return;
		seekSide = undefined;
		seekCount = 0;
		handlers.onSeekEnd();
	}

	function seekStep(side: GestureSide, x: number, y: number) {
		seekSide = side;
		seekCount++;
		if (seekIdleTimer !== undefined) timers.clearTimeout(seekIdleTimer);
		seekIdleTimer = timers.setTimeout(endSeek, SEEK_IDLE_MS);
		handlers.onSeek(side, seekCount, x, y);
	}

	function endHold() {
		if (!holding) return;
		holding = false;
		handlers.onHoldEnd();
	}

	function reset() {
		clearHold();
		activePointer = undefined;
		moved = false;
	}

	return {
		down(id: number, pointer: GesturePointer, x: number, y: number, side: GestureSide) {
			if (activePointer !== undefined && activePointer !== id) {
				// A second finger: pinch or two-finger gestures are not ours.
				clearHold();
				clearPending();
				endHold();
				endSeek();
				moved = true;
				return;
			}
			activePointer = id;
			pointerKind = pointer;
			startX = x;
			startY = y;
			downSide = side;
			moved = false;
			clearHold();
			holdTimer = timers.setTimeout(() => {
				holdTimer = undefined;
				if (moved || activePointer === undefined) return;
				if (options.canHold && !options.canHold()) return;
				clearPending();
				endSeek();
				holding = true;
				handlers.onHoldStart();
			}, HOLD_MS);
		},

		move(id: number, x: number, y: number) {
			if (id !== activePointer || moved || holding) return;
			if (Math.hypot(x - startX, y - startY) > MOVE_SLOP_PX) {
				moved = true;
				clearHold();
			}
		},

		up(id: number, x: number, y: number) {
			if (id !== activePointer) return;
			const wasHolding = holding;
			const wasMoved = moved;
			const side = downSide;
			const pointer = pointerKind;
			reset();

			if (wasHolding) {
				endHold();
				return;
			}
			if (wasMoved) return;

			if (pointer === 'mouse') {
				if (pendingTap) {
					clearPending();
					handlers.onDoubleClick();
					return;
				}
				pendingTap = {
					side,
					pointer,
					handle: timers.setTimeout(() => {
						pendingTap = undefined;
						handlers.onSingleTap('mouse');
					}, DOUBLE_TAP_MS)
				};
				return;
			}

			// Touch. While seeking, taps on the same side keep adding.
			if (seekSide === side) {
				seekStep(side, x, y);
				return;
			}
			if (seekSide !== undefined) endSeek();

			if (pendingTap && pendingTap.side === side) {
				clearPending();
				seekStep(side, x, y);
				return;
			}
			clearPending();
			pendingTap = {
				side,
				pointer,
				handle: timers.setTimeout(() => {
					pendingTap = undefined;
					handlers.onSingleTap('touch');
				}, DOUBLE_TAP_MS)
			};
		},

		cancel(id: number) {
			if (id !== activePointer) return;
			reset();
			endHold();
		},

		/** Whether the press that just ended was a hold, so the click it produces is ignored. */
		get holding() {
			return holding;
		},

		destroy() {
			clearHold();
			clearPending();
			if (seekIdleTimer !== undefined) timers.clearTimeout(seekIdleTimer);
			seekIdleTimer = undefined;
			seekSide = undefined;
			seekCount = 0;
			endHold();
			activePointer = undefined;
		}
	};
}

/** Seek target for a double-tap step, clamped to what is known to exist. */
export function seekTarget(
	current: number,
	side: GestureSide,
	step: number,
	maxKnown: number
): number {
	const raw = side === 'left' ? current - step : current + step;
	const upper = maxKnown > 0 ? maxKnown : Number.POSITIVE_INFINITY;
	return Math.min(upper, Math.max(0, raw));
}

/** How far two fingers must spread (or close) before the picture switches. */
export const PINCH_RATIO = 1.15;

/**
 * Whether the video fills the screen (cropped) after a pinch, from the distance
 * between the two fingers when they went down and now. Spreading past the
 * ratio fills, closing past it fits again, anything between keeps the current
 * mode, so a small wobble never flips it.
 */
export function pinchFill(startDistance: number, distance: number, fill: boolean): boolean {
	if (!(startDistance > 0) || !(distance > 0)) return fill;
	const ratio = distance / startDistance;
	if (ratio >= PINCH_RATIO) return true;
	if (ratio <= 1 / PINCH_RATIO) return false;
	return fill;
}
