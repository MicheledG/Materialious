<script lang="ts">
	import type { Snippet } from 'svelte';
	import { onMount } from 'svelte';
	import Mousetrap from 'mousetrap';
	import { interfaceHideShorts, keybindStore } from '#lib/store';
	import { MediaQuery } from 'svelte/reactivity';
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import Clapperboard from '@lucide/svelte/icons/clapperboard';
	import History from '@lucide/svelte/icons/history';
	import LibraryIcon from '@lucide/svelte/icons/library';
	import House from '@lucide/svelte/icons/house';
	import ListVideo from '@lucide/svelte/icons/list-video';
	import Search from '@lucide/svelte/icons/search';
	import SquarePlay from '@lucide/svelte/icons/square-play';
	import User from '@lucide/svelte/icons/user';
	import { afterNavigate, beforeNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import { resolvePath } from '#lib/paths';
	import {
		noteNavigation,
		recalledScroll,
		rememberScroll,
		restoreScroll,
		scrollKey
	} from './scrollMemory';
	import { _ } from '#lib/i18n/index';
	import type { Pages } from '#lib/navPages';
	import { activeProfileIdStore, profilesStore } from '#lib/profiles/store';
	import { Button } from '#lib/newui/ui/button/index.js';
	import { Input } from '#lib/newui/ui/input/index.js';
	import { Separator } from '#lib/newui/ui/separator/index.js';
	import { Toaster } from '#lib/newui/ui/sonner/index.js';
	import * as Sidebar from '#lib/newui/ui/sidebar/index.js';
	import MarkLogo from './MarkLogo.svelte';
	import ChannelAvatar from './ChannelAvatar.svelte';
	import ProfileAvatar from './ProfileAvatar.svelte';
	import ProfileMenu from './ProfileMenu.svelte';
	import HeaderTools from './HeaderTools.svelte';
	import ProfilePicker from './ProfilePicker.svelte';
	import SearchDialog from './SearchDialog.svelte';
	import ShortcutsDialog from './ShortcutsDialog.svelte';
	import { shortcutsOpen } from './shortcutsState';
	import { currentId, GUEST_PROFILE_ID, pickerRows, type Book } from './book';
	import { loadSubscribedChannels, orderedChannels, subscribedChannels } from './channels';
	import { pickerWanted, pinsStore } from './state';
	import { shellSession, type ShellTools } from './tools';
	import './tailwind.css';

	interface Props {
		content: Snippet;
		dialogs?: Snippet;
		pages: Pages;
		accountLoggedIn: boolean;
		onLogin: () => void;
		/** The player takes the whole window: no chrome. */
		chromeHidden?: boolean;
		homeHref: string;
		tools?: ShellTools;
	}

	// The browser chrome (installed app title bar, phone status bar) takes the neutral
	// theme's background instead of the old interface's purple-grey.
	onMount(() => {
		const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
		if (!meta) return;
		const original = meta.content;
		const apply = () =>
			(meta.content = document.body.classList.contains('dark') ? '#0a0a0a' : '#ffffff');
		apply();
		const observer = new MutationObserver(apply);
		observer.observe(document.body, { attributes: true, attributeFilter: ['class'] });
		return () => {
			observer.disconnect();
			meta.content = original;
		};
	});

	let {
		content,
		dialogs,
		pages,
		accountLoggedIn,
		onLogin,
		chromeHidden = false,
		homeHref,
		tools
	}: Props = $props();

	let pickerOpen = $state(false);
	let searchOpen = $state(false);
	// The character that opened the search from the header field.
	let typed = $state('');
	// Same breakpoint as Tailwind's `md` (48rem): top bar and bottom nav below it.
	const compact = new MediaQuery('max-width: 47.99rem');
	// Open at 80rem (1280 px at default text size) and wider, icons only below.
	let sidebarOpen = $state(window.matchMedia('(min-width: 80rem)').matches);

	const OVERLAYS = ['dialog', 'alert-dialog', 'sheet', 'dropdown-menu', 'select', 'popover']
		.map((kind) => `[data-slot='${kind}-content'][data-state='open']`)
		.join();

	let scroller: HTMLDivElement | undefined = $state();
	let cancelRestore = () => {};

	// Back puts the page where it was; any other navigation starts at the top.
	beforeNavigate(({ from, type, delta, cancel }) => {
		// Back closes what lies over the page (a menu, a dialog, a sheet) and leaves the page itself.
		if (type === 'popstate' && document.querySelector(OVERLAYS)) {
			cancel();
			document.activeElement?.dispatchEvent(
				new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
			);
			return;
		}
		cancelRestore();
		if (from && scroller) rememberScroll(scrollKey(from.url), scroller.scrollTop);
		noteNavigation(type, delta);
	});
	afterNavigate(({ type, to }) => {
		if (!scroller || !to) return;
		cancelRestore();
		const top = type === 'popstate' ? recalledScroll(scrollKey(to.url)) : 0;
		cancelRestore = restoreScroll(scroller, top);
	});

	// "/" (as in YouTube) and the search keybind open the search.
	$effect(() => {
		const keys = ['/', $keybindStore.search];
		Mousetrap.bind(keys, () => {
			searchOpen = true;
			return false;
		});
		return () => Mousetrap.unbind(keys);
	});

	// Reaching the field with Tab opens nothing: a click, Enter or typing does.
	function openOnTyping(event: KeyboardEvent) {
		if (event.ctrlKey || event.metaKey || event.altKey) return;
		if (event.key !== 'Enter' && event.key.length !== 1) return;
		event.preventDefault();
		// The character typed starts the query; Space, "/" and Enter only open.
		if (event.key.length === 1 && event.key !== ' ' && event.key !== '/') typed = event.key;
		searchOpen = true;
	}

	$effect(() => {
		if (!searchOpen) typed = '';
	});

	// "?" lists the keyboard shortcuts, as on YouTube.
	$effect(() => {
		Mousetrap.bind('?', () => {
			shortcutsOpen.update((open) => !open);
			return false;
		});
		return () => Mousetrap.unbind('?');
	});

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
	const avatarLabel = $derived(guestActive ? $_('newUi.guest') : (active?.label ?? ''));

	// On a phone the watch page is the player: no top bar, as in YouTube.
	const onWatch = $derived(page.route.id === '/(app)/watch/[slug]');

	// The query of the results page, kept in the search box as YouTube does.
	const searchText = $derived.by(() => {
		if (page.route.id !== '/(app)/search/[searchQuery]') return '';
		try {
			return decodeURIComponent(page.params.searchQuery ?? '');
		} catch {
			return page.params.searchQuery ?? '';
		}
	});

	const hasSubscriptions = $derived(pages.some((entry) => entry.href === '/subscriptions'));
	const hasPlaylists = $derived(pages.some((entry) => entry.href === '/playlists'));

	const items = $derived([
		{ id: 'home', icon: House, label: $_('pages.home'), href: '/' },
		...($interfaceHideShorts
			? []
			: [{ id: 'shorts', icon: Clapperboard, label: $_('shorts.title'), href: '/shorts' }]),
		...(hasSubscriptions
			? [{ id: 'subs', icon: SquarePlay, label: $_('newUi.subscriptions'), href: '/subscriptions' }]
			: []),
		{ id: 'search', icon: Search, label: $_('newUi.search'), href: '/search' },
		...(hasPlaylists
			? [{ id: 'playlists', icon: ListVideo, label: $_('newUi.playlists'), href: '/playlists' }]
			: []),
		{ id: 'library', icon: LibraryIcon, label: $_('newUi.library'), href: '/library' },
		{ id: 'history', icon: History, label: $_('newUi.history'), href: '/history' }
	]);
	// A phone's bottom bar keeps Home, Shorts and Subscriptions; Search is in the top bar, the rest sits under You.
	const barItems = $derived(
		items.filter((item) => item.id === 'home' || item.id === 'shorts' || item.id === 'subs')
	);

	function isActive(href: string): boolean {
		const target = resolvePath(href);
		const path = page.url.pathname;
		return href === '/' ? path === target : path === target || path.startsWith(`${target}/`);
	}

	// The pages of the list carry no heading of their own; the others (watch, channel, settings) do.
	const pageHeading = $derived(items.find((item) => isActive(item.href))?.label);

	$effect(() => shellSession.set({ accountLoggedIn, onLogin, tools }));

	$effect(() => {
		if (hasSubscriptions && accountLoggedIn) void loadSubscribedChannels();
	});
</script>

{#snippet avatarTrigger({ props }: { props: Record<string, unknown> })}
	<Button
		{...props}
		variant="ghost"
		size="icon"
		class="rounded-full"
		aria-label={$_('newUi.profiles')}
	>
		{#if accountLoggedIn || guestActive}
			<ProfileAvatar label={avatarLabel} guest={guestActive} />
		{:else}
			<ProfileAvatar label="" guest />
		{/if}
	</Button>
{/snippet}

<Sidebar.Provider bind:open={sidebarOpen} class="text-foreground h-svh">
	{#if !chromeHidden}
		<Sidebar.Root collapsible="icon">
			<nav class="contents" aria-label={$_('newUi.menu')}>
				<Sidebar.Header>
					<Sidebar.Menu>
						<Sidebar.MenuItem>
							<Sidebar.MenuButton size="lg" tooltipContent="Materialious">
								{#snippet child({ props })}
									<a {...props} href={resolvePath(homeHref)} aria-label="Materialious">
										<MarkLogo size={24} />
									</a>
								{/snippet}
							</Sidebar.MenuButton>
						</Sidebar.MenuItem>
					</Sidebar.Menu>
				</Sidebar.Header>
				<Sidebar.Content>
					<Sidebar.Group>
						<Sidebar.Menu>
							{#each items as item (item.id)}
								<Sidebar.MenuItem>
									<Sidebar.MenuButton isActive={isActive(item.href)} tooltipContent={item.label}>
										{#snippet child({ props })}
											<a {...props} href={resolvePath(item.href)}>
												<item.icon />
												<span class="group-data-[collapsible=icon]:hidden">{item.label}</span>
											</a>
										{/snippet}
									</Sidebar.MenuButton>
								</Sidebar.MenuItem>
							{/each}
						</Sidebar.Menu>
					</Sidebar.Group>
					{#if $subscribedChannels.length > 0}
						<Sidebar.Group>
							<Sidebar.GroupLabel>{$_('newUi.channels')}</Sidebar.GroupLabel>
							<Sidebar.Menu>
								{#each $orderedChannels as channel (channel.authorId)}
									<Sidebar.MenuItem>
										<Sidebar.MenuButton
											isActive={page.url.pathname.endsWith(`/channel/${channel.authorId}`)}
											tooltipContent={channel.author}
										>
											{#snippet child({ props })}
												<a
													{...props}
													href={resolve('/(app)/channel/[slug]', { slug: channel.authorId })}
												>
													<ChannelAvatar
														label={channel.author}
														channelId={channel.authorId}
														size="sm"
														class="-ms-1"
													/>
													<span class="group-data-[collapsible=icon]:hidden">{channel.author}</span>
												</a>
											{/snippet}
										</Sidebar.MenuButton>
									</Sidebar.MenuItem>
								{/each}
							</Sidebar.Menu>
						</Sidebar.Group>
					{/if}
				</Sidebar.Content>
			</nav>
		</Sidebar.Root>
	{/if}

	<Sidebar.Inset class="min-w-0">
		{#if !chromeHidden && !(compact.current && onWatch)}
			<div class="flex h-14 shrink-0 items-center gap-2 border-b px-3">
				{#if compact.current && searchText}
					<!-- The results page keeps its query in the bar, as YouTube's phone app does. -->
					<Button
						variant="ghost"
						size="icon"
						aria-label={$_('newUi.back')}
						onclick={() => history.back()}
					>
						<ArrowLeft />
					</Button>
					<Input
						type="search"
						readonly
						value={searchText}
						placeholder={$_('searchPlaceholder')}
						aria-label={$_('newUi.search')}
						class="h-11 min-w-0 flex-1 rounded-full"
						onclick={() => (searchOpen = true)}
						onkeydown={openOnTyping}
					/>
				{:else if compact.current}
					<Button
						variant="ghost"
						size="icon"
						href={resolvePath(homeHref)}
						aria-label="Materialious"
					>
						<MarkLogo size={28} />
					</Button>
				{:else}
					<Sidebar.Trigger />
					<Separator
						orientation="vertical"
						class="data-[orientation=vertical]:h-4 data-[orientation=vertical]:self-center"
					/>
					<div class="mx-auto w-full max-w-xl">
						<Input
							type="search"
							readonly
							value={searchText}
							placeholder={$_('searchPlaceholder')}
							aria-label={$_('newUi.search')}
							onclick={() => (searchOpen = true)}
							onkeydown={openOnTyping}
						/>
					</div>
				{/if}
				<div class="ms-auto flex items-center gap-1">
					{#if compact.current}
						{#if !searchText}
							<Button
								variant="ghost"
								size="icon"
								aria-label={$_('newUi.search')}
								onclick={() => (searchOpen = true)}
							>
								<Search />
							</Button>
						{/if}
					{:else}
						{#if tools}<HeaderTools {tools} />{/if}
						<ProfileMenu {accountLoggedIn} {onLogin} trigger={avatarTrigger} />
					{/if}
				</div>
			</div>
		{/if}

		<div class="h-0 flex-1 overflow-y-auto overscroll-y-contain" bind:this={scroller}>
			{#if pageHeading}<h1 class="sr-only">{pageHeading}</h1>{/if}
			<div class="beer-content text-foreground bg-transparent! min-h-0! p-0!">
				{@render content()}
			</div>
		</div>

		{#if !chromeHidden && compact.current}
			<div
				class="grid shrink-0 auto-cols-fr grid-flow-col border-t"
				role="navigation"
				aria-label={$_('newUi.menu')}
			>
				{#each barItems as item (item.id)}
					<Button
						variant="ghost"
						href={resolvePath(item.href)}
						class={[
							'h-auto min-w-0 flex-col gap-1 rounded-none px-1 py-2 text-xs',
							isActive(item.href) && 'text-primary'
						]}
					>
						<item.icon />
						<span class="max-w-full truncate max-[21.99rem]:sr-only">{item.label}</span>
					</Button>
				{/each}
				<Button
					variant="ghost"
					href={resolve('/(app)/you')}
					class={[
						'relative h-auto min-w-0 flex-col gap-1 rounded-none px-1 py-2 text-xs',
						isActive('/you') && 'text-primary'
					]}
				>
					<User />
					<span class="max-w-full truncate max-[21.99rem]:sr-only">{$_('newUi.you')}</span>
				</Button>
			</div>
		{/if}
	</Sidebar.Inset>
</Sidebar.Provider>

<SearchDialog bind:open={searchOpen} initial={typed || searchText} typed={!!typed} />
<ShortcutsDialog />
<Toaster
	position="bottom-left"
	visibleToasts={1}
	duration={4000}
	mobileOffset={{ bottom: '5rem', left: '1rem', right: '1rem' }}
/>

{#if pickerOpen}
	<ProfilePicker onclose={() => (pickerOpen = false)} />
{/if}
{@render dialogs?.()}
