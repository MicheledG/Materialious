<script lang="ts">
	import ui from 'beercss';
	import { onDestroy, onMount } from 'svelte';
	import { _ } from '#lib/i18n/index';
	import {
		connectReceiver,
		disconnectReceiver,
		linkWithCode,
		refreshReceivers,
		remoteSession,
		sendRemoteCommand
	} from '#lib/remote/controller';
	import { formatClock, interpolatedPosition } from '#lib/remote/protocol';

	// The remote in the classic interface: the TVs to pick (or a code to link one),
	// then the playback controls. The new interface has its own sheet.
	const dialogId = 'dialog-remote';
	let code = $state('');
	let codeError = $state(false);
	let now = $state(Date.now());
	let timer: ReturnType<typeof setInterval> | undefined;

	onMount(() => {
		void refreshReceivers();
		timer = setInterval(() => (now = Date.now()), 500);
		ui(`#${dialogId}`);
	});
	onDestroy(() => {
		if (timer) clearInterval(timer);
	});

	const tv = $derived($remoteSession.state);
	const position = $derived(interpolatedPosition(tv, $remoteSession.stateAt, now));
	const playing = $derived(tv.status === 'playing' || tv.status === 'buffering');

	async function link() {
		codeError = false;
		const outcome = await linkWithCode(code);
		if (outcome.ok) code = '';
		else codeError = true;
	}
</script>

<dialog id={dialogId} class="right surface-container" data-testid="old-remote-dialog">
	<header class="row">
		<div class="max"><h5>{$_('remote.header')}</h5></div>
		<button class="circle transparent" data-ui={`#${dialogId}`} aria-label={$_('remote.header')}>
			<i>close</i>
		</button>
	</header>
	{#if $remoteSession.receiver}
		<nav class="row">
			<div class="max"><b>{$remoteSession.receiver.name}</b></div>
			<button class="transparent" onclick={disconnectReceiver} data-testid="old-remote-disconnect">
				{$_('remote.disconnect')}
			</button>
		</nav>
		{#if tv.videoId}
			<p>{tv.title}</p>
			<nav class="row">
				<span>{formatClock(position)}</span>
				<label class="slider max">
					<input
						type="range"
						min="0"
						max={Math.max(1, tv.duration)}
						value={position}
						disabled={tv.live}
						onchange={(event) =>
							sendRemoteCommand({ type: 'seek', to: Number(event.currentTarget.value) })}
					/>
					<span></span>
				</label>
				<span>{formatClock(tv.duration)}</span>
			</nav>
			<nav class="row center-align">
				<button class="circle transparent" onclick={() => sendRemoteCommand({ type: 'previous' })}>
					<i>skip_previous</i>
				</button>
				<button class="circle transparent" onclick={() => sendRemoteCommand({ type: 'seekBy', delta: -10 })}>
					<i>replay_10</i>
				</button>
				<button
					class="circle"
					onclick={() => sendRemoteCommand({ type: playing ? 'pause' : 'play' })}
					data-testid="old-remote-toggle"
				>
					<i>{playing ? 'pause' : 'play_arrow'}</i>
				</button>
				<button class="circle transparent" onclick={() => sendRemoteCommand({ type: 'seekBy', delta: 10 })}>
					<i>forward_10</i>
				</button>
				<button class="circle transparent" onclick={() => sendRemoteCommand({ type: 'next' })}>
					<i>skip_next</i>
				</button>
			</nav>
			<nav class="row">
				<button class="circle transparent" onclick={() => sendRemoteCommand({ type: 'mute', muted: !tv.muted })}>
					<i>{tv.muted ? 'volume_off' : 'volume_up'}</i>
				</button>
				<label class="slider max">
					<input
						type="range"
						min="0"
						max="1"
						step="0.05"
						value={tv.volume}
						onchange={(event) =>
							sendRemoteCommand({ type: 'volume', level: Number(event.currentTarget.value) })}
					/>
					<span></span>
				</label>
			</nav>
		{/if}
	{:else}
		<div class="list">
			{#each $remoteSession.receivers as receiver (receiver.id)}
				<button
					class="chip large"
					onclick={() => connectReceiver({ id: receiver.id, name: receiver.name })}
					data-testid="old-remote-receiver"
				>
					<i>tv</i><span>{receiver.name}</span>
				</button>
			{:else}
				<p>{$_('remote.none')}</p>
			{/each}
		</div>
		<div class="field label border small">
			<input bind:value={code} class:invalid={codeError} data-testid="old-remote-code" />
			<label for="old-remote-code">{$_('remote.code')}</label>
		</div>
		<nav>
			<button onclick={link} disabled={code.length < 4} data-testid="old-remote-link">
				{$_('remote.link')}
			</button>
		</nav>
		{#if codeError}<p class="error-text">{$_('remote.codeInvalid')}</p>{/if}
	{/if}
</dialog>
