<script lang="ts">
	import { _ } from '#lib/i18n/index';

	let {
		state,
		empty = '',
		onretry
	}: { state: 'loading' | 'ready' | 'error' | 'empty'; empty?: string; onretry?: () => void } = $props();
</script>

{#if state === 'loading'}
	<div class="tv-status"><span class="tv-spinner"></span></div>
{:else if state === 'error'}
	<div class="tv-status">
		<div class="tv-status-text">{$_('tv.loadFailed')}</div>
		{#if onretry}<button class="tv-button" onclick={onretry}>{$_('newUi.retry')}</button>{/if}
	</div>
{:else if state === 'empty'}
	<div class="tv-status"><div class="tv-status-text">{empty}</div></div>
{/if}
