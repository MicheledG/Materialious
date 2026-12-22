<script lang="ts">
	import Cast from '@lucide/svelte/icons/cast';
	import { _ } from '#lib/i18n/index';
	import { addToast } from '#lib/components/Toast.svelte';
	import { Button } from '#lib/newui/ui/button/index.js';
	import { playOnTv, remoteSession, remoteSheetOpen } from '#lib/remote/controller';
	import ActionTip from '#lib/newui/watch/ActionTip.svelte';

	let {
		videoId,
		playlistId = null,
		playerElement
	}: { videoId: string; playlistId?: string | null; playerElement?: HTMLMediaElement } = $props();

	async function send() {
		const receiver = $remoteSession.receiver;
		if (!receiver) {
			remoteSheetOpen.set(true);
			return;
		}
		const startTime = playerElement?.currentTime ?? 0;
		if (await playOnTv(videoId, { playlistId, startTime })) {
			// The video moves to the TV; it does not keep playing here as well.
			playerElement?.pause();
			addToast({ data: { text: $_('remote.sentTo', { name: receiver.name }), icon: 'cast' } });
		} else remoteSheetOpen.set(true);
	}
</script>

<ActionTip label={$_('remote.playOnTv')}>
	{#snippet trigger({ props })}
		<Button
			{...props}
			variant={$remoteSession.receiver ? 'default' : 'secondary'}
			size="icon"
			class="@max-2xl:w-auto @max-2xl:gap-1.5 @max-2xl:px-3"
			aria-label={$_('remote.playOnTv')}
			data-testid="play-on-tv"
			onclick={send}
		>
			<Cast />
			<span class="@2xl:hidden">{$_('remote.playOnTv')}</span>
		</Button>
	{/snippet}
</ActionTip>
