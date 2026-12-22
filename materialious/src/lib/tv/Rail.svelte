<script lang="ts">
	import { _ } from '#lib/i18n/index';
	import { activeProfileIdStore, profilesStore } from '#lib/profiles/store';
	import { currentId, GUEST_PROFILE_ID, pickerRows } from '#lib/newui/book';
	import { pinsStore } from '#lib/newui/state';
	import Avatar from './Avatar.svelte';
	import Icon from './Icon.svelte';
	import type { IconName } from './icons';
	import { overlay, setRoot, stack, type Screen } from './nav';

	const book = $derived({
		profiles: $profilesStore,
		activeId: $activeProfileIdStore,
		pins: $pinsStore
	});
	const guest = $derived(currentId(book) === GUEST_PROFILE_ID);
	const label = $derived(
		guest
			? $_('newUi.guest')
			: (pickerRows(book, $_('newUi.account')).find((row) => row.active)?.label ??
					$_('newUi.account'))
	);

	const items: { kind: Screen['kind']; icon: IconName; label: string; guestHidden?: boolean }[] =
		$derived([
			{ kind: 'search', icon: 'search', label: $_('newUi.search') },
			{ kind: 'home', icon: 'home', label: $_('tv.home') },
			{ kind: 'subs', icon: 'subscriptions', label: $_('newUi.subscriptions'), guestHidden: true },
			{ kind: 'library', icon: 'library', label: $_('tv.library'), guestHidden: true },
			{ kind: 'settings', icon: 'settings', label: $_('newUi.settings') }
		]);

	const root = $derived($stack[0]?.kind);
</script>

<div class="tv-rail">
	<button
		class="tv-rail-btn tv-rail-profile"
		aria-label={label}
		onclick={() => overlay.set('profiles')}
	>
		<Avatar {label} size={64} {guest} />
		<span class="tv-rail-label">{label}</span>
	</button>
	{#each items.filter((entry) => !(guest && entry.guestHidden)) as entry (entry.kind)}
		<button
			class="tv-rail-btn"
			class:tv-rail-active={root === entry.kind}
			aria-label={entry.label}
			onclick={() => setRoot({ kind: entry.kind } as Screen)}
		>
			<Icon name={entry.icon} size={44} />
			<span class="tv-rail-label">{entry.label}</span>
		</button>
	{/each}
</div>
