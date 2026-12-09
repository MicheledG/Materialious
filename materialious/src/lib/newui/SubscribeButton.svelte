<script lang="ts">
	import Star from '@lucide/svelte/icons/star';
	import { onMount } from 'svelte';
	import { amSubscribed, deleteUnsubscribe, postSubscribe } from '#lib/api/index';
	import { isYTBackend } from '#lib/backend';
	import { addToast } from '#lib/components/Toast.svelte';
	import { localDb } from '#lib/dexie';
	import { _ } from '#lib/i18n/index';
	import { invidiousAuthStore } from '#lib/store';
	import { Button } from '#lib/newui/ui/button/index.js';
	import { loadSubscribedChannels } from './channels';

	let { authorId }: { authorId: string } = $props();

	let subscribed = $state(false);
	let favourited = $state(false);
	const favouriteItem = $derived(
		localDb.favouriteChannels.filter((item) => item.channelId === authorId)
	);

	onMount(async () => {
		amSubscribed(authorId)
			.then((value) => (subscribed = value))
			.catch(() => {});
		favourited = (await favouriteItem.count()) > 0;
	});

	function toggleSubscribed() {
		const next = !subscribed;
		subscribed = next;
		(next ? postSubscribe(authorId) : deleteUnsubscribe(authorId))
			.then(() => loadSubscribedChannels(true))
			.catch(() => {
				subscribed = !next;
				addToast({
					data: { text: $_(next ? 'subscribeFailed' : 'unsubscribeFailed'), icon: 'error' }
				});
			});
	}

	async function toggleFavourited() {
		if (favourited) {
			await favouriteItem.delete();
			favourited = false;
		} else {
			await localDb.favouriteChannels.add({ channelId: authorId, created: new Date() });
			favourited = true;
		}
	}
</script>

{#if $invidiousAuthStore || isYTBackend()}
	<div class="flex flex-wrap items-center gap-1">
		<Button variant={subscribed ? 'secondary' : 'default'} onclick={toggleSubscribed}>
			{subscribed ? $_('unsubscribe') : $_('subscribe')}
		</Button>
		{#if window.indexedDB && subscribed}
			<Button
				variant={favourited ? 'secondary' : 'outline'}
				size="icon"
				aria-label={favourited ? $_('unfavouriteChannel') : $_('favouriteChannel')}
				aria-pressed={favourited}
				onclick={toggleFavourited}
			>
				<Star class={favourited ? 'fill-current' : ''} />
			</Button>
		{/if}
	</div>
{:else}
	<Button variant="secondary" disabled>{$_('subscribe')}</Button>
{/if}
