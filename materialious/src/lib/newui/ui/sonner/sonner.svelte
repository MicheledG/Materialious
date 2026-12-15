<script lang="ts">
	import { onMount } from 'svelte';
	import { Toaster as Sonner, type ToasterProps as SonnerProps } from "svelte-sonner";
	import Loader2Icon from '@lucide/svelte/icons/loader-2';
	import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
	import OctagonXIcon from '@lucide/svelte/icons/octagon-x';
	import InfoIcon from '@lucide/svelte/icons/info';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';

	let { ...restProps }: SonnerProps = $props();

	// `fill-none!` on the icons: BeerCSS sets `fill` on every svg, unlayered, which fills
	// the stroke-only lucide glyphs solid.
	// The app's light/dark switch is BeerCSS's `dark` class on <body>, not mode-watcher.
	let theme = $state<'light' | 'dark'>('light');
	onMount(() => {
		const read = () => (theme = document.body.classList.contains('dark') ? 'dark' : 'light');
		read();
		const observer = new MutationObserver(read);
		observer.observe(document.body, { attributes: true, attributeFilter: ['class'] });
		return () => observer.disconnect();
	});
</script>

<Sonner
	{theme}
	class="toaster group"
	style="--normal-bg: var(--foreground); --normal-text: var(--background); --normal-border: var(--foreground);"
	toastOptions={{
		classes: {
			toast: "cn-toast font-sans! text-base!",
			actionButton: "bg-transparent! text-background! font-semibold! underline!"
		},
	}}
	{...restProps}
>
	{#snippet loadingIcon()}
		<Loader2Icon class="size-4 animate-spin fill-none!" />
	{/snippet}
	{#snippet successIcon()}
		<CircleCheckIcon class="size-4 fill-none!" />
	{/snippet}
	{#snippet errorIcon()}
		<OctagonXIcon class="size-4 fill-none!" />
	{/snippet}
	{#snippet infoIcon()}
		<InfoIcon class="size-4 fill-none!" />
	{/snippet}
	{#snippet warningIcon()}
		<TriangleAlertIcon class="size-4 fill-none!" />
	{/snippet}
</Sonner>
