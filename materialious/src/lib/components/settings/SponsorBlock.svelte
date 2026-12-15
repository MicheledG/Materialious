<script lang="ts">
	import { _ } from '#lib/i18n/index';
	import { get } from 'svelte/store';
	import { ensureNoTrailingSlash } from '#lib/utils';
	import {
		sponsorBlockCategoriesStore,
		sponsorBlockDisplayToastStore,
		sponsorBlockStore,
		sponsorBlockTimelineStore,
		sponsorBlockUrlStore
	} from '../../store';
	import ComboBox from '../ComboBox.svelte';
	import {
		SPONSOR_CATEGORY_IDS,
		SPONSOR_CATEGORY_LABEL_KEYS,
		withSponsorMode,
		type SponsorMode
	} from '#lib/player/sponsorSkip';

	let sponsorBlockInstance = $state(get(sponsorBlockUrlStore));

	const sponsorCategories = SPONSOR_CATEGORY_IDS.map((category) => ({
		category,
		name: $_(SPONSOR_CATEGORY_LABEL_KEYS[category])
	}));

	function onSponsorSet(category: string, value: string) {
		sponsorBlockCategoriesStore.set(
			withSponsorMode(get(sponsorBlockCategoriesStore), category, value as SponsorMode | 'disabled')
		);
	}
</script>

<form
	onsubmit={(event: Event) => {
		event.preventDefault();
		sponsorBlockUrlStore.set(ensureNoTrailingSlash(sponsorBlockInstance));
	}}
>
	<nav>
		<div class="field prefix label surface-container-highest max">
			<i>link</i>
			<input
				tabindex="0"
				bind:value={sponsorBlockInstance}
				name="sponsorblock-instance"
				type="text"
			/>
			<label tabindex="-1" for="sponsorblock-instance">{$_('layout.instanceUrl')}</label>
		</div>
		<button class="circle">
			<i>done</i>
		</button>
	</nav>
</form>

<nav class="no-padding">
	<div class="max">
		<p>{$_('enabled')}</p>
	</div>
	<label class="switch" tabindex="0">
		<input
			bind:checked={$sponsorBlockStore}
			onclick={() => sponsorBlockStore.set(!$sponsorBlockStore)}
			type="checkbox"
			role="switch"
		/>
		<span></span>
	</label>
</nav>

<nav class="no-padding">
	<div class="max">
		<p>{$_('layout.sponsors.disableToast')}</p>
	</div>
	<label class="switch" tabindex="0">
		<input
			bind:checked={$sponsorBlockDisplayToastStore}
			onclick={() => sponsorBlockDisplayToastStore.set(!$sponsorBlockDisplayToastStore)}
			type="checkbox"
			role="switch"
		/>
		<span></span>
	</label>
</nav>

<nav class="no-padding">
	<div class="max">
		<p>{$_('layout.sponsors.disableTimeline')}</p>
	</div>
	<label class="switch">
		<input
			bind:checked={$sponsorBlockTimelineStore}
			onclick={() => sponsorBlockTimelineStore.set(!$sponsorBlockTimelineStore)}
			type="checkbox"
		/>
		<span></span>
	</label>
</nav>

<hr style="margin: 1em 0;" />

<p class="bold">{$_('layout.sponsors.Catagories')}</p>

{#each sponsorCategories as sponsor (sponsor)}
	{@const currentCategoryTrigger = $sponsorBlockCategoriesStore[sponsor.category]}

	<div class="field middle-align">
		<nav class="no-padding combobox">
			<div class="max">
				<p>{sponsor.name}</p>
			</div>
			<ComboBox
				options={[
					{ label: $_('layout.sponsors.modeOff'), value: 'disabled' },
					{ label: $_('layout.sponsors.modeManual'), value: 'manual' },
					{ label: $_('layout.sponsors.modeAutomatic'), value: 'automatic' },
					...(currentCategoryTrigger === 'timeline'
						? [{ label: $_('layout.sponsors.timeline'), value: 'timeline' }]
						: [])
				]}
				defaultValue={currentCategoryTrigger ?? 'disabled'}
				onChange={(value) => onSponsorSet(sponsor.category, value)}
			/>
		</nav>
	</div>
{/each}

<style>
	@media screen and (max-width: 640px) {
		nav.combobox {
			flex-direction: column;
			align-items: start;
		}
	}
</style>
