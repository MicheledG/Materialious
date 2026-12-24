// Touch drag between the pinned watch-page player and the miniplayer, as in
// the YouTube phone app: the player follows the finger and settles with the
// finger's speed. It only moves the element; leaving or entering the watch
// page (and so the miniplayer layout) is the caller's, and the Player
// component, which stays mounted, never reloads the video.

import {
	dragVelocity,
	dragVelocityX,
	shouldDismiss,
	startsHorizontal,
	directionAllowed,
	followDistance,
	settleDuration,
	shouldSwitch,
	startsVertical,
	type DragSample,
	type MiniDragMode
} from './miniDragLogic';

export interface MiniDragOptions {
	/** What the player is now; `null` turns the gesture off (desktop, fullscreen). */
	mode: MiniDragMode | null;
	/** True while a drag must not start (a browser fullscreen, say). */
	blocked?: () => boolean;
	/** Dragged down far enough: go to the miniplayer. */
	onMinimise: () => void;
	/** Dragged up far enough: back to the watch page. */
	onExpand: () => void;
	/** The miniplayer was swiped away sideways: stop the video and close it. */
	onDismiss?: () => void;
}

// Controls inside the player keep their own touches (seek bar, buttons, menus).
const OWN_TOUCH = '#player-controls, button, input, menu, dialog, [role=slider], [role=button]';

