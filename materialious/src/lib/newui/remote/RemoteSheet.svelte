<script lang="ts">
	import FastForward from '@lucide/svelte/icons/fast-forward';
	import Pause from '@lucide/svelte/icons/pause';
	import Play from '@lucide/svelte/icons/play';
	import Rewind from '@lucide/svelte/icons/rewind';
	import SkipBack from '@lucide/svelte/icons/skip-back';
	import SkipForward from '@lucide/svelte/icons/skip-forward';
	import Subtitles from '@lucide/svelte/icons/subtitles';
	import Tv from '@lucide/svelte/icons/tv';
	import Volume2 from '@lucide/svelte/icons/volume-2';
	import VolumeX from '@lucide/svelte/icons/volume-x';
	import X from '@lucide/svelte/icons/x';
	import { onDestroy, onMount } from 'svelte';
	import { _ } from '#lib/i18n/index';
	import { Button } from '#lib/newui/ui/button/index.js';
	import * as DropdownMenu from '#lib/newui/ui/dropdown-menu/index.js';
	import { Input } from '#lib/newui/ui/input/index.js';
	import * as Sheet from '#lib/newui/ui/sheet/index.js';
	import { Slider } from '#lib/newui/ui/slider/index.js';
	import { Spinner } from '#lib/newui/ui/spinner/index.js';
	import {
		connectReceiver,
		disconnectReceiver,
		linkWithCode,
		refreshReceivers,
		remoteSession,
		sendRemoteCommand
	} from '#lib/remote/controller';
	import { formatClock, interpolatedPosition } from '#lib/remote/protocol';

	let { open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void } = $props();

	let now = $state(Date.now());
	let dragging = $state<number | null>(null);
	let volumeDragging = $state<number | null>(null);
	let code = $state('');
	let codeError = $state('');
	let linking = $state(false);
	let timer: ReturnType<typeof setInterval> | undefined;

	onMount(() => {
		timer = setInterval(() => (now = Date.now()), 500);
	});
	onDestroy(() => timer && clearInterval(timer));

	$effect(() => {
		if (open && !$remoteSession.receiver) void refreshReceivers();
	});

	const tv = $derived($remoteSession.state);
	const connected = $derived($remoteSession.receiver);
	const position = $derived(interpolatedPosition(tv, $remoteSession.stateAt, now));
	const shownPosition = $derived(dragging ?? position);
	const playing = $derived(tv.status === 'playing' || tv.status === 'buffering');
	const hasVideo = $derived(tv.videoId !== null);

	function send(command: Parameters<typeof sendRemoteCommand>[0]) {
		void sendRemoteCommand(command);
	}

	async function submitCode(event: SubmitEvent) {
		event.preventDefault();
		if (linking || !code.trim()) return;
		linking = true;
		codeError = '';
		const outcome = await linkWithCode(code);
		linking = false;
		if (outcome.ok) code = '';
		else
			codeError =
				outcome.reason === 'limited'
					? $_('remote.codeLimited')
					: outcome.reason === 'network'
						? $_('remote.codeNetwork')
						: $_('remote.codeInvalid');
	}
</script>

