<script lang="ts">
	let { src, alt = '', className = '' }: { src: string; alt?: string; className?: string } = $props();
</script>

{#if src}
	<img class={className} {src} {alt} />
{/if}
