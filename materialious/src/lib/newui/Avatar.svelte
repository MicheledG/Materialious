<script lang="ts">
	import { avatarHue, avatarInitial } from './book';

	let {
		label,
		size = 32,
		guest = false,
		ring = false
	}: { label: string; size?: number; guest?: boolean; ring?: boolean } = $props();
</script>

<span
	class="nu-av"
	class:ring
	style:width="{size}px"
	style:height="{size}px"
	style:font-size="{Math.round(size * 0.46)}px"
	style:background={guest ? 'var(--nu-guest)' : `hsl(${avatarHue(label)}, 50%, 40%)`}
	aria-hidden="true">{avatarInitial(label)}</span
>
