<script lang="ts">
	import { goto } from '$app/navigation';
	import { onMount, tick } from 'svelte';
	import { getNextFocus } from '@bbc/tv-lrud-spatial';
	import { isAndroidTv, keyCodeMap } from '#lib/utils';
	import { resolve } from '$app/paths';
	import { _ } from '#lib/i18n/index';
	import {
		isUnrestrictedPlatform,
		getMaterialiousBackendUrl,
		remoteMaterialiousSupported
	} from '#lib/backend';
	import { setInvidiousInstance, setMaterialiousBackend, clearCaches } from '#lib/auth';
	import { isOwnBackend } from '#lib/shared/index';
	import { DEFAULT_MATERIALIOUS_BACKEND } from '#lib/forkDefaults';
	import { backendInUseStore, invidiousInstanceStore, playerYouTubeJsFallback } from '#lib/store';
	import AllowInsecureRequests from '#lib/components/AllowInsecureRequests.svelte';

	const defaultInstance = !isOwnBackend()
		? 'https://invidious.materialio.us'
		: $invidiousInstanceStore;

	let usingInvidious: boolean = $state(false);
	let invidiousInstanceValid: boolean = $state(true);
	let invidiousInstance: string = $state(defaultInstance ?? '');
	let materialiousBackend: string = $state(
		getMaterialiousBackendUrl() || DEFAULT_MATERIALIOUS_BACKEND
	);
	let invalidMaterialiousBackend: boolean = $state(false);
	let saving = $state(false);
	let editingInput: HTMLInputElement | null = $state(null);

	let setupPage: HTMLElement;

	function keepEditingInputVisible() {
		if (!editingInput || document.activeElement !== editingInput || !setupPage) return;
		const visibleTop = Math.max(
			setupPage.getBoundingClientRect().top,
			window.visualViewport?.offsetTop ?? 0
		);
		setupPage.scrollTop += editingInput.getBoundingClientRect().top - visibleTop - 24;
	}

	function editInput(input: HTMLInputElement) {
		input.readOnly = false;
		editingInput = input;
		input.focus();
		void tick().then(keepEditingInputVisible);
	}

	onMount(() => {
		if (!isAndroidTv()) return;
		window.addEventListener('resize', keepEditingInputVisible);
		window.visualViewport?.addEventListener('resize', keepEditingInputVisible);
		window.visualViewport?.addEventListener('scroll', keepEditingInputVisible);
		return () => {
			window.removeEventListener('resize', keepEditingInputVisible);
			window.visualViewport?.removeEventListener('resize', keepEditingInputVisible);
			window.visualViewport?.removeEventListener('scroll', keepEditingInputVisible);
		};
	});

	$effect(() => {
		if (!isAndroidTv()) return;
		let cancelled = false;
		void tick().then(() => {
			if (cancelled) return;
			const target = setupPage?.querySelector<HTMLElement>(
				'.step-content input, .step-content button, .setup-card a'
			);
			if (target instanceof HTMLInputElement) target.readOnly = true;
			target?.focus();
			target?.scrollIntoView({ block: 'nearest' });
		});
		return () => {
			cancelled = true;
		};
	});

	function handleKeyDown(event: KeyboardEvent) {
		if (!isAndroidTv()) return;
		const target = event.target as HTMLElement;
		if (target instanceof HTMLInputElement) {
			if (event.key === 'Enter' && target.readOnly) {
				event.preventDefault();
				editInput(target);
				return;
			}
			if (!target.readOnly) return;
		}
		const code = keyCodeMap[event.key];
		if (![37, 38, 39, 40].includes(code)) return;
		event.preventDefault();
		const next = getNextFocus(target, code, setupPage);
		if (next instanceof HTMLInputElement) next.readOnly = true;
		next?.focus();
		next?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
	}

	function handleFocusOut(event: FocusEvent) {
		if (isAndroidTv() && event.target instanceof HTMLInputElement) {
			event.target.readOnly = true;
			if (editingInput === event.target) editingInput = null;
		}
	}

	function handleClick(event: MouseEvent) {
		if (isAndroidTv() && event.target instanceof HTMLInputElement && event.target.readOnly) {
			editInput(event.target);
		}
	}

	async function setupCompleted() {
		clearCaches();
		goto(resolve('/(app)'), { replace: true });
	}

	async function saveConnections(event: SubmitEvent) {
		event.preventDefault();
		saving = true;
		invidiousInstanceValid = true;
		invalidMaterialiousBackend = false;

		try {
			backendInUseStore.set(usingInvidious ? 'ivg' : 'yt');
			if (usingInvidious) {
				if (!invidiousInstance.trim()) {
					invidiousInstanceValid = false;
					return;
				}
				invidiousInstanceValid = await setInvidiousInstance(invidiousInstance.trim());
				if (!invidiousInstanceValid) return;
			}

			if (remoteMaterialiousSupported() && (!usingInvidious || materialiousBackend.trim())) {
				if (!materialiousBackend.trim()) {
					invalidMaterialiousBackend = true;
					return;
				}
				invalidMaterialiousBackend = !(await setMaterialiousBackend(materialiousBackend.trim()));
				if (invalidMaterialiousBackend) return;
			}

			await setupCompleted();
		} finally {
			saving = false;
		}
	}
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div
	class="setup-page"
	class:editing={editingInput !== null}
	role="group"
	aria-label="Setup"
	bind:this={setupPage}
	onkeydown={handleKeyDown}
	onfocusout={handleFocusOut}
	onclick={handleClick}
