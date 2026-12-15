<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import { onMount } from 'svelte';
	import { get } from 'svelte/store';
	import { _ } from '#lib/i18n/index';
	import { isMaterialiousAccountActive } from '#lib/backend';
	import { getQuickConnectStatus, sendToQuickConnectDevice } from '#lib/api/backend/quickconnect';
	import QuickConnectReceiver from '#lib/components/QuickConnectReceiver.svelte';
	import { newInterfaceActive } from '#lib/newui/state';
	import { formatCode, parseLinkUrl, type LinkKind } from '#lib/qr/linkUrl';
	import { rememberPendingLink } from '#lib/qr/pendingLink';
	import RunOnce from '#lib/qr/RunOnce.svelte';
	import { linkWithCode } from '#lib/remote/controller';

	// Where a scanned QR code lands (`/link?c=<code>&k=<q|p>`, built in `#lib/qr/linkUrl`).
	//   q, signed in:   confirm, then send this device's sign-in to the screen showing the code.
	//   q, signed out:  the code came from a signed-in device, so this device takes the sign-in;
	//                   the code came from a screen waiting for one (a TV), so sign in first,
	//                   then this page opens again.
	//   p:              link this device to the TV showing the code.
	type Stage = 'checking' | 'confirm' | 'sending' | 'receiving' | 'done' | 'invalid' | 'already';

	const target = parseLinkUrl(page.url.search);
	const kind: LinkKind = target ? target.kind : 'q';
	const code = target ? target.code : '';

	const newUi = get(newInterfaceActive) && !import.meta.env.TIZEN_BUILD;
	let LinkCard = $state<typeof import('#lib/newui/LinkCard.svelte').default | null>(null);
	$effect(() => {
		if (newUi && !LinkCard) {
			void import('#lib/newui/LinkCard.svelte').then((module) => (LinkCard = module.default));
		}
	});

	let stage = $state<Stage>('checking');
	let message = $state('');
	let submitted = $state(false);

	function home() {
		void goto(resolve('/(app)'), { replace: true });
	}

	function signInFirst() {
		rememberPendingLink(page.url.search);
		void goto(resolve('/(app)/login/internal'), { replace: true });
	}

	function fail(text: string) {
		message = text;
		stage = 'invalid';
	}

	onMount(async () => {
		if (!target) return fail($_('quickConnect.invalidCode'));

		const signedIn = isMaterialiousAccountActive();

		if (kind === 'p') {
			if (signedIn) stage = 'confirm';
			else signInFirst();
			return;
		}

		const status = await getQuickConnectStatus(code);
		if (!status || status.status === 'completed') return fail($_('quickConnect.expired'));

		if (signedIn) {
			// Only a screen waiting for a sign-in (its key is registered) can be sent one.
			if (status.receiverPublicKey) stage = 'confirm';
			else {
				message = $_('link.alreadySignedIn');
				stage = 'already';
			}
			return;
		}

		if (status.status === 'pending') {
			message = $_('quickConnect.connecting');
			stage = 'receiving';
			return;
		}
		signInFirst();
	});

	async function confirm() {
		stage = 'sending';
		if (kind === 'q') {
			const sent = await sendToQuickConnectDevice(code);
			if (sent === 'sent') {
				message = $_('quickConnect.sent');
				stage = 'done';
			} else {
				fail($_(sent === 'unknown' ? 'quickConnect.expired' : 'quickConnect.sendFailed'));
			}
			return;
		}
		const outcome = await linkWithCode(code);
		if (outcome.ok) {
			message = $_('remote.connected', { name: outcome.name });
			stage = 'done';
		} else {
			fail(
				$_(
					outcome.reason === 'limited'
						? 'remote.codeLimited'
						: outcome.reason === 'network'
							? 'remote.codeNetwork'
							: 'quickConnect.expired'
				)
			);
		}
	}
</script>

<svelte:head>
	<title>{$_(kind === 'q' ? 'link.signInTitle' : 'link.remoteTitle')}</title>
	<meta name="robots" content="noindex" />
</svelte:head>

{#if stage === 'receiving'}
	<QuickConnectReceiver onConnected={home}>
		{#snippet view({ phase, errorMessage, submit })}
			{#if phase === 'entering' && !submitted}
				<RunOnce
					run={() => {
						submitted = true;
						submit(code);
					}}
				/>
			{/if}
			{#if phase === 'error'}
				<RunOnce run={() => fail(errorMessage)} />
			{/if}
		{/snippet}
	</QuickConnectReceiver>
{/if}

{#if newUi}
	{#if LinkCard}
		<LinkCard {stage} {kind} {code} {message} onconfirm={confirm} ondecline={home} onhome={home} />
	{/if}
{:else}
	<article class="padding center-align link-card">
		{#if stage === 'checking' || stage === 'receiving'}
			<progress class="circle indeterminate small"></progress>
			{#if message}<p>{message}</p>{/if}
		{:else if stage === 'done'}
			<i class="primary-text">check_circle</i>
			<p role="status">{message}</p>
			<button onclick={home}>{$_('quickConnect.done')}</button>
		{:else if stage === 'invalid' || stage === 'already'}
			<p role="alert">{message}</p>
			<button onclick={home}>{$_('quickConnect.done')}</button>
		{/if}
	</article>

	{#if stage === 'confirm' || stage === 'sending'}
		<div class="overlay active"></div>
		<dialog class="active">
			<h5>{$_(kind === 'q' ? 'link.signInTitle' : 'link.remoteTitle')}</h5>
			<p class="large-text mono" data-testid="link-code">{formatCode(code)}</p>
			{#if kind === 'q'}<p>{$_('link.signInBody')}</p>{/if}
			<nav class="right-align no-space">
				<button class="transparent link" disabled={stage === 'sending'} onclick={home}>
					{$_('cancel')}
				</button>
				<button
					class="transparent link"
					disabled={stage === 'sending'}
					data-testid="link-confirm"
					onclick={confirm}
				>
					{$_(kind === 'q' ? 'link.confirmSignIn' : 'link.confirmLink')}
				</button>
			</nav>
		</dialog>
	{/if}
{/if}

<style>
	.link-card {
		max-width: 24rem;
		margin: 3rem auto;
	}

	.mono {
		font-family: monospace;
		letter-spacing: 0.15em;
	}
</style>
