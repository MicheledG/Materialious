<script lang="ts">
	import ArrowDown from '@lucide/svelte/icons/arrow-down';
	import type { Snippet } from 'svelte';
	import { Spinner } from '#lib/newui/ui/spinner/index.js';
	import {
		pullMove,
		pullProgress,
		pullReleases,
		pullStart,
		pullDistance,
		PULL_THRESHOLD,
		type PullState
	} from './pullRefresh';

	let { onrefresh, children }: { onrefresh: () => Promise<unknown>; children: Snippet } = $props();

	let root: HTMLDivElement | undefined = $state();
	let pull: PullState | undefined;
	let distance = $state(0);
	let refreshing = $state(false);
	let dragging = $state(false);

	// The page scrolls in the shell's own container, so that is the one whose top matters.
	function scroller(from: HTMLElement): HTMLElement {
		for (let node = from.parentElement; node; node = node.parentElement) {
			const overflow = getComputedStyle(node).overflowY;
			if (overflow === 'auto' || overflow === 'scroll') return node;
		}
		return document.documentElement;
	}

	$effect(() => {
		if (!root || !window.matchMedia('(pointer: coarse)').matches) return;
		const element = root;
		const area = scroller(element);
		const onStart = (event: TouchEvent) => {
			if (refreshing || event.touches.length !== 1) return;
			const touch = event.touches[0];
			pull = pullStart(touch.clientX, touch.clientY, area.scrollTop);
		};
		const onMove = (event: TouchEvent) => {
			if (!pull) return;
			const touch = event.touches[0];
			pull = pullMove(pull, touch.clientX, touch.clientY, area.scrollTop);
			dragging = pull.startY !== null && !pull.cancelled && pull.distance > 0;
			distance = pull.distance;
		};
		const onEnd = () => {
			const release = pull && pullReleases(pull);
			pull = undefined;
			dragging = false;
			if (!release) {
				distance = 0;
				return;
			}
			refreshing = true;
			distance = pullDistance(PULL_THRESHOLD);
			void Promise.resolve(onrefresh())
				.catch(() => undefined)
				.finally(() => {
					refreshing = false;
					distance = 0;
				});
		};
		element.addEventListener('touchstart', onStart, { passive: true });
		element.addEventListener('touchmove', onMove, { passive: true });
		element.addEventListener('touchend', onEnd);
		element.addEventListener('touchcancel', onEnd);
		return () => {
			element.removeEventListener('touchstart', onStart);
			element.removeEventListener('touchmove', onMove);
			element.removeEventListener('touchend', onEnd);
			element.removeEventListener('touchcancel', onEnd);
		};
	});

	const progress = $derived(pullProgress(distance));
</script>

<div bind:this={root} data-slot="pull-refresh" class="relative">
	<div
		class="pointer-events-none absolute inset-x-0 top-0 z-10 flex justify-center"
		style:transform={`translateY(${distance - 48}px)`}
		style:opacity={refreshing ? 1 : progress}
		style:transition={dragging ? 'none' : 'transform 200ms, opacity 200ms'}
	>
		<span
			class="bg-background text-foreground ring-foreground/10 flex size-10 items-center justify-center rounded-full shadow-md ring-1"
		>
			{#if refreshing}
				<Spinner class="size-5" />
			{:else}
				<ArrowDown
					class="size-5 transition-transform"
					style={`transform: rotate(${progress >= 1 ? 180 : 0}deg)`}
					aria-hidden="true"
				/>
			{/if}
		</span>
	</div>
	<div
		style:transform={distance > 0 ? `translateY(${distance}px)` : undefined}
		style:transition={dragging ? 'none' : 'transform 200ms'}
	>
		{@render children()}
	</div>
</div>
