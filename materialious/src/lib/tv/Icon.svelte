<script lang="ts">
	import { ICONS, type IconName } from './icons';

	let { name, size = 40 }: { name: IconName; size?: number } = $props();
</script>

<svg class="tv-icon" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
	<path d={ICONS[name]} fill="currentColor" />
</svg>
