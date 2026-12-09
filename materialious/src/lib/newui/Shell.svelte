<script lang="ts">
	import type { Snippet } from 'svelte';
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import { resolvePath } from '#lib/paths';
	import { _ } from '#lib/i18n/index';
	import type { Pages } from '#lib/navPages';
	import Search from '#lib/components/Search.svelte';
	import { activeProfileIdStore, profilesStore } from '#lib/profiles/store';
	import Avatar from './Avatar.svelte';
	import MarkLogo from './MarkLogo.svelte';
	import ProfileMenu from './ProfileMenu.svelte';
	import ProfilePicker from './ProfilePicker.svelte';
	import { currentId, GUEST_PROFILE_ID, pickerRows, type Book } from './book';
	import { loadSubscribedChannels, subscribedChannels } from './channels';
	import { pickerWanted, pinsStore } from './state';
	import './newui.css';

	interface Props {
		content: Snippet;
		dialogs?: Snippet;
		pages: Pages;
		accountLoggedIn: boolean;
		onLogin: () => void;
		/** The player takes the whole window: no chrome. */
		chromeHidden?: boolean;
		homeHref: string;
	}

	let {
		content,
		dialogs,
		pages,
		accountLoggedIn,
		onLogin,
		chromeHidden = false,
		homeHref
	}: Props = $props();

	let menuOpen = $state(false);
	let pickerOpen = $state(false);
	let railOpen = $state(true);

	onMount(() => {
		pickerOpen = pickerWanted();
	});

	const book = $derived<Book>({
		profiles: $profilesStore,
		activeId: $activeProfileIdStore,
		pins: $pinsStore
	});
	const active = $derived(pickerRows(book, $_('newUi.account')).find((row) => row.active));
	const guestActive = $derived(currentId(book) === GUEST_PROFILE_ID);

	const hasSubscriptions = $derived(pages.some((entry) => entry.href === '/subscriptions'));
	const hasPlaylists = $derived(pages.some((entry) => entry.href === '/playlists'));

	const items = $derived([
		hasSubscriptions
			? {
					id: 'subs',
					icon: 'subscriptions',
					label: $_('newUi.subscriptions'),
					href: '/subscriptions'
				}
			: { id: 'home', icon: 'home', label: $_('pages.home'), href: '/' },
		{ id: 'search', icon: 'search', label: $_('newUi.search'), href: '/search' },
		...(hasPlaylists
			? [
					{
						id: 'playlists',
						icon: 'video_library',
						label: $_('newUi.playlists'),
						href: '/playlists'
					}
				]
			: []),
		{ id: 'history', icon: 'history', label: $_('newUi.history'), href: '/history' }
	]);

	function isActive(href: string): boolean {
		const target = resolvePath(href);
		const path = page.url.pathname;
		return href === '/' ? path === target : path === target || path.startsWith(`${target}/`);
	}

	$effect(() => {
		if (hasSubscriptions && accountLoggedIn) void loadSubscribedChannels();
	});
</script>

<div class="nu" class:nu-bare={chromeHidden} class:nu-collapsed={!railOpen}>
	{#if !chromeHidden}
		<header class="nu-top">
			<button
				type="button"
				class="nu-icon nu-wide"
				aria-label={$_('newUi.menu')}
				onclick={() => (railOpen = !railOpen)}><i>menu</i></button
			>
			<a class="nu-logo" href={resolvePath(homeHref)} aria-label="Materialious">
				<MarkLogo size={34} />
			</a>
			<div class="nu-search nu-wide"><Search /></div>
			<span class="nu-grow"></span>
			<button
				type="button"
				class="nu-avbtn"
				aria-label={active?.label ?? $_('newUi.profiles')}
				aria-haspopup="menu"
				aria-expanded={menuOpen}
				onclick={() => (menuOpen = !menuOpen)}
			>
				{#if accountLoggedIn && active}
					<Avatar label={active.label} size={32} />
				{:else if guestActive}
					<Avatar label={$_('newUi.guest')} size={32} guest />
				{:else}
					<span class="nu-av nu-anon" style="width:32px;height:32px"><i>person</i></span>
				{/if}
			</button>
		</header>

		<div class="nu-rail" role="navigation" aria-label={$_('newUi.menu')}>
			{#each items as item (item.id)}
				<a class="nu-ri" class:on={isActive(item.href)} href={resolvePath(item.href)}>
					<i>{item.icon}</i><span>{item.label}</span>
				</a>
			{/each}
			{#if $subscribedChannels.length > 0}
				<hr />
				<h3>{$_('newUi.channels')}</h3>
				{#each $subscribedChannels as channel (channel.authorId)}
					<a
						class="nu-ri nu-chan"
						class:on={page.url.pathname.endsWith(`/channel/${channel.authorId}`)}
						href={resolve('/(app)/channel/[slug]', { slug: channel.authorId })}
					>
						<Avatar label={channel.author} size={24} /><span>{channel.author}</span>
					</a>
				{/each}
			{/if}
		</div>
	{/if}

	<div class="nu-body">
		{@render content()}
	</div>

	{#if !chromeHidden}
		<div class="nu-bottom" role="navigation" aria-label={$_('newUi.menu')}>
			{#each items as item (item.id)}
				<a class="nu-bi" class:on={isActive(item.href)} href={resolvePath(item.href)}>
					<i>{item.icon}</i><span>{item.label}</span>
				</a>
			{/each}
			<button
				type="button"
				class="nu-bi"
				class:on={menuOpen}
				onclick={() => (menuOpen = !menuOpen)}
			>
				{#if accountLoggedIn && active}
					<Avatar label={active.label} size={24} />
				{:else if guestActive}
					<Avatar label={$_('newUi.guest')} size={24} guest />
				{:else}
					<i>person</i>
				{/if}
				<span>{$_('newUi.you')}</span>
			</button>
		</div>
	{/if}

	{#if menuOpen}
		<ProfileMenu {accountLoggedIn} {onLogin} onclose={() => (menuOpen = false)} />
	{/if}
	{#if pickerOpen}
		<ProfilePicker onclose={() => (pickerOpen = false)} />
	{/if}
	{@render dialogs?.()}
</div>
