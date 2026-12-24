import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { page, userEvent } from 'vitest/browser';
import { tick } from 'svelte';
import '../../routes/layout.css';
import type { components } from '#lib/api/types.js';
import { client, type SocialAccount } from '#lib/api/client.ts';
import { openPostQueryKeys } from '@openpost/query-catalog';
import { queryClient } from '#lib/query/client.ts';
import SocialSetControl from './social-set-control.svelte';

type SocialSet = components['schemas']['SocialSetResponse'];
type Capability = components['schemas']['Capability'];
type SettingDefinition = components['schemas']['SettingDefinition'];
type ResolvedSettings = components['schemas']['ResolveSocialSetSettingsOutputBody'];

const getMock = vi.fn();
const postMock = vi.fn();
const putMock = vi.fn();
vi.spyOn(client, 'GET').mockImplementation(getMock);
vi.spyOn(client, 'POST').mockImplementation(postMock);
vi.spyOn(client, 'PUT').mockImplementation(putMock);
const readWorkspaces: string[] = [];

describe('Social Set request ownership', () => {
	beforeEach(() => {
		queryClient.clear();
		getMock.mockReset();
		postMock.mockReset();
		putMock.mockReset();
		readWorkspaces.length = 0;
	});

	it('shows a client as a row with its channels and applies the whole client from an empty choice', async () => {
		const existing = socialSet('workspace-a');
		existing.accounts = [
			{ social_account_id: 'photo', platform: 'instagram', display_order: 0 },
			{
				social_account_id: 'page',
				platform: 'facebook',
				display_order: 1,
				default_output_profile: 'facebook.page_photo'
			}
		];
		queryClient.setQueryData(openPostQueryKeys.socialSets('workspace-a'), [existing]);
		const onToggle = vi.fn();
		const onApply = vi.fn();
		const screen = await render(SocialSetControl, {
			workspaceId: 'workspace-a',
			accounts: [
				socialAccount('photo', 'instagram', 'client'),
				socialAccount('page', 'facebook', 'client'),
				socialAccount('elsewhere', 'bluesky', 'other')
			],
			selectedAccountIds: [],
			onApply,
			onToggle
		});
		await screen.getByTestId('composer-account-control').click();
		await expect
			.element(screen.getByTestId('client-tree-summary'))
			.toHaveTextContent('Nothing selected');
		// Channels stay folded until the client is opened; channels without a client are listed apart.
		await expect
			.element(screen.getByRole('checkbox', { name: /client, Facebook/ }))
			.not.toBeInTheDocument();
		await expect.element(screen.getByRole('checkbox', { name: /other, Bluesky/ })).toBeVisible();
		await screen.getByRole('button', { name: `Channels in ${existing.name}` }).click();
		await expect.element(screen.getByRole('checkbox', { name: /client, Facebook/ })).toBeVisible();
		await screen.getByRole('checkbox', { name: `${existing.name}: all channels` }).click();
		expect(onApply).toHaveBeenCalledWith(existing);
		expect(onToggle).not.toHaveBeenCalled();
	});

	it('shows a mixed client checkbox and completes or clears the client channel by channel', async () => {
		const existing = socialSet('workspace-a');
		existing.accounts = [
			{ social_account_id: 'photo', platform: 'instagram', display_order: 0 },
			{ social_account_id: 'page', platform: 'facebook', display_order: 1 }
		];
		queryClient.setQueryData(openPostQueryKeys.socialSets('workspace-a'), [existing]);
		const onToggle = vi.fn();
		const onApply = vi.fn();
		const accounts = [
			socialAccount('photo', 'instagram', 'client'),
			socialAccount('page', 'facebook', 'client')
		];
		const screen = await render(SocialSetControl, {
			workspaceId: 'workspace-a',
			accounts,
			selectedAccountIds: ['photo'],
			onApply,
			onToggle
		});
		await screen.getByTestId('composer-account-control').click();
		const clientBox = screen.getByRole('checkbox', { name: `${existing.name}: all channels` });
		await expect.element(clientBox).toHaveAttribute('aria-checked', 'mixed');
		await expect.element(screen.getByText('1 of 2 channels', { exact: true })).toBeVisible();
		await expect
			.element(screen.getByTestId('client-tree-summary'))
			.toHaveTextContent('1 channel at 1 client');
		await clientBox.click();
		// Only the missing channel is added; the existing choice is never replaced.
		expect(onToggle).toHaveBeenCalledOnce();
		expect(onToggle.mock.calls[0]?.[0]).toMatchObject({ id: 'page' });
		expect(onApply).not.toHaveBeenCalled();
	});

	it('clears every checked channel of a fully selected client', async () => {
		const existing = socialSet('workspace-a');
		existing.accounts = [
			{ social_account_id: 'photo', platform: 'instagram', display_order: 0 },
			{ social_account_id: 'page', platform: 'facebook', display_order: 1 }
		];
		queryClient.setQueryData(openPostQueryKeys.socialSets('workspace-a'), [existing]);
		const onToggle = vi.fn();
		const screen = await render(SocialSetControl, {
			workspaceId: 'workspace-a',
			accounts: [
				socialAccount('photo', 'instagram', 'client'),
				socialAccount('page', 'facebook', 'client')
			],
			selectedAccountIds: ['photo', 'page'],
			onApply: vi.fn(),
			onToggle
		});
		await screen.getByTestId('composer-account-control').click();
		const clientBox = screen.getByRole('checkbox', { name: `${existing.name}: all channels` });
		await expect.element(clientBox).toBeChecked();
		await clientBox.click();
		expect(onToggle.mock.calls.map((call) => call[0].id).sort()).toEqual(['page', 'photo']);
	});

	it('filters by client or channel, marks the match and opens matching clients', async () => {
		const bakery = socialSet('bakery');
		bakery.name = 'Pekáreň Zlatý klas';
		bakery.accounts = [{ social_account_id: 'bk-ig', platform: 'instagram', display_order: 0 }];
		const cafe = socialSet('cafe');
		cafe.name = 'Kaviareň Pod lipou';
		cafe.accounts = [{ social_account_id: 'cf-ig', platform: 'instagram', display_order: 0 }];
		const other = socialSet('other');
		other.name = 'Teapot';
		other.accounts = [{ social_account_id: 'tp-ig', platform: 'instagram', display_order: 0 }];
		queryClient.setQueryData(openPostQueryKeys.socialSets('workspace-a'), [bakery, cafe, other]);
		const screen = await render(SocialSetControl, {
			workspaceId: 'workspace-a',
			accounts: [
				socialAccount('bk-ig', 'instagram', 'pekaren.zlatyklas'),
				socialAccount('cf-ig', 'instagram', 'pekne.pod.lipou'),
				socialAccount('tp-ig', 'instagram', 'teapot.agency')
			],
			selectedAccountIds: [],
			onApply: vi.fn(),
			onToggle: vi.fn()
		});
		await screen.getByTestId('composer-account-control').click();
		await screen.getByRole('searchbox', { name: 'Search clients or channels' }).fill('pek');
		// Accents are ignored; both matches open on their own and Teapot disappears.
		await expect.element(screen.getByRole('group', { name: 'Pekáreň Zlatý klas' })).toBeVisible();
		await expect.element(screen.getByRole('group', { name: 'Kaviareň Pod lipou' })).toBeVisible();
		await expect.element(screen.getByRole('group', { name: 'Teapot' })).not.toBeInTheDocument();
		await expect.element(screen.getByText(/found in channel .*pekne\.pod\.lipou/)).toBeVisible();
		await expect
			.element(screen.getByTestId('client-tree-summary'))
			.toHaveTextContent('Found: 2 of 3 clients');
		expect(document.querySelectorAll('[data-testid="client-tree"] mark').length).toBeGreaterThan(0);
		await expect
			.element(screen.getByRole('checkbox', { name: /pekne.pod.lipou, Instagram/ }))
			.toBeVisible();
		await screen.getByRole('button', { name: 'Clear search' }).click();
		await expect.element(screen.getByRole('group', { name: 'Teapot' })).toBeVisible();
	});

	it('summarizes the choice, clears it and closes with Done', async () => {
		const first = socialSet('first');
		first.name = 'Šperk Holíč';
		first.accounts = [
			{ social_account_id: 'sh-ig', platform: 'instagram', display_order: 0 },
			{ social_account_id: 'sh-fb', platform: 'facebook', display_order: 1 }
		];
		const second = socialSet('second');
		second.name = 'Teapot';
		second.accounts = [{ social_account_id: 'tp-ig', platform: 'instagram', display_order: 0 }];
		queryClient.setQueryData(openPostQueryKeys.socialSets('workspace-a'), [first, second]);
		const onClearAll = vi.fn();
		const screen = await render(SocialSetControl, {
			workspaceId: 'workspace-a',
			accounts: [
				socialAccount('sh-ig', 'instagram', 'sperkholic'),
				socialAccount('sh-fb', 'facebook', 'sperkholic'),
				socialAccount('tp-ig', 'instagram', 'teapot')
			],
			selectedAccountIds: ['sh-ig', 'tp-ig'],
			onApply: vi.fn(),
			onToggle: vi.fn(),
			onClearAll
		});
		const control = screen.getByTestId('composer-account-control');
		await expect.element(control).toHaveTextContent('2 channels · 2 clients');
		await control.click();
		await expect
			.element(screen.getByTestId('client-tree-summary'))
			.toHaveTextContent('2 channels at 2 clients');
		await screen.getByRole('button', { name: 'Clear selection' }).click();
		expect(onClearAll).toHaveBeenCalledOnce();
		await screen.getByRole('button', { name: 'Done' }).click();
		await expect.element(screen.getByTestId('client-tree')).not.toBeInTheDocument();
	});

	it('lets a keyboard user expand a client and reach its channels', async () => {
		const existing = socialSet('workspace-a');
		existing.accounts = [{ social_account_id: 'photo', platform: 'instagram', display_order: 0 }];
		queryClient.setQueryData(openPostQueryKeys.socialSets('workspace-a'), [existing]);
		const screen = await render(SocialSetControl, {
			workspaceId: 'workspace-a',
			accounts: [socialAccount('photo', 'instagram', 'client')],
			selectedAccountIds: [],
			onApply: vi.fn(),
			onToggle: vi.fn()
		});
		await screen.getByTestId('composer-account-control').click();
		const expander = screen.getByRole('button', { name: `Channels in ${existing.name}` });
		await expect.element(expander).toHaveAttribute('aria-expanded', 'false');
		// SAFETY: the expander locator resolves to the channel toggle button element.
		(expander.element() as HTMLElement).focus();
		await userEvent.keyboard('{Enter}');
		await expect.element(expander).toHaveAttribute('aria-expanded', 'true');
		await expect.element(screen.getByRole('checkbox', { name: /client, Instagram/ })).toBeVisible();
	});

	it('keeps and edits account defaults when a Social Set is saved', async () => {
		const existing = socialSet('workspace-a');
		existing.accounts = [
			{
				social_account_id: 'acc-1',
				platform: 'x',
				display_order: 0,
				default_output_profile: 'x.post',
				default_settings: { reply_settings: 'following' },
				default_segment_settings: {}
			}
		];
		queryClient.setQueryData(openPostQueryKeys.socialSets('workspace-a'), [existing]);
		installResolvedReads();
		postMock.mockImplementation((path: string) => {
			if (path !== '/social-sets/resolve-settings') throw new Error(`Unexpected POST ${path}`);
			return Promise.resolve(
				response({
					account_id: 'acc-1',
					output_profile: 'x.post',
					settings: [xReplySetting]
				} satisfies ResolvedSettings)
			);
		});
		putMock.mockImplementation(() => new Promise(() => {}));
		const screen = await render(SocialSetControl, {
			workspaceId: 'workspace-a',
			accounts: [socialAccount('acc-1', 'x', 'openpost')],
			capabilities: [capability('x', 'x.post', 'Post'), capability('x', 'x.video', 'Video')],
			selectedSetId: existing.id,
			onApply: vi.fn()
		});
		await openManager(screen);
		await screen.getByRole('button', { name: /Default format/ }).click();
		await screen.getByRole('option', { name: 'Video', exact: true }).click();
		await screen.getByRole('button', { name: /Default format/ }).click();
		await screen.getByRole('option', { name: 'Post', exact: true }).click();
		await screen.getByRole('button', { name: 'Edit post settings' }).click();
		expect(postMock).toHaveBeenCalledWith('/social-sets/resolve-settings', {
			body: {
				social_account_id: 'acc-1',
				default_output_profile: 'x.post',
				settings: { reply_settings: 'following' },
				locale: expect.any(String),
				region: expect.any(String)
			}
		});
		const settingsDialog = screen.getByRole('dialog', { name: 'X settings' });
		await expect.element(settingsDialog).toBeVisible();
		await settingsDialog.getByRole('button', { name: /^(following|Who can reply)$/ }).click();
		await screen.getByRole('option', { name: 'Mentioned users', exact: true }).click();
		await settingsDialog.getByRole('button', { name: 'Done' }).click();
		await screen
			.getByRole('dialog', { name: 'Manage Social Sets' })
			.getByRole('button', { name: 'Save' })
			.click();
		expect(putMock).toHaveBeenCalledWith('/social-sets/{id}', {
			params: { path: { id: existing.id } },
			body: {
				name: existing.name,
				is_default: false,
				locale: expect.any(String),
				region: expect.any(String),
				accounts: [
					{
						social_account_id: 'acc-1',
						default_output_profile: 'x.post',
						default_settings: { reply_settings: 'mentionedUsers' },
						default_segment_settings: {}
					}
				]
			}
		});
	});

	it('uses account-resolved fields for bot and webhook Social Set presets', async () => {
		const existing = socialSet('workspace-a');
		existing.accounts = [
			{
				social_account_id: 'webhook',
				platform: 'discord',
				display_order: 0,
				default_output_profile: 'discord.post',
				default_settings: { channel_id: 'stale' }
			},
			{
				social_account_id: 'bot',
				platform: 'discord',
				display_order: 1,
				default_output_profile: 'discord.post'
			}
		];
		queryClient.setQueryData(openPostQueryKeys.socialSets('workspace-a'), [existing]);
		installResolvedReads();
		postMock.mockImplementation(
			(path: string, request: { body?: { social_account_id?: string } }) => {
				if (path !== '/social-sets/resolve-settings') throw new Error(`Unexpected POST ${path}`);
				const accountId = request.body?.social_account_id;
				if (!accountId) throw new Error('Expected an account-specific preset request');
				return Promise.resolve(
					response({
						account_id: accountId,
						output_profile: 'discord.post',
						settings: accountId === 'bot' ? [discordChannelSetting] : []
					} satisfies ResolvedSettings)
				);
			}
		);
		putMock.mockImplementation(() => new Promise(() => {}));
		const screen = await render(SocialSetControl, {
			workspaceId: 'workspace-a',
			accounts: [
				socialAccount('webhook', 'discord', 'fixed'),
				socialAccount('bot', 'discord', 'bot')
			],
			capabilities: [
				{
					...capability('discord', 'discord.post', 'Discord message'),
					settings: [discordChannelSetting]
				},
				capability('discord', 'discord.post', 'Discord attachment')
			],
			selectedSetId: existing.id,
			onApply: vi.fn()
		});
		await openManager(screen);
		await screen
			.getByRole('button', { name: /Default format/ })
			.first()
			.click();
		await expect
			.element(screen.getByRole('option', { name: 'Discord message', exact: true }))
			.toBeVisible();
		await expect
			.element(screen.getByRole('option', { name: 'Discord attachment', exact: true }))
			.not.toBeInTheDocument();
		await screen.getByRole('option', { name: 'Discord message', exact: true }).click();
		await screen.getByRole('button', { name: 'Edit post settings' }).nth(0).click();
		await expect
			.element(screen.getByText('This account has no reusable post settings.'))
			.toBeVisible();
		const settingsDialog = screen.getByRole('dialog', {
			name: 'Discord settings'
		});
		await expect.element(settingsDialog).not.toBeInTheDocument();
		await screen.getByRole('button', { name: 'Edit post settings' }).nth(1).click();
		await expect.element(settingsDialog.getByRole('combobox', { name: 'Channel' })).toBeVisible();
		// Inspect the bot fields without committing its missing required channel.
		await settingsDialog.getByRole('button', { name: 'Close', exact: true }).click();
		await expect.element(settingsDialog).not.toBeInTheDocument();
		await screen
			.getByRole('dialog', { name: 'Manage Social Sets' })
			.getByRole('button', { name: 'Save' })
			.click();
		expect(putMock).toHaveBeenCalledWith('/social-sets/{id}', {
			params: { path: { id: existing.id } },
			body: {
				name: existing.name,
				is_default: false,
				locale: expect.any(String),
				region: expect.any(String),
				accounts: [
					{
						social_account_id: 'webhook',
						default_output_profile: 'discord.post',
						default_settings: {},
						default_segment_settings: {}
					},
					{
						social_account_id: 'bot',
						default_output_profile: 'discord.post',
						default_settings: {},
						default_segment_settings: {}
					}
				]
			}
		});
	});

	it('distinguishes the same Instagram handle and offers native presets only for direct login', async () => {
		const existing = socialSet('workspace-a');
		existing.accounts = ['direct', 'imported'].map((social_account_id, display_order) => ({
			social_account_id,
			display_order,
			platform: 'instagram'
		}));
		queryClient.setQueryData(openPostQueryKeys.socialSets('workspace-a'), [existing]);
		installResolvedReads();
		const screen = await render(SocialSetControl, {
			workspaceId: 'workspace-a',
			accounts: [
				socialAccount('direct', 'instagram', 'orchard'),
				{
					...socialAccount('imported', 'instagram', 'orchard'),
					publishing_backend: 'zernio'
				}
			],
			capabilities: [capability('instagram', 'instagram.reel', 'Reel')],
			selectedSetId: existing.id,
			onApply: vi.fn()
		});
		await screen.getByTestId('composer-account-control').click();
		// Teapot's client tree folds a client's channels until the client is opened.
		await screen.getByRole('button', { name: `Channels in ${existing.name}` }).click();
		await expect
			.element(
				screen.getByRole('checkbox', {
					name: '@orchard, Instagram',
					exact: true
				})
			)
			.toBeVisible();
		await expect
			.element(
				screen.getByRole('checkbox', {
					name: '@orchard, Instagram via Zernio'
				})
			)
			.toBeVisible();
		await screen.getByRole('button', { name: 'Manage Social Sets' }).click();
		await expect.element(screen.getByRole('dialog')).toBeVisible();
		expect(screen.getByRole('button', { name: /Default format/ }).elements()).toHaveLength(1);
		await expect.element(screen.getByRole('button', { name: 'Edit post settings' })).toBeEnabled();
		await expect
			.element(screen.getByRole('button', { name: 'Edit post settings' }))
			.not.toHaveAttribute('aria-describedby');
	});

	it('switches between a new and saved set without changing the post on a narrow phone', async () => {
		const existing = socialSet('workspace-a');
		existing.name = 'Launch updates for a long account name';
		queryClient.setQueryData(openPostQueryKeys.socialSets('workspace-a'), [existing]);
		installResolvedReads();
		const onApply = vi.fn();
		await page.viewport(320, 740);
		try {
			const screen = await render(SocialSetControl, {
				workspaceId: 'workspace-a',
				accounts: [socialAccount('acc-1', 'x', 'openpost')],
				onApply
			});
			await openManager(screen);
			const name = screen.getByRole('textbox', { name: 'Set name' });
			const picker = screen.getByRole('button', { name: 'Social Set', exact: true });
			await expect.element(name).toHaveValue('');
			await picker.click();
			await screen.getByRole('option', { name: existing.name }).click();
			await expect.element(name).toHaveValue(existing.name);
			await expect.element(screen.getByRole('checkbox', { name: /openpost/i })).not.toBeChecked();
			await picker.click();
			await screen.getByRole('option', { name: 'New Social Set' }).click();
			await expect.element(name).toHaveValue('');
			await expect.element(screen.getByRole('checkbox', { name: /openpost/i })).toBeChecked();
			expect(onApply).not.toHaveBeenCalled();
		} finally {
			await page.viewport(1280, 900);
		}
	});

	it('saves accounts in the order the keyboard put them', async () => {
		const existing = socialSet('workspace-a');
		existing.accounts = ['first', 'second'].map((social_account_id, display_order) => ({
			social_account_id,
			display_order,
			platform: 'x'
		}));
		queryClient.setQueryData(openPostQueryKeys.socialSets('workspace-a'), [existing]);
		installResolvedReads();
		putMock.mockImplementation(() => new Promise(() => {}));
		const screen = await render(SocialSetControl, {
			workspaceId: 'workspace-a',
			accounts: [socialAccount('first', 'x', 'first'), socialAccount('second', 'x', 'second')],
			selectedSetId: existing.id,
			onApply: vi.fn()
		});
		await openManager(screen);
		const handle = screen.getByRole('button', { name: 'Reorder @second' });
		handle.element().focus();
		await userEvent.keyboard('{Control>}{ArrowUp}{/Control}');
		await screen.getByRole('button', { name: 'Save' }).click();
		expect(putMock).toHaveBeenCalledTimes(1);
		const [, request] = putMock.mock.calls[0]!;
		expect(
			request.body.accounts.map(
				(account: { social_account_id: string }) => account.social_account_id
			)
		).toEqual(['second', 'first']);
	});

	it('ignores late settings for an account removed from a new set', async () => {
		queryClient.setQueryData(openPostQueryKeys.socialSets('workspace-a'), []);
		installResolvedReads();
		const pending = deferred<ReturnType<typeof response<ResolvedSettings>>>();
		postMock.mockReturnValue(pending.promise);
		const screen = await render(SocialSetControl, {
			workspaceId: 'workspace-a',
			accounts: [socialAccount('acc-1', 'x', 'openpost')],
			capabilities: [capability('x', 'x.post', 'Post')],
			onApply: vi.fn()
		});
		await openManager(screen);
		await screen.getByRole('button', { name: /Default format/ }).click();
		await screen.getByRole('option', { name: 'Post', exact: true }).click();
		await screen.getByRole('button', { name: 'Edit post settings' }).click();
		await screen.getByRole('checkbox', { name: /openpost/i }).click();
		pending.resolve(
			response({
				account_id: 'acc-1',
				output_profile: 'x.post',
				settings: [xReplySetting]
			})
		);
		await pending.promise;
		await tick();
		expect(screen.getByRole('dialog', { name: 'X settings' }).elements()).toHaveLength(0);
		await expect.element(screen.getByRole('checkbox', { name: /openpost/i })).not.toBeChecked();
	});

	it('keeps Automatic free of format-specific presets', async () => {
		const existing = socialSet('workspace-a');
		existing.accounts = [{ social_account_id: 'acc-1', platform: 'x', display_order: 0 }];
		queryClient.setQueryData(openPostQueryKeys.socialSets('workspace-a'), [existing]);
		installResolvedReads();
		const screen = await render(SocialSetControl, {
			workspaceId: 'workspace-a',
			accounts: [socialAccount('acc-1', 'x', 'openpost')],
			capabilities: [capability('x', 'x.post', 'Post')],
			selectedSetId: existing.id,
			onApply: vi.fn()
		});
		await openManager(screen);
		await expect.element(screen.getByRole('button', { name: 'Edit post settings' })).toBeDisabled();
		await expect
			.element(screen.getByRole('button', { name: 'Edit post settings' }))
			.toHaveAccessibleDescription(/format.*account/i);
		await screen.getByRole('button', { name: /Default format/ }).click();
		await expect.element(screen.getByRole('option', { name: 'Post', exact: true })).toBeVisible();
		await screen.getByRole('option', { name: 'Post', exact: true }).click();
		await expect.element(screen.getByRole('button', { name: 'Edit post settings' })).toBeEnabled();
		expect(postMock).not.toHaveBeenCalled();
	});

	it('retries a lost create until the Social Set changes', async () => {
		postMock.mockRejectedValue(new Error('Response lost'));
		getMock.mockResolvedValue(response([]));
		const screen = await render(SocialSetControl, {
			workspaceId: 'workspace-a',
			accounts: [],
			onApply: vi.fn()
		});
		await openManager(screen);
		const name = screen.getByRole('textbox', { name: 'Set name' });
		const save = screen.getByRole('dialog').getByRole('button', { name: 'Save' });
		await name.fill('Launch');
		await save.click();
		await expect.element(screen.getByText('Response lost')).toBeVisible();
		await save.click();
		await name.fill('Updates');
		await save.click();

		expect(postMock).toHaveBeenCalledTimes(3);
		const [first, retry, edited] = postMock.mock.calls.map(([, request]) => request);
		expect(first.params?.header?.['Idempotency-Key']).toBeTruthy();
		expect(retry).toEqual(first);
		expect(edited.params.header['Idempotency-Key']).not.toBe(
			first.params.header['Idempotency-Key']
		);
	});

	it('does not refresh or apply an old Social Set save in a new Workspace', async () => {
		const save = deferred<{
			data: SocialSet;
			error: undefined;
			response: Response;
		}>();
		postMock.mockReturnValue(save.promise);
		installResolvedReads();
		queryClient.setQueryData(openPostQueryKeys.socialSets('workspace-a'), []);
		const onApply = vi.fn();
		const screen = await render(SocialSetControl, {
			workspaceId: 'workspace-a',
			accounts: [],
			onApply
		});
		await openManager(screen);
		await screen.getByRole('textbox', { name: 'Set name' }).fill('Workspace A set');
		await screen.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
		expect(postMock).toHaveBeenCalledWith('/social-sets', {
			params: { header: { 'Idempotency-Key': expect.any(String) } },
			body: {
				workspace_id: 'workspace-a',
				name: 'Workspace A set',
				is_default: true,
				locale: expect.any(String),
				region: expect.any(String),
				accounts: []
			}
		});

		queryClient.setQueryData(openPostQueryKeys.socialSets('workspace-b'), [
			socialSet('workspace-b')
		]);
		await screen.rerender({
			workspaceId: 'workspace-b',
			accounts: [],
			onApply
		});
		await new Promise((resolve) => setTimeout(resolve, 20));
		const workspaceBReads = socialSetReadCount('workspace-b');

		save.resolve({
			data: socialSet('workspace-a'),
			error: undefined,
			response: new Response(null, { status: 201 })
		});
		await new Promise((resolve) => setTimeout(resolve, 20));

		expect(socialSetReadCount('workspace-b')).toBe(workspaceBReads);
		expect(onApply).not.toHaveBeenCalled();
	});

	function installResolvedReads() {
		getMock.mockImplementation(
			(path, request: { params?: { query?: { workspace_id?: string } } }) => {
				if (path !== '/social-sets') throw new Error(`Unexpected GET ${path}`);
				const workspaceID = request?.params?.query?.workspace_id ?? '';
				readWorkspaces.push(workspaceID);
				return Promise.resolve(response([socialSet(workspaceID)]));
			}
		);
	}

	for (const action of ['account', 'all', 'clear'] as const) {
		it(`does not replace an explicit ${action} choice with a delayed default Social Set`, async () => {
			const pending = deferred<ReturnType<typeof response<SocialSet[]>>>();
			getMock.mockReturnValue(pending.promise);
			const onApply = vi.fn();
			const defaultSet = { ...socialSet('workspace-a'), is_default: true };
			const screen = await render(SocialSetControl, {
				workspaceId: 'workspace-a',
				accounts: [socialAccount('ready', 'x', 'ready'), socialAccount('default', 'x', 'default')],
				selectedAccountIds: action === 'clear' ? ['ready', 'default'] : [],
				autoApplyDefault: true,
				onApply,
				onToggle: vi.fn(),
				onSelectAll: vi.fn(),
				onClearAll: vi.fn()
			});
			await screen.getByTestId('composer-account-control').click();
			if (action === 'account') await screen.getByRole('checkbox', { name: /ready, X/ }).click();
			else
				// The one select-all checkbox clears a full selection and fills an empty one.
				await screen.getByRole('checkbox', { name: 'Select all', exact: true }).click();
			pending.resolve(response([defaultSet]));
			await expect.element(screen.getByRole('button', { name: defaultSet.name })).toBeVisible();
			expect(onApply).not.toHaveBeenCalled();
		});
	}

	async function openManager(screen: Awaited<ReturnType<typeof render>>) {
		await screen.getByTestId('composer-account-control').click();
		await screen.getByRole('button', { name: 'Manage Social Sets' }).click();
		await expect.element(screen.getByRole('dialog')).toBeVisible();
	}

	function socialSetReadCount(workspaceID: string) {
		return readWorkspaces.filter((readWorkspace) => readWorkspace === workspaceID).length;
	}
});

