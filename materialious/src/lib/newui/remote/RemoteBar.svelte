<script lang="ts">
	import Pause from '@lucide/svelte/icons/pause';
	import Play from '@lucide/svelte/icons/play';
	import Tv from '@lucide/svelte/icons/tv';
	import { onDestroy, onMount } from 'svelte';
	import { _ } from '#lib/i18n/index';
	import { Button } from '#lib/newui/ui/button/index.js';
	import { remoteSession, remoteSheetOpen, sendRemoteCommand } from '#lib/remote/controller';
	import { interpolatedPosition } from '#lib/remote/protocol';

	let now = $state(Date.now());
	let timer: ReturnType<typeof setInterval> | undefined;
	onMount(() => (timer = setInterval(() => (now = Date.now()), 500)));
	onDestroy(() => timer && clearInterval(timer));

	const tv = $derived($remoteSession.state);
	const fraction = $derived(
		tv.duration > 0
			? Math.min(1, interpolatedPosition(tv, $remoteSession.stateAt, now) / tv.duration)
			: 0
	);
	const playing = $derived(tv.status === 'playing' || tv.status === 'buffering');
</script>

{#if $remoteSession.receiver}
	<div
		class="bg-popover text-popover-foreground fixed inset-x-2 bottom-20 z-40 mx-auto flex ring-1 ring-foreground/10 max-w-lg flex-col overflow-hidden rounded-xl border shadow-lg md:right-4 md:bottom-4 md:left-auto md:mx-0 md:w-96"
		data-testid="remote-bar"
	>
		<div class="flex items-center gap-1 pl-3">
			<Button
				variant="ghost"
				class="h-auto min-w-0 flex-1 justify-start gap-3 px-0 py-2 text-left font-normal hover:bg-transparent"
				aria-label={$_('remote.open')}
				onclick={() => remoteSheetOpen.set(true)}
			>
				<Tv class="size-4 shrink-0" />
				<span class="flex min-w-0 flex-col">
					<span class="truncate text-sm font-medium">
						{tv.videoId ? tv.title : $_('remote.nothing')}
					</span>
					<span class="text-muted-foreground truncate text-xs">
						{$remoteSession.link === 'offline'
							? $_('remote.offline')
							: $remoteSession.receiver.name}
					</span>
				</span>
			</Button>
			<Button
				variant="ghost"
				size="icon"
				aria-label={playing ? $_('remote.pause') : $_('remote.play')}
				disabled={!tv.videoId}
				onclick={() => void sendRemoteCommand({ type: playing ? 'pause' : 'play' })}
			>
				{#if playing}<Pause />{:else}<Play />{/if}
			</Button>
		</div>
		<div class="bg-muted h-0.5 w-full" aria-hidden="true">
			<div class="bg-primary h-full" style:width={`${fraction * 100}%`}></div>
		</div>
	</div>
{/if}
