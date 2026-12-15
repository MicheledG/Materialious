<script lang="ts">
	import { clock, secondsLeft } from '#lib/qr/renewal';

	// How long the code on screen still works: a ring that drains and mm:ss. The
	// code is replaced by a new one when this reaches zero, so it never shows 0:00 for long.
	let {
		expires,
		total = 300_000,
		size = 40,
		stroke = 4,
		fontSize = 0
	}: {
		expires: number;
		total?: number;
		size?: number;
		stroke?: number;
		fontSize?: number;
	} = $props();

	let now = $state(Date.now());

	$effect(() => {
		void expires;
		now = Date.now();
		const timer = setInterval(() => (now = Date.now()), 1000);
		return () => clearInterval(timer);
	});

	const left = $derived(secondsLeft(expires, now));
	const radius = $derived((size - stroke) / 2);
	const circumference = $derived(2 * Math.PI * radius);
	const fraction = $derived(expires ? Math.min(1, Math.max(0, (expires - now) / total)) : 0);
</script>

<span class="code-countdown" data-testid="code-countdown" data-left={left}>
	<svg width={size} height={size} viewBox="0 0 {size} {size}" aria-hidden="true">
		<circle
			cx={size / 2}
			cy={size / 2}
			r={radius}
			fill="none"
			stroke="currentColor"
			stroke-opacity="0.2"
			stroke-width={stroke}
		/>
		<circle
			class="ring"
			cx={size / 2}
			cy={size / 2}
			r={radius}
			fill="none"
			stroke="currentColor"
			stroke-width={stroke}
			stroke-linecap="round"
			stroke-dasharray={circumference}
			stroke-dashoffset={circumference * (1 - fraction)}
			transform="rotate(-90 {size / 2} {size / 2})"
		/>
	</svg>
	<span class="time" style:font-size={fontSize ? `${fontSize}px` : undefined}>{clock(left)}</span>
</span>

<style>
	.code-countdown {
		display: inline-flex;
		align-items: center;
		gap: 0.5em;
		font-variant-numeric: tabular-nums;
	}

	.ring {
		transition: stroke-dashoffset 1s linear;
	}
</style>