>
	{#if !isUnrestrictedPlatform()}
		<section class="setup-card surface-container">
			<p><code>VITE_DEFAULT_INVIDIOUS_INSTANCE</code> has not been provided.</p>
			<p>
				Please read our <a
					href="https://github.com/Materialious/Materialious/blob/main/docs/DOCKER.md"
					referrerpolicy="no-referrer"
					class="link">Docker guide</a
				>
				for configuring Materialious as an Invidious frontend.
			</p>
			<p>You will need to reverse proxy Invidious and configure CORS for Materialious to work.</p>
		</section>
	{:else}
		<section class="setup-card surface-container">
			<header>
				<h1>Materialious</h1>
			</header>

			<div class="step-content">
				<form onsubmit={saveConnections}>
					{#if remoteMaterialiousSupported()}
						<div
							class="field label prefix surface-container-highest"
							class:invalid={invalidMaterialiousBackend}
						>
							<i>link</i><input
								bind:value={materialiousBackend}
								id="materialiousBackendUrl"
								name="materialiousBackendUrl"
								type="url"
								required={!usingInvidious}
							/>
							<label for="materialiousBackendUrl">{$_('materialiousBackendUrl')}</label>
						</div>
					{/if}
					<div class="field no-margin">
						<nav class="no-padding">
							<div class="max"><div>{$_('initalSetup.useInvidious')}</div></div>
							<label class="switch">
								<input type="checkbox" bind:checked={usingInvidious} role="switch" />
								<span></span>
							</label>
						</nav>
					</div>
					{#if usingInvidious}
						<div
							class="field label prefix surface-container-highest"
							class:invalid={!invidiousInstanceValid}
						>
							<i>link</i><input
								bind:value={invidiousInstance}
								id="instanceUrl"
								name="instanceUrl"
								type="url"
								required
							/>
							<label for="instanceUrl">{$_('invidiousInstance')}</label>
						</div>
						<div class="field no-margin">
							<nav class="no-padding">
								<div class="max"><div>{$_('initalSetup.useLocalFallback')}</div></div>
								<label class="switch">
									<input
										type="checkbox"
										checked={$playerYouTubeJsFallback}
										onchange={(event) => playerYouTubeJsFallback.set(event.currentTarget.checked)}
										role="switch"
									/>
									<span></span>
								</label>
							</nav>
						</div>
					{/if}
					<AllowInsecureRequests show={!invidiousInstanceValid || invalidMaterialiousBackend} />
					<div class="actions">
						<button type="submit" class="primary" disabled={saving}
							>{saving ? 'Connecting…' : 'Connect'}<i>arrow_forward</i></button
						>
					</div>
				</form>
			</div>
		</section>
	{/if}
</div>

<style>
	.setup-page {
		height: 100%;
		box-sizing: border-box;
		overflow-y: auto;
		overscroll-behavior: contain;
		display: flex;
		padding: 2rem 1rem;
	}
	.setup-page.editing {
		/* Leave room to move either connection field above the TV keyboard. */
		padding-bottom: 65vh;
	}
	.setup-card {
		width: min(100%, 680px);
		margin: auto;
		flex-shrink: 0;
		box-sizing: border-box;
		padding: clamp(1.25rem, 4vw, 2.5rem);
		border-radius: 1.5rem;
	}
	header {
		text-align: center;
	}
	h1 {
		margin: 0 0 1.5rem;
		font-size: 1.5rem;
	}
	.step-content :global(.field) {
		margin-bottom: 0.75rem;
	}
	.setup-page :global(button:focus-visible),
	.setup-page :global(input:focus-visible),
	.setup-page :global(a:focus-visible) {
		outline: 2px solid var(--primary);
	}
	.field {
		width: 100%;
	}
	.actions {
		display: flex;
		justify-content: flex-end;
		margin-top: 1.5rem;
	}
	.actions button {
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}
	@media (max-width: 560px) {
		.setup-page {
			display: block;
			height: 100%;
			min-height: 0;
			overflow-y: auto;
			overscroll-behavior: contain;
		}
		.setup-card {
			margin: 1rem auto;
		}
	}
</style>
