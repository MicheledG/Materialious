<script lang="ts">
	import { onMount as onMountBack, tick } from 'svelte';
	import { registerBack } from './nav';
	import { _ } from '#lib/i18n/index';
	import { refreshSyncedSettings } from '#lib/externalSettings/index';
	import { unhideAllChannels } from '#lib/feed/feedActions';
	import { feedProfileStore } from '#lib/feed/profileStore';
	import { activeProfileIdStore, profilesStore } from '#lib/profiles/store';
	import { currentId, GUEST_PROFILE_ID, pickerRows } from '#lib/newui/book';
	import {
		clearProfilePin,
		pinsStore,
		setProfilePin,
		tryProfilePin,
		waitSeconds
	} from '#lib/newui/state';
	import {
		captionRules,
		sponsorBlockCategoriesStore,
		interfaceHideShorts,
		playerAutoplayNextByDefaultStore,
		playerDefaultPlaybackSpeed,
		playerDefaultQualityStore
	} from '#lib/store';
	import {
		SPONSOR_CATEGORY_IDS,
		SPONSOR_CATEGORY_LABEL_KEYS,
		nextSponsorMode,
		withSponsorMode
	} from '#lib/player/sponsorSkip';
	import Keypad from './Keypad.svelte';
	import LinkPhone from './LinkPhone.svelte';
	import LogoutOthers from './LogoutOthers.svelte';
	import SignOut from './SignOut.svelte';
	import { overlay } from './nav';

	const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
	const QUALITIES = ['auto', '2160', '1440', '1080', '720', '480', '360'];

	const book = $derived({
		profiles: $profilesStore,
		activeId: $activeProfileIdStore,
		pins: $pinsStore
	});
	const id = $derived(currentId(book));
	const guest = $derived(id === GUEST_PROFILE_ID);
	const name = $derived(
		guest
			? $_('newUi.guest')
			: (pickerRows(book, $_('newUi.account')).find((row) => row.active)?.label ??
					$_('newUi.account'))
	);
	const hiddenChannels = $derived(
		Object.keys($feedProfileStore.prefs.hiddenChannels).filter(
			(channel) => $feedProfileStore.prefs.hiddenChannels[channel][0]
		)
	);
	// The row leaves with the last hidden channel, so the focus moves to the row above first.
	function restoreChannels(event: MouseEvent) {
		const row = (event.currentTarget as HTMLElement).previousElementSibling;
		if (row instanceof HTMLElement) row.focus();
		unhideAllChannels(hiddenChannels);
	}
	const locked = $derived(!!$pinsStore[id]);

	function next<T>(list: T[], current: T): T {
		const index = list.indexOf(current);
		return list[(index + 1) % list.length];
	}

	const quality = $derived(
		$playerDefaultQualityStore === 'auto'
			? $_('player.controls.auto')
			: `${$playerDefaultQualityStore}p`
	);

	const MODE_LABELS = $derived({
		disabled: $_('layout.sponsors.modeOff'),
		manual: $_('layout.sponsors.modeManual'),
		automatic: $_('layout.sponsors.modeAutomatic'),
		timeline: $_('layout.sponsors.timeline')
	});

	function rule(match: string, action: string, lang?: string): string {
		const spoken = match === '*' ? $_('player.captionRuleAny') : match.toUpperCase();
		const result =
			action === 'off'
				? $_('player.captionRuleOff')
				: `${$_(`player.captionRule${action.charAt(0).toUpperCase()}${action.slice(1)}`)} ${(lang ?? '').toUpperCase()}`;
		return `${spoken}  →  ${result}`;
	}

	let linking = $state(false);
	let loggingOutOthers = $state(false);
	let signingOut = $state(false);
	let pinStage = $state<null | { first?: string; remove?: boolean }>(null);
	// The list is unmounted while a panel is open: closing it goes back to the row it was opened from.
	const rows = () =>
		Array.from(document.querySelectorAll<HTMLElement>('.tv-settings button.tv-setting'));
	let lastRow = 0;
	function remember(event: FocusEvent) {
		const at = rows().indexOf(event.target as HTMLElement);
		if (at >= 0) lastRow = at;
	}
	let panelWasOpen = false;
	$effect(() => {
		const open = linking || loggingOutOthers || signingOut || !!pinStage || $overlay === 'profiles';
		if (panelWasOpen && !open) {
			void tick().then(() => (rows()[lastRow] ?? rows()[0])?.focus({ preventScroll: true }));
		}
		panelWasOpen = open;
	});
	let pinError = $state('');

	async function pinEntered(pin: string) {
		if (!pinStage) return;
		if (pinStage.remove) {
			const result = await tryProfilePin(id, pin);
			if (result === 'ok') {
				clearProfilePin(id);
				pinStage = null;
			} else
				pinError =
					result === 'wait'
						? $_('newUi.pinWait', { seconds: waitSeconds() })
						: $_('newUi.pinWrong');
			return;
		}
		if (pinStage.first === undefined) {
			pinStage = { first: pin };
			pinError = '';
			return;
		}
		if (pinStage.first !== pin) {
			pinStage = {};
			pinError = $_('tv.pinMismatch');
			return;
		}
		await setProfilePin(id, pin);
		pinStage = null;
	}

	function back(): boolean {
		if (linking) {
			linking = false;
			return true;
		}
		if (loggingOutOthers) {
			loggingOutOthers = false;
			return true;
		}
		if (signingOut) {
			signingOut = false;
			return true;
		}
		if (pinStage) {
			pinStage = null;
			return true;
		}
		return false;
	}

	onMountBack(() => registerBack(back));
	onMountBack(() => refreshSyncedSettings());