<Sheet.Root {open} {onOpenChange}>
	<Sheet.Content side="bottom" class="mx-auto max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-t-xl p-4" data-testid="remote-sheet">
		<Sheet.Header class="p-0 pr-10">
			<Sheet.Title class="flex items-center gap-2">
				<Tv class="size-4" />
				<span class="truncate">{connected ? connected.name : $_('remote.tvs')}</span>
			</Sheet.Title>
			<Sheet.Description class="sr-only">{$_('remote.header')}</Sheet.Description>
		</Sheet.Header>

		{#if !connected}
			<ul class="flex flex-col gap-1" data-testid="remote-devices">
				{#each $remoteSession.receivers as tv (tv.id)}
					<li>
						<Button
							variant="ghost"
							class="h-auto w-full justify-start gap-3 py-2"
							onclick={() => connectReceiver({ id: tv.id, name: tv.name })}
						>
							<Tv />
							<span class="flex min-w-0 flex-col items-start text-left">
								<span class="truncate">{tv.name}</span>
								{#if tv.nowPlaying}
									<span class="text-muted-foreground truncate text-xs">
										{$_('remote.playingNow', { title: tv.nowPlaying.title })}
									</span>
								{/if}
							</span>
						</Button>
					</li>
				{:else}
					<li class="text-muted-foreground px-2 py-1 text-sm">{$_('remote.none')}</li>
				{/each}
			</ul>
			<form class="flex items-start gap-2" onsubmit={submitCode}>
				<div class="flex-1">
					<Input
						bind:value={code}
						placeholder={$_('remote.code')}
						aria-label={$_('remote.code')}
						autocomplete="off"
						autocapitalize="characters"
						spellcheck={false}
						maxlength={12}
						aria-invalid={codeError ? true : undefined}
						data-testid="remote-code"
					/>
					{#if codeError}<p class="text-destructive mt-1 text-xs" role="alert">{codeError}</p>{/if}
				</div>
				<Button type="submit" disabled={linking || !code.trim()} data-testid="remote-link">
					{#if linking}<Spinner />{/if}{$_('remote.link')}
				</Button>
			</form>
		{:else}
			{#if $remoteSession.link !== 'live'}
				<p class="text-muted-foreground flex items-center gap-2 text-sm">
					{#if $remoteSession.link === 'connecting'}<Spinner />{/if}
					{$remoteSession.link === 'offline' ? $_('remote.offline') : $_('remote.connecting')}
				</p>
			{/if}

			<div class="flex flex-col gap-0.5">
				<span class="truncate font-medium" data-testid="remote-title">
					{hasVideo ? tv.title : $_('remote.nothing')}
				</span>
				{#if hasVideo}<span class="text-muted-foreground truncate text-xs">{tv.author}</span>{/if}
			</div>

			<div class="flex flex-col gap-1">
				<Slider
					type="single"
					value={shownPosition}
					max={Math.max(1, tv.duration)}
					step={1}
					disabled={!hasVideo || tv.live}
					aria-label={$_('remote.seek')}
					onValueChange={(value: number) => (dragging = value)}
					onValueCommit={(value: number) => {
						dragging = null;
						send({ type: 'seek', to: value });
					}}
					data-testid="remote-seek"
				/>
				<div class="text-muted-foreground flex justify-between text-xs tabular-nums">
					<span data-testid="remote-position">{formatClock(shownPosition)}</span>
					<span>{tv.live ? '' : formatClock(tv.duration)}</span>
				</div>
			</div>

			<div class="flex items-center justify-center gap-1">
				<Button variant="ghost" size="icon" aria-label={$_('remote.previous')} disabled={!hasVideo} onclick={() => send({ type: 'previous' })}>
					<SkipBack />
				</Button>
				<Button variant="ghost" size="icon" aria-label={$_('remote.back10')} disabled={!hasVideo} onclick={() => send({ type: 'seekBy', delta: -10 })}>
					<Rewind />
				</Button>
				<Button
					size="icon-lg"
					class="rounded-full"
					aria-label={playing ? $_('remote.pause') : $_('remote.play')}
					disabled={!hasVideo}
					onclick={() => send({ type: playing ? 'pause' : 'play' })}
					data-testid="remote-toggle"
				>
					{#if playing}<Pause />{:else}<Play />{/if}
				</Button>
				<Button variant="ghost" size="icon" aria-label={$_('remote.forward10')} disabled={!hasVideo} onclick={() => send({ type: 'seekBy', delta: 10 })}>
					<FastForward />
				</Button>
				<Button variant="ghost" size="icon" aria-label={$_('remote.next')} disabled={!hasVideo} onclick={() => send({ type: 'next' })}>
					<SkipForward />
				</Button>
			</div>

			<div class="flex items-center gap-2">
				<Button
					variant="ghost"
					size="icon"
					aria-label={tv.muted ? $_('remote.unmute') : $_('remote.mute')}
					onclick={() => send({ type: 'mute', muted: !tv.muted })}
				>
					{#if tv.muted || tv.volume === 0}<VolumeX />{:else}<Volume2 />{/if}
				</Button>
				<Slider
					type="single"
					value={volumeDragging ?? tv.volume * 100}
					max={100}
					step={1}
					aria-label={$_('remote.volume')}
					onValueChange={(value: number) => {
						volumeDragging = value;
						send({ type: 'volume', level: value / 100 });
					}}
					onValueCommit={() => (volumeDragging = null)}
					data-testid="remote-volume"
				/>
				<DropdownMenu.Root>
					<DropdownMenu.Trigger>
						{#snippet child({ props })}
							<Button {...props} variant="ghost" size="icon" aria-label={$_('remote.captions')} disabled={!hasVideo}>
								<Subtitles />
							</Button>
						{/snippet}
					</DropdownMenu.Trigger>
					<DropdownMenu.Content align="end">
						<DropdownMenu.RadioGroup
							value={tv.captions.active ?? ''}
							onValueChange={(value: string) => send({ type: 'captions', track: value === '' ? null : value })}
						>
							<DropdownMenu.RadioItem value="">{$_('remote.captionsOff')}</DropdownMenu.RadioItem>
							{#each tv.captions.tracks as track (track.id)}
								<DropdownMenu.RadioItem value={track.id}>{track.label}</DropdownMenu.RadioItem>
							{/each}
						</DropdownMenu.RadioGroup>
					</DropdownMenu.Content>
				</DropdownMenu.Root>
			</div>

			<div class="flex flex-col gap-1">
				<span class="text-muted-foreground text-xs font-medium">{$_('remote.queue')}</span>
				<ul data-testid="remote-queue">
					{#each tv.queue as item, index (index)}
						<li class="flex items-center gap-1">
							<Button
								variant="ghost"
								class="h-auto min-w-0 flex-1 justify-start py-1.5 text-left"
								aria-current={index === tv.index ? 'true' : undefined}
								aria-label={`${$_('remote.playThis')}: ${item.title ?? item.videoId}`}
								onclick={() => send({ type: 'queuePlay', index })}
							>
								<span class="truncate" class:font-semibold={index === tv.index}>
									{item.title ?? item.videoId}
								</span>
							</Button>
							<Button
								variant="ghost"
								size="icon-sm"
								aria-label={$_('remote.remove')}
								onclick={() => send({ type: 'queueRemove', index })}
							>
								<X />
							</Button>
						</li>
					{:else}
						<li class="text-muted-foreground px-2 py-1 text-sm">{$_('remote.queueEmpty')}</li>
					{/each}
				</ul>
			</div>

			<Button variant="outline" onclick={disconnectReceiver} data-testid="remote-disconnect">
				{$_('remote.disconnect')}
			</Button>
		{/if}
	</Sheet.Content>
</Sheet.Root>
