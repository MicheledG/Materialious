// The arithmetic of dragging the phone player between the watch page and the
// miniplayer. Pure, so it is unit tested with `node --test`.

export type MiniDragMode = 'full' | 'mini';

export interface DragSample {
	y: number;
	/** Horizontal position; only the miniplayer's sideways dismissal reads it. */
	x?: number;
	/** Milliseconds. */
	t: number;
}

/** Vertical speed in px/ms over the last `windowMs` of the samples; positive is downwards. */
export function dragVelocity(samples: readonly DragSample[], windowMs = 100): number {
	const last = samples.at(-1);
	if (!last) return 0;
	const first = samples.find((sample) => last.t - sample.t <= windowMs) ?? last;
	const dt = last.t - first.t;
	return dt > 0 ? (last.y - first.y) / dt : 0;
}

/** Horizontal speed in px/ms over the last `windowMs` of the samples; positive is to the right. */
export function dragVelocityX(samples: readonly DragSample[], windowMs = 100): number {
	return dragVelocity(
		samples.map((sample) => ({ y: sample.x ?? 0, t: sample.t })),
		windowMs
	);
}

/** A sideways drag starts when the finger has gone horizontally further than the slop and mostly horizontally. */
export function startsHorizontal(dx: number, dy: number, slop = 8): boolean {
	return Math.abs(dx) > slop && Math.abs(dx) > Math.abs(dy) * 1.2;
}

/** Whether a sideways drag of the miniplayer dismisses it: past 40 % of its width, or a flick. */
export function shouldDismiss(dx: number, velocity: number, width: number): boolean {
	const travel = Math.abs(dx);
	const sameWay = Math.sign(dx) === Math.sign(velocity);
	return (
		travel > width * 0.4 || (sameWay && Math.abs(velocity) > FLICK_SPEED && travel > FLICK_MIN_PX)
	);
}

/** Pixels the player moves for a finger travel of `dy`: the way it can go follows 1:1, the other resists. */
export function followDistance(dy: number, mode: MiniDragMode): number {
	const free = mode === 'full' ? dy > 0 : dy < 0;
	return free ? dy : dy * 0.18;
}

export const FLICK_SPEED = 0.45;
export const FLICK_MIN_PX = 24;

/** Whether the drag ends in the other state: far enough, or a flick in that direction. */
export function shouldSwitch(
	dy: number,
	velocity: number,
	mode: MiniDragMode,
	height: number
): boolean {
	// Minimising is a drag down, expanding a drag up.
	const travel = mode === 'full' ? dy : -dy;
	const speed = mode === 'full' ? velocity : -velocity;
	if (travel <= 0) return false;
	return (
		travel > height * (mode === 'full' ? 0.3 : 0.4) ||
		(speed > FLICK_SPEED && travel > FLICK_MIN_PX)
	);
}

/** How long the settling animation lasts: the faster the finger, the shorter, within bounds. */
export function settleDuration(remainingPx: number, velocity: number): number {
	const speed = Math.abs(velocity);
	const ms = speed > 0.05 ? Math.abs(remainingPx) / speed : 260;
	return Math.round(Math.min(320, Math.max(110, ms)));
}

/** A drag starts when the finger has gone vertically further than the slop and mostly vertically. */
export function startsVertical(dx: number, dy: number, slop = 8): boolean {
	return Math.abs(dy) > slop && Math.abs(dy) > Math.abs(dx) * 1.2;
}

/** The direction the drag may start in for a mode: down from the watch page, up from the miniplayer. */
export function directionAllowed(dy: number, mode: MiniDragMode): boolean {
	return mode === 'full' ? dy > 0 : dy < 0;
}
