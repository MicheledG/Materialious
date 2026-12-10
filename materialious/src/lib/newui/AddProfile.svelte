<script lang="ts">
	import { _ } from '#lib/i18n/index';
	import QuickConnectDisplay from '#lib/components/QuickConnectDisplay.svelte';
	import QuickConnectReceiver from '#lib/components/QuickConnectReceiver.svelte';
	import type { CaptchaPayload, QuickConnectCredentials } from '#lib/api/backend/quickconnect';
	import { REGEXP_ONLY_DIGITS_AND_CHARS } from 'bits-ui';
	import Check from '@lucide/svelte/icons/check';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import { ZxcvbnFactory } from '@zxcvbn-ts/core';
	import { dictionary as commonDictionary, adjacencyGraphs } from '@zxcvbn-ts/language-common';
	import { dictionary as enDictionary, translations } from '@zxcvbn-ts/language-en';
	import { Button } from '#lib/newui/ui/button/index.js';
	import * as Card from '#lib/newui/ui/card/index.js';
	import * as Field from '#lib/newui/ui/field/index.js';
	import { Input } from '#lib/newui/ui/input/index.js';
	import * as InputOTP from '#lib/newui/ui/input-otp/index.js';
	import { Progress } from '#lib/newui/ui/progress/index.js';
	import { Spinner } from '#lib/newui/ui/spinner/index.js';
	import * as Tabs from '#lib/newui/ui/tabs/index.js';

	// Created on first use: the dictionaries are large and only registering needs them.
	let zxcvbn: ZxcvbnFactory | undefined;
	function strengthScore(value: string): number | null {
		if (!value) return null;
		zxcvbn ??= new ZxcvbnFactory({
			dictionary: { ...commonDictionary, ...enDictionary },
			graphs: adjacencyGraphs,
			translations
		});
		return zxcvbn.check(value).score;
	}
	const strengthKeys = ['veryWeak', 'weak', 'fair', 'strong', 'veryStrong'];

	interface Props {
		title: string;
		/** A sign-in is being sent. */
		loading?: boolean;
		/** The code tab shows a code of this device's own, or takes one from a signed-in device. */
		codeMode?: 'display' | 'receive';
		getCaptcha?: () => Promise<{ verified: boolean; payload: CaptchaPayload | null }>;
		oncaptchaused?: () => void;
		captchaFailed?: boolean;
		onretryCaptcha?: () => void;
		tab: 'code' | 'password';
		/** The server can pair by code; without it only the password form shows. */
		codeAvailable: boolean;
		ontab: (tab: 'code' | 'password') => void;
		username: string;
		password: string;
		twoFactorRequired: boolean;
		twoFactorToken: string;
		needToRegister: boolean;
		registrationAllowed: boolean;
		/** A message for the form, or empty. */
		error: string;
		/** The sign-in cannot be sent yet (captcha unsolved). */
		blocked: boolean;
		solving: boolean;
		canCancel: boolean;
		onsubmit: (event: Event) => void;
		oncancel: () => void;
		ontoggleRegister: () => void;
		oncancelTwoFactor: () => void;
		onconnected: (credentials: QuickConnectCredentials) => void;
	}

	let {
		title,
		loading = false,
		codeMode = 'display',
		getCaptcha,
		oncaptchaused,
		captchaFailed = false,
		onretryCaptcha,
		tab,
		codeAvailable,
		ontab,
		username = $bindable(),
		password = $bindable(),
		twoFactorRequired,
		twoFactorToken = $bindable(),
		needToRegister,
		registrationAllowed,
		error,
		blocked,
		solving,
		canCancel,
		onsubmit,
		oncancel,
		ontoggleRegister,
		oncancelTwoFactor,
		onconnected
	}: Props = $props();

	let codeEntry = $state('');
	const score = $derived(needToRegister ? strengthScore(password) : null);
</script>

