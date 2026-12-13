import type { Component } from 'svelte';
import type { SettingsTabCategories } from '#lib/components/settings/tabs';

// The new interface's view of each settings section. The section list itself
// (which sections exist, their order, their labels) still comes from
// `#lib/components/settings/tabs`, so both interfaces always agree; this file
// only maps a section id to the stock shadcn-svelte view that renders it.
// Views load on demand, like every other new-interface page.
type Loader = () => Promise<{ default: Component<any> }>;

export const sectionViews: Record<SettingsTabCategories, Loader> = {
	interface: () => import('./InterfaceSection.svelte'),
	theme: () => import('./ThemeSection.svelte'),
	player: () => import('./PlayerSection.svelte'),
	filters: () => import('./FiltersSection.svelte'),
	homeFeed: () => import('./HomeFeedSection.svelte'),
	ryd: () => import('./RydSection.svelte'),
	sponsorblock: () => import('./SponsorBlockSection.svelte'),
	dearrow: () => import('./DeArrowSection.svelte'),
	about: () => import('./AboutSection.svelte'),
	update: () => import('./UpdateSection.svelte'),
	engine: () => import('./EngineSection.svelte'),
	binds: () => import('./BindsSection.svelte'),
	export: () => import('./ExportImportSection.svelte'),
	account: () => import('./AccountSection.svelte'),
	admin: () => import('./AdminSection.svelte'),
	// Listed inside Account; the section list never includes it.
	profiles: () => import('./AccountSection.svelte')
};
