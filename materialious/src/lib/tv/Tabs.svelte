<script lang="ts">
	let {
		tabs,
		active,
		onpick
	}: { tabs: { id: string; label: string }[]; active: string; onpick: (id: string) => void } = $props();
</script>

<div class="tv-tabs">
	{#each tabs as tab (tab.id)}
		<button class="tv-tab" class:tv-tab-on={active === tab.id} onclick={() => onpick(tab.id)}>
			{tab.label}
		</button>
	{/each}
</div>
