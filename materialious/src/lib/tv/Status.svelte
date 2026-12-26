<script lang="ts">
	import { _ } from '#lib/i18n/index';
	import { settled } from './nav';

	let {
		state,
		empty = '',
		onretry,
		skeleton = 'grid'
	}: {
		state: 'loading' | 'ready' | 'error' | 'empty';
		empty?: string;
		onretry?: () => void;
		/** What a loading screen shows in place of its content. */
		skeleton?: 'grid' | 'strip' | 'home' | 'spinner';
	} = $props();

	const cards = [0, 1, 2, 3, 4, 5, 6, 7];

	let failed = false;
	$effect(() => {
		if (state === 'error') failed = true;
		if (state === 'loading' && failed)
			return () => {
				failed = false;
				settled.update((n) => n + 1);
			};
	});
</script>

{#if state === 'loading'}
	{#if skeleton === 'spinner'}
		<div class="tv-status"><span class="tv-spinner"></span></div>
	{:else if skeleton === 'home'}
		<div class="tv-skeleton" data-tv-skeleton>
			<div class="tv-skeleton-hero"></div>
			<div class="tv-skeleton-rows">
				<div class="tv-skeleton-grid">
					{#each cards.slice(0, 5) as card (card)}
						<div class="tv-skeleton-card">
							<div class="tv-skeleton-thumb"></div>
							<div class="tv-skeleton-line"></div>
						</div>
					{/each}
				</div>
			</div>
		</div>
	{:else}
		<div class="tv-skeleton" data-tv-skeleton>
			{#if skeleton === 'strip'}
				<div class="tv-skeleton-strip">
					{#each cards.slice(0, 7) as card (card)}<div class="tv-skeleton-dot"></div>{/each}
				</div>
			{/if}
			<div class="tv-skeleton-grid">
				{#each cards as card (card)}
					<div class="tv-skeleton-card">
						<div class="tv-skeleton-thumb"></div>
						<div class="tv-skeleton-line"></div>
						<div class="tv-skeleton-line"></div>
					</div>
				{/each}
			</div>
		</div>
	{/if}
{:else if state === 'error'}
	<div class="tv-status">
		<div class="tv-status-text">{$_('tv.loadFailed')}</div>
		{#if onretry}<button class="tv-button" onclick={onretry}>{$_('newUi.retry')}</button>{/if}
	</div>
{:else if state === 'empty'}
	<div class="tv-status"><div class="tv-status-text">{empty}</div></div>
{/if}