<div data-slot="add-profile" class="mx-auto flex w-full max-w-md p-2 sm:p-4">
	<Card.Root class="w-full">
		<Card.Header>
			<Card.Title>{title}</Card.Title>
		</Card.Header>
		<Card.Content>
			{#if loading}
				<div class="flex justify-center py-8"><Spinner class="size-6" /></div>
			{:else}
				<Tabs.Root value={tab} onValueChange={(value) => ontab(value as 'code' | 'password')}>
					{#if codeAvailable}
						<Tabs.List class="group-data-horizontal/tabs:h-auto w-full flex-wrap">
							<Tabs.Trigger value="code" class="h-auto min-w-fit py-1"
								>{$_('newUi.code')}</Tabs.Trigger
							>
							<Tabs.Trigger value="password" class="h-auto min-w-fit py-1"
								>{$_('newUi.password')}</Tabs.Trigger
							>
						</Tabs.List>
					{/if}

					<Tabs.Content value="code" class="pt-4">
						{#if tab === 'code' && codeMode === 'receive'}
							<QuickConnectReceiver
								onConnected={onconnected}
								{getCaptcha}
								onCaptchaUsed={oncaptchaused}
							>
								{#snippet view({ phase, errorMessage, submit })}
									{#if phase === 'entering' || phase === 'error'}
										<div class="flex flex-col items-center gap-3">
											<InputOTP.Root
												id="quick-connect-code"
												aria-label={$_('newUi.code')}
												maxlength={8}
												pattern={REGEXP_ONLY_DIGITS_AND_CHARS}
												inputmode="text"
												autocapitalize="characters"
												bind:value={codeEntry}
												class="w-full"
												onComplete={(entered) => {
													submit(entered);
													codeEntry = '';
												}}
											>
												{#snippet children({ cells })}
													<InputOTP.Group class="w-full justify-center">
														{#each cells as cell, index (index)}
															<InputOTP.Slot
																{cell}
																class="aspect-square size-auto max-w-10 min-w-0 flex-1 uppercase"
															/>
														{/each}
													</InputOTP.Group>
												{/snippet}
											</InputOTP.Root>
											{#if phase === 'error'}
												<p class="text-destructive text-center text-sm" role="alert">
													{errorMessage}
												</p>
											{/if}
										</div>
									{:else}
										<p class="flex items-center justify-center gap-2 text-center text-sm">
											{#if phase === 'success'}
												<Check />
											{:else}
												<Spinner />
											{/if}
											<span>
												{$_(
													phase === 'success'
														? 'quickConnect.success'
														: phase === 'waiting'
															? 'quickConnect.waiting'
															: 'quickConnect.connecting'
												)}
											</span>
										</p>
									{/if}
								{/snippet}
							</QuickConnectReceiver>
						{:else if tab === 'code'}
							<QuickConnectDisplay onConnected={onconnected}>
								{#snippet view({ phase, code })}
									<div class="flex min-h-12 items-center justify-center">
										{#if phase === 'showing'}
											<p class="text-center font-mono text-xl tracking-wider break-all">{code}</p>
										{:else if phase === 'error'}
											<p class="text-destructive text-sm">{$_('quickConnect.generateFailed')}</p>
										{:else}
											<Spinner />
										{/if}
									</div>
								{/snippet}
							</QuickConnectDisplay>
						{/if}
					</Tabs.Content>

					<Tabs.Content value="password" class="pt-4">
						<form {onsubmit}>
							<Field.Group>
								<Field.Field>
									<Field.Label for="username">{$_('username')}</Field.Label>
									<Input
										id="username"
										name="username"
										bind:value={username}
										disabled={twoFactorRequired}
										required
									/>
								</Field.Field>
								<Field.Field>
									<Field.Label for="password">{$_('password')}</Field.Label>
									<Input
										id="password"
										name="password"
										type="password"
										bind:value={password}
										disabled={twoFactorRequired}
										required
									/>
								</Field.Field>
								{#if twoFactorRequired}
									<Field.Field>
										<Field.Label for="two-factor">{$_('twoFactor.code')}</Field.Label>
										<InputOTP.Root
											id="two-factor"
											maxlength={6}
											bind:value={twoFactorToken}
											inputmode="numeric"
											autocomplete="one-time-code"
											class="w-full"
										>
											{#snippet children({ cells })}
												<InputOTP.Group class="w-full justify-center">
													{#each cells as cell, index (index)}
														<InputOTP.Slot
															{cell}
															class="aspect-square size-auto max-w-10 min-w-0 flex-1"
														/>
													{/each}
												</InputOTP.Group>
											{/snippet}
										</InputOTP.Root>
									</Field.Field>
								{/if}
								{#if score !== null}
									<div class="flex flex-col gap-1">
										<Progress value={(score + 1) * 20} aria-label={$_(strengthKeys[score])} />
										<span class="text-muted-foreground text-xs">{$_(strengthKeys[score])}</span>
									</div>
								{/if}
								{#if error}<Field.Error>{error}</Field.Error>{/if}
								{#if solving}
									<p class="text-muted-foreground flex items-center gap-2 text-sm">
										<Spinner />{$_('verifyingCaptcha')}
									</p>
								{:else if captchaFailed}
									<p class="text-destructive flex items-center gap-2 text-sm" role="alert">
										<span class="min-w-0 flex-1">{$_('captchaFailed')}</span>
										<Button
											type="button"
											variant="ghost"
											size="icon-sm"
											onclick={onretryCaptcha}
											aria-label={$_('newUi.retry')}
										>
											<RefreshCw />
										</Button>
									</p>
								{/if}
								<Field.Field orientation="horizontal" class="flex-wrap justify-end">
									{#if twoFactorRequired}
										<Button type="button" variant="ghost" onclick={oncancelTwoFactor}>
											{$_('cancel')}
										</Button>
									{:else}
										{#if canCancel}
											<Button type="button" variant="outline" onclick={oncancel}>
												{$_('cancel')}
											</Button>
										{/if}
										<Button
											type="button"
											variant="ghost"
											disabled={!registrationAllowed}
											onclick={ontoggleRegister}
										>
											{$_(needToRegister ? 'needLogin' : 'needRegister')}
										</Button>
									{/if}
									<Button type="submit" disabled={blocked}>
										{$_(needToRegister ? 'createAccount' : 'login')}
									</Button>
								</Field.Field>
							</Field.Group>
						</form>
					</Tabs.Content>
				</Tabs.Root>
			{/if}
		</Card.Content>
		{#if tab === 'code' && canCancel && !loading}
			<Card.Footer class="justify-end">
				<Button type="button" variant="outline" onclick={oncancel}>{$_('cancel')}</Button>
			</Card.Footer>
		{/if}
	</Card.Root>
</div>
