<script lang="ts">
	import { qrPath } from '#lib/qr/matrix';

	// A QR code drawn as one SVG path, white margin included: a scanner needs the
	// four-module quiet zone, and a dark theme or a TV backdrop must not eat it.
	let { text, size = 240, label = '' }: { text: string; size?: number; label?: string } = $props();

	const QUIET = 4;
	const code = $derived(qrPath(text));
	const box = $derived(code.size + QUIET * 2);
</script>

<svg
	class="qr-code"
	width={size}
	height={size}
	viewBox="0 0 {box} {box}"
	shape-rendering="crispEdges"
	role="img"
	aria-label={label}
	data-testid="qr-code"
	data-qr-text={text}
>
	<rect width={box} height={box} fill="#fff" />
	<path d={code.path} transform="translate({QUIET} {QUIET})" fill="#000" />
</svg>

<style>
	.qr-code {
		display: block;
		flex: none;
		max-width: 100%;
		height: auto;
		border-radius: 0.5rem;
	}
</style>
