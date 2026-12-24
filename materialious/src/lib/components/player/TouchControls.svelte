<script lang="ts">
	import { _ } from '#lib/i18n';
	import { isAndroidTv, isMobile } from '#lib/utils';
	import { playerDoubleTapSeek } from '#lib/player/index';
	import {
		createGestureTracker,
		pinchFill,
		seekTarget,
		type GesturePointer,
		type GestureSide
	} from '#lib/player/gestures';
	import { onDestroy } from 'svelte';
	import { SvelteMap } from 'svelte/reactivity';

	const HOLD_PLAYBACK_RATE = 2;

	let {
		playerElement,
		showControls,
		showPlayerUI,
		hidePlayerUI,
		toggleVideoPlaybackStatus,
		toggleFullscreen,
		playerMaxKnownTime = $bindable(),
		playerIsBuffering = $bindable(),
		playerInitalInteract = $bindable()
	}: {
		showControls: boolean;
		showPlayerUI: () => void;
		hidePlayerUI: () => void;
		toggleVideoPlaybackStatus: () => void;
		toggleFullscreen: () => void;
		playerElement: HTMLMediaElement | undefined;
		playerMaxKnownTime: number;
		playerIsBuffering: boolean;
		playerInitalInteract: boolean;
	} = $props();

	// Android TV keeps its original tap handling; the D-pad is handled elsewhere.
	const legacyTv = isAndroidTv();

	let seekOverlay:
		{ side: GestureSide; total: number; x: number; y: number; key: number } | undefined = $state();
	let holdActive = $state(false);
	let rateBeforeHold = 1;
	let surface: HTMLDivElement | undefined = $state();

	const tracker = createGestureTracker(
		{
			onSingleTap(pointer: GesturePointer) {
				if (pointer === 'mouse') {
					toggleVideoPlaybackStatus();
				} else if (showControls) {
					hidePlayerUI();
				} else {
					showPlayerUI();
				}
			},
			onSeek(side, count, x, y) {
				if (!playerElement) return;
				playerElement.currentTime = seekTarget(
					playerElement.currentTime,
					side,
					playerDoubleTapSeek,
					playerMaxKnownTime
				);
				const rect = surface?.getBoundingClientRect();
				seekOverlay = {
					side,
					total: count * playerDoubleTapSeek,
					x: rect ? x - rect.left : 0,
					y: rect ? y - rect.top : 0,
					key: count
				};
			},
			onSeekEnd() {
				seekOverlay = undefined;
			},
			onHoldStart() {
				if (!playerElement) return;
				rateBeforeHold = playerElement.playbackRate;
				playerElement.playbackRate = HOLD_PLAYBACK_RATE;
				holdActive = true;
			},
			onHoldEnd() {
				if (playerElement && holdActive) playerElement.playbackRate = rateBeforeHold;
				holdActive = false;
			},
			onDoubleClick() {
				toggleFullscreen();
			}
		},
		{ canHold: () => !!playerElement && !playerElement.paused }
	);

	function sideOf(event: PointerEvent): GestureSide {
		const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
		return event.clientX - rect.left < rect.width / 2 ? 'left' : 'right';
	}

	function kindOf(event: PointerEvent): GesturePointer {
		return event.pointerType === 'mouse' ? 'mouse' : 'touch';
	}

	// Pinch in full screen: spread to fill the screen (cropped), close to fit.
	const touches = new SvelteMap<number, { x: number; y: number }>();
	let pinchStart = 0;
	let fillScreen = false;

	function touchDistance(): number {
		const [a, b] = [...touches.values()];
		return Math.hypot(a.x - b.x, a.y - b.y);
	}

	function applyFill(fill: boolean) {
		fillScreen = fill;
		if (playerElement instanceof HTMLVideoElement) {
			playerElement.style.objectFit = fill ? 'cover' : '';
		}
	}

	function resetFill() {
		if (fillScreen) applyFill(false);
	}

	$effect(() => {
		document.addEventListener('fullscreenchange', onFullscreenChange);
		return () => {
			document.removeEventListener('fullscreenchange', onFullscreenChange);
			resetFill();
		};
	});

	function onFullscreenChange() {
		if (!document.fullscreenElement) resetFill();
	}

	function trackPinch(event: PointerEvent) {
		if (event.pointerType === 'mouse') return;
		if (event.type === 'pointerdown' || event.type === 'pointermove') {
			if (event.type === 'pointermove' && !touches.has(event.pointerId)) return;
			touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
			if (touches.size === 2) {
				if (event.type === 'pointerdown') pinchStart = touchDistance();
				else if (document.fullscreenElement) {
					const fill = pinchFill(pinchStart, touchDistance(), fillScreen);
					if (fill !== fillScreen) applyFill(fill);
				}
			}
		} else {
			touches.delete(event.pointerId);
		}
	}

	function onPointerDown(event: PointerEvent) {
		if (!playerElement) return;
		if (event.pointerType === 'mouse' && event.button !== 0) return;
		trackPinch(event);
		(event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
		tracker.down(event.pointerId, kindOf(event), event.clientX, event.clientY, sideOf(event));
	}

	function onPointerMove(event: PointerEvent) {
		trackPinch(event);
		tracker.move(event.pointerId, event.clientX, event.clientY);
	}

	function onPointerUp(event: PointerEvent) {
		trackPinch(event);
		tracker.up(event.pointerId, event.clientX, event.clientY);
	}

	function onPointerCancel(event: PointerEvent) {
		trackPinch(event);
		tracker.cancel(event.pointerId);
	}

	// Legacy Android TV path (unchanged behaviour).
	let clickCount = $state(0);
	let clickCounterTimeout: ReturnType<typeof setTimeout>;
	let seekDirection: 'forwards' | 'backwards' | undefined = $state();

	function onTouchControl(type: 'pause' | 'seekLeft' | 'seekRight') {
		seekDirection = undefined;

		if (!playerElement) return;

		if (isMobile() && playerInitalInteract) {
			showPlayerUI();
			playerInitalInteract = false;
			clickCount = 0;
			return;
		}

		clickCount++;

		if (clickCounterTimeout) clearTimeout(clickCounterTimeout);

		clickCounterTimeout = setTimeout(() => {
			if (clickCount == 1) {
				toggleVideoPlaybackStatus();
			}
			clickCount = 0;
		}, 200);

		if (clickCount < 2) return;

		if (type === 'seekLeft') {
			seekDirection = 'backwards';
			playerElement.currentTime = Math.max(0, playerElement.currentTime - playerDoubleTapSeek);
		} else if (type === 'pause') {
			toggleFullscreen();
		} else {
			seekDirection = 'forwards';
			playerElement.currentTime = Math.min(
				playerMaxKnownTime,
				playerElement.currentTime + playerDoubleTapSeek
			);
		}
	}

	onDestroy(() => {
		if (clickCounterTimeout) clearTimeout(clickCounterTimeout);
		tracker.destroy();
	});
</script>

{#if legacyTv}
	<div id="player-center">
		<div class="grid">
			<div class="s4 m4 l4" onclick={() => onTouchControl('seekLeft')} role="presentation">
				{#if clickCount > 1 && seekDirection === 'backwards'}
					<div class="seek-double-click" class:buffer-left={seekDirection === 'backwards'}>
						<h4>-{(clickCount - 1) * playerDoubleTapSeek}</h4>
					</div>
				{/if}
			</div>
			<div class="s4 m4 l4" onclick={() => onTouchControl('pause')} role="presentation">
				<div class="player-status">
					{#if playerIsBuffering}
						<progress class="circle large indeterminate" value="50" max="100"></progress>
					{/if}
				</div>
			</div>
			<div class="s4 m4 l4" onclick={() => onTouchControl('seekRight')} role="presentation">
				{#if clickCount > 1 && seekDirection === 'forwards'}
					<div class="seek-double-click" class:buffer-right={seekDirection === 'forwards'}>
						<h4>+{(clickCount - 1) * playerDoubleTapSeek}</h4>
					</div>
				{/if}
			</div>
		</div>
	</div>
{:else}
	<div id="player-center">
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div
			class="gesture-surface"
			bind:this={surface}
			onpointerdown={onPointerDown}
			onpointermove={onPointerMove}
			onpointerup={onPointerUp}
			onpointercancel={onPointerCancel}
			onlostpointercapture={onPointerCancel}
			data-holding={holdActive ? '' : undefined}
			oncontextmenu={(event) => event.preventDefault()}
		>
			{#if seekOverlay}
				{#key seekOverlay.side}
					<div
						class="seek-ripple"
						class:ripple-left={seekOverlay.side === 'left'}
						class:ripple-right={seekOverlay.side === 'right'}
						role="status"
						aria-live="polite"
					>
						{#key seekOverlay.key}
							<span
								class="ripple-dot"
								style:left="{seekOverlay.x -
									(seekOverlay.side === 'right' ? surface!.clientWidth / 2 : 0)}px"
								style:top="{seekOverlay.y}px"
							></span>
						{/key}
						<div class="seek-label">
							<span class="arrows" class:mirrored={seekOverlay.side === 'left'} aria-hidden="true">
								<i>play_arrow</i><i>play_arrow</i><i>play_arrow</i>
							</span>
							<span>{$_('player.gestures.seconds', { count: seekOverlay.total })}</span>
						</div>
					</div>
				{/key}
			{/if}
		</div>
		{#if playerIsBuffering}
			<div class="player-status">
				<progress class="circle large indeterminate" value="50" max="100"></progress>
			</div>
		{/if}
		{#if holdActive}
			<div
				class="speed-pill"
				class:below-controls={showControls}
				role="status"
				aria-label={$_('player.gestures.speed', { rate: HOLD_PLAYBACK_RATE })}
			>
				<i aria-hidden="true">fast_forward</i>
				<span aria-hidden="true">{HOLD_PLAYBACK_RATE}x</span>
			</div>
		{/if}
	</div>
{/if}

<style>
	#player-center {
		position: absolute;
		width: 100%;
		height: 100%;
	}

	#player-center > .grid {
		box-sizing: border-box;
		block-size: 100%;
		padding-bottom: 5rem;
		grid-template-rows: minmax(0, 1fr);
	}

	.seek-double-click {
		background-color: var(--secondary-container);
		height: var(--video-player-height);
		color: var(--secondary);
		width: 100%;
		opacity: 0.8;
		padding: 1em;
		display: flex;
		justify-content: center;
		align-items: center;
		user-select: none;
	}

	.seek-double-click.buffer-right {
		border-top-left-radius: 0.25rem;
		border-bottom-left-radius: 0.25rem;
	}

	.seek-double-click.buffer-left {
		border-top-right-radius: 0.25rem;
		border-bottom-right-radius: 0.25rem;
	}

	.player-status {
		display: flex;
		justify-content: center;
		align-items: center;
		height: 100%;
	}

	.gesture-surface {
		position: absolute;
		inset: 0;
		touch-action: pan-y;
		user-select: none;
		-webkit-user-select: none;
		-webkit-touch-callout: none;
		-webkit-tap-highlight-color: transparent;
	}

	#player-center > .player-status {
		position: absolute;
		inset: 0;
		pointer-events: none;
	}

	.seek-ripple {
		position: absolute;
		top: 0;
		bottom: 0;
		width: 50%;
		overflow: hidden;
		display: flex;
		justify-content: center;
		align-items: center;
		background-color: rgb(0 0 0 / 0.4);
		color: white;
		pointer-events: none;
		animation: seek-in 150ms ease-out;
	}

	.ripple-left {
		left: 0;
		border-radius: 0 50% 50% 0 / 0 100% 100% 0;
	}

	.ripple-right {
		right: 0;
		border-radius: 50% 0 0 50% / 100% 0 0 100%;
	}

	.ripple-dot {
		position: absolute;
		width: 10rem;
		height: 10rem;
		margin: -5rem 0 0 -5rem;
		border-radius: 50%;
		background-color: rgb(255 255 255 / 0.25);
		animation: seek-ripple 500ms ease-out forwards;
	}

	.seek-label {
		position: relative;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.25rem;
		font-weight: 500;
		text-shadow: 0 0 4px rgb(0 0 0 / 0.6);
	}

	.arrows {
		display: flex;
	}

	.arrows.mirrored {
		transform: scaleX(-1);
	}

	.arrows i {
		font-size: 1.75rem;
		margin-inline: -0.5rem;
		animation: seek-arrow 600ms ease-in-out infinite;
	}

	.arrows i:nth-child(2) {
		animation-delay: 120ms;
	}

	.arrows i:nth-child(3) {
		animation-delay: 240ms;
	}

	.speed-pill {
		position: absolute;
		top: 1rem;
		left: 50%;
		transform: translateX(-50%);
		z-index: 3;
		display: flex;
		align-items: center;
		gap: 0.25rem;
		padding: 0.25rem 0.75rem;
		border-radius: 1rem;
		background-color: rgb(0 0 0 / 0.65);
		color: white;
		font-weight: 500;
		pointer-events: none;
		user-select: none;
	}

	.speed-pill.below-controls {
		top: 4rem;
	}

	@keyframes seek-in {
		from {
			opacity: 0;
		}
	}

	@keyframes seek-ripple {
		from {
			transform: scale(0.2);
			opacity: 1;
		}
		to {
			transform: scale(1.6);
			opacity: 0;
		}
	}

	@keyframes seek-arrow {
		0%,
		100% {
			opacity: 0.3;
		}
		50% {
			opacity: 1;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.seek-ripple,
		.ripple-dot,
		.arrows i {
			animation: none;
		}
	}
</style>