function socialSet(workspaceID: string): SocialSet {
	return {
		id: `${workspaceID}-set`,
		workspace_id: workspaceID,
		name: `${workspaceID} set`,
		is_default: false,
		accounts: [],
		created_at: '2026-09-01T10:00:00Z',
		updated_at: '2026-09-01T10:00:00Z'
	};
}

function socialAccount(id: string, platform: string, account_username: string): SocialAccount {
	return {
		id,
		slug: id,
		platform,
		account_id: id,
		account_username,
		account_avatar_url: '',
		instance_url: '',
		is_active: true,
		thread_replies_supported: true,
		messaging_supported: false,
		messages_enabled: false,
		grant_destination_count: 1,
		shared_grant: false
	};
}

function capability(provider: string, output_profile: string, label: string): Capability {
	const text = { required: false };
	return {
		provider,
		output_profile,
		label,
		profile: output_profile,
		capability_revision: 'test-revision',
		content: { alt_text: text, body: text, description: text, title: text },
		media: {
			allowed_mimes: [],
			max_count: 0,
			min_count: 0,
			requires_https_fetchable: false,
			requires_public_url: false
		},
		intents: [],
		media_shapes: [],
		native_scheduling: false,
		openpost_queued: true,
		requires_app_review: false,
		requires_public_media: false
	};
}