export function miniDrag(node: HTMLElement, options: MiniDragOptions) {
	let opts = options;
	let pointer: number | undefined;
	let startX = 0;
	let startY = 0;
	let engaged = false;
	let axis: 'y' | 'x' = 'y';
	let mode: MiniDragMode = 'full';
	let samples: DragSample[] = [];
	let height = 1;
	let width = 1;
	let suppressClick = false;
	let clearTimer: ReturnType<typeof setTimeout> | undefined;

	const clear = () => {
		clearTimeout(clearTimer);
		node.style.transform = '';
		node.style.opacity = '';
		node.style.transition = '';
		node.style.willChange = '';
	};

	function apply(dy: number) {
		const moved = followDistance(dy, mode);
		node.style.transform = `translateY(${moved}px)`;
		// Dimming only hints at the way out; the other way would otherwise fade a player that stays.
		node.style.opacity = String(
			mode === 'full' ? Math.max(0.55, 1 - Math.max(0, moved) / (height * 1.4)) : 1
		);
	}

	function applyX(dx: number) {
		node.style.transform = `translateX(${dx}px)`;
		node.style.opacity = String(Math.max(0.3, 1 - Math.abs(dx) / (width * 1.2)));
	}

	function settleX(dx: number, velocity: number) {
		const leave = !!opts.onDismiss && shouldDismiss(dx, velocity, width);
		const to = leave ? Math.sign(dx || velocity) * width * 1.1 : 0;
		const duration = settleDuration(to - dx, velocity);
		node.style.transition = `transform ${duration}ms cubic-bezier(0.2, 0.9, 0.3, 1), opacity ${duration}ms ease-out`;
		node.style.transform = `translateX(${to}px)`;
		node.style.opacity = leave ? '0' : '1';
		let finished = false;
		const done = () => {
			if (finished) return;
			finished = true;
			node.removeEventListener('transitionend', done);
			if (leave) {
				opts.onDismiss?.();
				clearTimer = setTimeout(clear, 700);
			} else {
				clear();
			}
		};
		node.addEventListener('transitionend', done);
		setTimeout(done, duration + 80);
	}

	function settle(dy: number, velocity: number) {
		const leave = shouldSwitch(dy, velocity, mode, height);
		const from = followDistance(dy, mode);
		const to = leave ? (mode === 'full' ? height * 0.6 : -height * 0.6) : 0;
		const duration = settleDuration(to - from, velocity);
		node.style.transition = `transform ${duration}ms cubic-bezier(0.2, 0.9, 0.3, 1), opacity ${duration}ms ease-out`;
		node.style.transform = `translateY(${to}px)`;
		node.style.opacity = leave && mode === 'full' ? '0.4' : '1';
		let finished = false;
		const done = () => {
			if (finished) return;
			finished = true;
			node.removeEventListener('transitionend', done);
			if (leave) {
				// The caller flips the layout; the style clears when it has (or after a moment).
				(mode === 'full' ? opts.onMinimise : opts.onExpand)();
				clearTimer = setTimeout(clear, 700);
			} else {
				clear();
			}
		};
		node.addEventListener('transitionend', done);
		setTimeout(done, duration + 80);
	}

	function down(event: PointerEvent) {
		if (event.pointerType !== 'touch' || !event.isPrimary) return;
		const current = opts.mode;
		if (!current || opts.blocked?.()) return;
		const target = event.target as Element | null;
		const ownTouch = target?.closest(OWN_TOUCH);
		const link = target?.closest('a');
		if (ownTouch && !(current === 'mini' && link?.classList.contains('pip-video-link'))) return;
		clear();
		pointer = event.pointerId;
		mode = current;
		startX = event.clientX;
		startY = event.clientY;
		samples = [{ y: event.clientY, x: event.clientX, t: event.timeStamp }];
		axis = 'y';
		engaged = false;
		const box = node.getBoundingClientRect();
		height = Math.max(box.height, 120);
		width = Math.max(box.width, 120);
	}

	function move(event: PointerEvent) {
		if (event.pointerId !== pointer) return;
		const dx = event.clientX - startX;
		const dy = event.clientY - startY;
		if (!engaged) {
			// A press held for 2x drifts: it is not a drag, and its release belongs to the player.
			if (node.querySelector('[data-holding]')) {
				pointer = undefined;
				return;
			}
			if (mode === 'mini' && opts.onDismiss && startsHorizontal(dx, dy)) {
				axis = 'x';
			} else {
				if (!startsVertical(dx, dy)) return;
				if (!directionAllowed(dy, mode)) {
					pointer = undefined;
					return;
				}
				axis = 'y';
			}
			engaged = true;
			node.style.willChange = 'transform';
			try {
				node.setPointerCapture(event.pointerId);
			} catch {
				// The pointer may already be gone.
			}
		}
		samples.push({ y: event.clientY, x: event.clientX, t: event.timeStamp });
		if (samples.length > 12) samples.shift();
		if (axis === 'x') applyX(dx);
		else apply(dy);
		event.preventDefault();
		event.stopPropagation();
	}

	function up(event: PointerEvent) {
		if (event.pointerId !== pointer) return;
		pointer = undefined;
		if (!engaged) return;
		engaged = false;
		suppressClick = true;
		setTimeout(() => (suppressClick = false), 350);
		const dy = event.clientY - startY;
		if (axis === 'x') settleX(event.clientX - startX, dragVelocityX(samples));
		else settle(dy, dragVelocity(samples));
		event.stopPropagation();
	}

	function cancel(event: PointerEvent) {
		if (event.pointerId !== pointer) return;
		pointer = undefined;
		if (engaged) {
			engaged = false;
			if (axis === 'x') settleX(0, 0);
			else settle(0, 0);
		}
	}

	function click(event: MouseEvent) {
		if (!suppressClick) return;
		event.preventDefault();
		event.stopPropagation();
	}

	node.addEventListener('pointerdown', down, true);
	node.addEventListener('pointermove', move, true);
	node.addEventListener('pointerup', up, true);
	node.addEventListener('pointercancel', cancel, true);
	node.addEventListener('click', click, true);

	return {
		update(next: MiniDragOptions) {
			const flipped = next.mode !== opts.mode;
			opts = next;
			// The layout flipped under a finished drag: the node is where it belongs now.
			if (flipped && pointer === undefined && !engaged) clear();
		},
		destroy() {
			clear();
			node.removeEventListener('pointerdown', down, true);
			node.removeEventListener('pointermove', move, true);
			node.removeEventListener('pointerup', up, true);
			node.removeEventListener('pointercancel', cancel, true);
			node.removeEventListener('click', click, true);
		}
	};
}