</script>

{#if linking}
	<LinkPhone onclose={() => (linking = false)} />
{:else if loggingOutOthers}
	<LogoutOthers onclose={() => (loggingOutOthers = false)} />
{:else if signingOut}
	<SignOut {name} onclose={() => (signingOut = false)} />
{:else if pinStage}
	<div class="tv-center-stage">
		<Keypad
			title={pinStage.remove
				? $_('newUi.pinFor', { name })
				: pinStage.first === undefined
					? $_('newUi.pinNew')
					: $_('tv.pinRepeat')}
			error={pinError}
			onsubmit={pinEntered}
			oncancel={() => (pinStage = null)}
		/>
	</div>
{:else}
	<div class="tv-page tv-settings" onfocusin={remember}>
		<div class="tv-page-title">{$_('newUi.settings')}</div>
		<div class="tv-vframe">
			<div class="tv-vbody tv-settings-body">
				{#if !guest}
					<button class="tv-setting" data-testid="tv-link-phone" onclick={() => (linking = true)}>
						<span class="tv-setting-label">{$_('remote.linkPhone')}</span>
					</button>
				{/if}
				<button class="tv-setting" onclick={() => overlay.set('profiles')}>
					<span class="tv-setting-label">{$_('newUi.profiles')}</span>
					<span class="tv-setting-value">{name}</span>
				</button>
				{#if !guest}
					<button
						class="tv-setting"
						onclick={() => {
							pinError = '';
							pinStage = { remove: locked };
						}}
					>
						<span class="tv-setting-label">{$_('tv.pinLock')}</span>
						<span class="tv-setting-value"
							>{locked ? $_('player.controls.on') : $_('player.controls.off')}</span
						>
					</button>
				{/if}
				<button class="tv-setting" onclick={() => interfaceHideShorts.set(!$interfaceHideShorts)}>
					<span class="tv-setting-label">{$_('layout.hideShorts')}</span>
					<span class="tv-setting-value"
						>{$interfaceHideShorts ? $_('player.controls.on') : $_('player.controls.off')}</span
					>
				</button>
				{#if !guest && hiddenChannels.length > 0}
					<button class="tv-setting" onclick={restoreChannels}>
						<span class="tv-setting-label">{$_('newUi.home.resetHiddenChannels')}</span>
						<span class="tv-setting-value">{hiddenChannels.length}</span>
					</button>
				{/if}
				<button
					class="tv-setting"
					onclick={() => playerAutoplayNextByDefaultStore.set(!$playerAutoplayNextByDefaultStore)}
				>
					<span class="tv-setting-label">{$_('tv.autoplayNext')}</span>
					<span class="tv-setting-value"
						>{$playerAutoplayNextByDefaultStore
							? $_('player.controls.on')
							: $_('player.controls.off')}</span
					>
				</button>
				<button
					class="tv-setting"
					onclick={() => playerDefaultPlaybackSpeed.set(next(SPEEDS, $playerDefaultPlaybackSpeed))}
				>
					<span class="tv-setting-label">{$_('player.controls.playbackSpeed')}</span>
					<span class="tv-setting-value">{$playerDefaultPlaybackSpeed}x</span>
				</button>
				<button
					class="tv-setting"
					onclick={() => playerDefaultQualityStore.set(next(QUALITIES, $playerDefaultQualityStore))}
				>
					<span class="tv-setting-label">{$_('player.controls.quality')}</span>
					<span class="tv-setting-value">{quality}</span>
				</button>

				<div class="tv-setting-group">SponsorBlock</div>
				{#each SPONSOR_CATEGORY_IDS as category (category)}
					<button
						class="tv-setting"
						data-testid="tv-sponsor-{category}"
						onclick={() =>
							sponsorBlockCategoriesStore.set(
								withSponsorMode(
									$sponsorBlockCategoriesStore,
									category,
									nextSponsorMode($sponsorBlockCategoriesStore[category])
								)
							)}
					>
						<span class="tv-setting-label">{$_(SPONSOR_CATEGORY_LABEL_KEYS[category])}</span>
						<span class="tv-setting-value"
							>{MODE_LABELS[$sponsorBlockCategoriesStore[category] ?? 'disabled']}</span
						>
					</button>
				{/each}

				<div class="tv-setting-group">{$_('player.captionRules')}</div>
				{#each $captionRules.rules as entry, index (index)}
					<div class="tv-setting tv-setting-plain">
						<span class="tv-setting-label">{rule(entry.match, entry.action, entry.lang)}</span>
					</div>
				{/each}

				{#if !guest}
					<button class="tv-setting" onclick={() => (signingOut = true)}>
						<span class="tv-setting-label">{$_('newUi.signOutName', { name })}</span>
					</button>
					<button
						class="tv-setting"
						data-testid="tv-logout-others"
						onclick={() => (loggingOutOthers = true)}
					>
						<span class="tv-setting-label">{$_('layout.logoutOthers')}</span>
					</button>
				{/if}
				<div class="tv-setting tv-setting-plain tv-muted">
					{import.meta.env.FORK_BUILD?.trim() ?? ''}
				</div>
			</div>
		</div>
	</div>
{/if}
