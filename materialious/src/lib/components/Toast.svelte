<script lang="ts" module>
	import { Toaster } from 'melt/builders';
	import { get } from 'svelte/store';
	import { newInterfaceActive } from '#lib/newui/state';

	export interface ToastAction {
		icon?: string;
		text?: string;
		action: (event: MouseEvent) => void;
	}

	export interface ToastData {
		text: string;
		icon?: string;
		action?: ToastAction;
	}

	const meltToaster = new Toaster<ToastData>();

	// With the new interface on, toasts go to Sonner (src/lib/newui/toast.ts, loaded
	// on demand and never in the Tizen build); with it off, to the BeerCSS toaster below.
	const sonner = () =>
		import.meta.env.TIZEN_BUILD || !get(newInterfaceActive) ? null : import('#lib/newui/toast');

	export const toaster = {
		removeToast(id: string) {
			meltToaster.removeToast(id);
			void sonner()?.then((module) => module.dismissSonner(id));
		}
	};

	export function addToast(options: Parameters<typeof meltToaster.addToast>[0]): void {
		const loading = sonner();
		if (!loading) {
			// One notice at a time, four seconds: a new one replaces the one on screen.
			for (const toast of [...meltToaster.toasts]) meltToaster.removeToast(toast.id);
			meltToaster.addToast({ closeDelay: 4000, ...options });
			return;
		}
		void loading.then((module) =>
			module.showSonner({
				id: options.id,
				text: options.data.text,
				icon: options.data.icon,
				closeDelay: options.closeDelay,
				action: options.data.action && {
					text: options.data.action.text,
					run: options.data.action.action
				}
			})
		);
	}
</script>

<script lang="ts">
	import { fly } from 'svelte/transition';
</script>

<div {...meltToaster.root} style:--toasts={meltToaster.toasts.length} popover="manual">
	{#each meltToaster.toasts as toast (toast.id)}
		<nav {...toast.content} in:fly={{ y: 60, opacity: 0.9 }} out:fly={{ y: 20 }}>
			<p {...toast.title}>
				{#if toast.data.icon}
					<i>{toast.data.icon}</i>
				{/if}
				{toast.data.text}
			</p>
			{#if toast.data.action}
				<button onclick={(event) => toast.data.action?.action(event)} aria-label="dismiss alert">
					{#if toast.data.action.icon}
						<i>{toast.data.action.icon}</i>
					{/if}
					{#if toast.data.action.text}
						<span>{toast.data.action.text}</span>
					{/if}
				</button>
			{/if}
		</nav>
	{/each}
</div>

<style>
	[data-melt-toaster-root] {
		--gap: 0.75rem;
		--hover-offset: 1rem;
		--toast-height: 4rem;
		--hidden-offset: 0.75rem;

		--hidden-toasts: calc(var(--toasts) - 1);

		overflow: visible;
		display: grid;
		grid-template-rows: var(--toast-height) repeat(var(--hidden-toasts), var(--hidden-offset));
		grid-template-columns: 1fr;
		gap: 0;
		background: unset;
		padding: 0;
	}

	[data-melt-toaster-root]:empty {
		display: none;
	}

	[data-melt-toaster-toast-content]:nth-last-child(n + 4) {
		z-index: 1;
		scale: 0.925;
		opacity: 0;
		translate: 0 calc(-3 * var(--hidden-offset));
	}

	[data-melt-toaster-toast-content]:nth-last-child(-n + 3) {
		z-index: 2;
		scale: 0.95;
		translate: 0 calc(-2 * var(--hidden-offset));
	}

	[data-melt-toaster-toast-content]:nth-last-child(-n + 2) {
		z-index: 3;
		scale: 0.975;
		translate: 0 calc(-1 * var(--hidden-offset));
	}

	[data-melt-toaster-toast-content]:nth-last-child(-n + 1) {
		z-index: 4;
		scale: 1;
		translate: 0;
	}

	[data-melt-toaster-root]:hover [data-melt-toaster-toast-content] {
		scale: 1;
		opacity: 1;
		--toast-gap: calc(calc(var(--gap) * var(--n)) + var(--hover-offset));
		--percentage: calc(-100% * calc(var(--n) - 1));
		translate: 0 calc(var(--percentage) - var(--toast-gap));
	}

	[data-melt-toaster-toast-content] {
		position: fixed;
		bottom: 1rem;
		left: 1rem;
		inline-size: 80%;
		max-inline-size: 24rem;
		block-size: auto;
		z-index: 200;
		pointer-events: auto;
		display: flex;
		background-color: var(--inverse-surface);
		color: var(--inverse-on-surface);
		box-shadow: 0 0.125rem 0.5rem rgba(0, 0, 0, 0.35);
		border: 0;
		padding: 1rem;
		cursor: pointer;
		text-align: start;
		align-items: center;
		border-radius: 0.5rem;
		gap: 0.5rem;
	}

	[data-melt-toaster-toast-content] button {
		color: var(--inverse-primary);
		background: transparent;
		font-weight: 600;
	}

	@media (max-width: 640px) {
		[data-melt-toaster-toast-content] {
			left: 1rem;
			right: 1rem;
			bottom: 4.5rem;
			inline-size: auto;
			max-inline-size: none;
			border-radius: 0.5rem;
			padding: 1rem 1.25rem;
		}
	}
</style>