const xReplySetting: SettingDefinition = {
	key: 'reply_settings',
	label: 'Who can reply',
	message_key: '',
	group: 'conversation',
	control: 'select',
	type: 'select',
	scope: 'destination',
	required: false,
	options: ['following', 'mentionedUsers']
};

const discordChannelSetting: SettingDefinition = {
	key: 'channel_id',
	label: 'Channel',
	message_key: '',
	group: 'distribution',
	control: 'remote_picker',
	type: 'select',
	scope: 'destination',
	required: true,
	options_source: 'discord_channels'
};

function response<T>(data: T) {
	return {
		data,
		error: undefined,
		response: new Response(null, { status: 200 })
	};
}

function deferred<T>() {
	let resolve!: (value: T) => void;
	const promise = new Promise<T>((next) => {
		resolve = next;
	});
	return { promise, resolve };
}

describe('account picker layout', () => {
	it('never scrolls sideways with a full two-column account list', async () => {
		queryClient.clear();
		getMock.mockReset();
		getMock.mockImplementation(() => Promise.resolve(response([])));
		await page.viewport(1280, 900);
		const platforms = [
			'tiktok',
			'linkedin',
			'devnull',
			'facebook',
			'instagram',
			'lemmy',
			'threads',
			'x',
			'youtube',
			'mastodon',
			'bluesky',
			'pinterest'
		];
		const accounts = platforms.map((platform, index) =>
			socialAccount(`acc-${index}`, platform, index % 2 ? 'rodrgds' : 'studywithroccoaccount')
		);
		const screen = await render(SocialSetControl, {
			workspaceId: 'workspace-layout',
			accounts,
			capabilities: [],
			selectedAccountIds: accounts.slice(0, 6).map((account) => account.id),
			onToggle: vi.fn(),
			onApply: vi.fn()
		});
		await screen.getByTestId('composer-account-control').click();
		await expect.element(screen.getByTestId('composer-account-row').first()).toBeVisible();

		// Row checkboxes enlarge their touch target past the row edge, so the
		// content box may be a few pixels wider; the list must still not pan sideways.
		const body = document.querySelector<HTMLElement>('.social-set-picker-body')!;
		const overflowX = getComputedStyle(body).overflowX;
		const pansSideways =
			body.scrollWidth > body.clientWidth && overflowX !== 'hidden' && overflowX !== 'clip';
		expect(pansSideways).toBe(false);
	});
});
