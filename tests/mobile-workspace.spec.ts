import { expect, test } from '@playwright/test';

const supabaseHost = 'https://gziorzotbgxtkikoamfv.supabase.co';
const userId = '12345678-1234-4234-8234-123456789abc';
const teamId = '87654321-4321-4321-8321-cba987654321';

test('mobile signed-in workspace covers AI, profile, team and invitation flows', async ({ page }, testInfo) => {
  let team: Record<string, unknown> | null = null;
  let profile: Record<string, unknown> = {
    id: userId, username: 'stormdev', full_name: 'Storm Developer', headline: 'Product builder', bio: '',
    avatar_url: null, github_username: 'stormdev',
  };
  const invites: Record<string, unknown>[] = [];
  const conversations: Record<string, unknown>[] = [];
  const messages: Record<string, unknown>[] = [];
  const respond = (route: Parameters<Parameters<typeof page.route>[1]>[0], payload: unknown, status = 200) =>
    route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(payload) });
  const session = {
    access_token: 'qa-session-token', token_type: 'bearer', expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'qa-refresh-token',
    user: {
      id: userId, aud: 'authenticated', role: 'authenticated', email: 'qa@example.invalid',
      app_metadata: { provider: 'github', providers: ['github'] },
      user_metadata: { full_name: 'Storm Developer', user_name: 'stormdev' },
      created_at: '2026-01-01T00:00:00.000Z',
    },
  };

  await page.addInitScript(({ storageKey, value }) => localStorage.setItem(storageKey, JSON.stringify(value)), {
    storageKey: 'sb-gziorzotbgxtkikoamfv-auth-token', value: session,
  });

  await page.exposeFunction('__dualstateMockRest', async (requestUrl: string, method: string, rawBody: string) => {
    const url = new URL(requestUrl);
    const path = url.pathname;
    const body = rawBody ? JSON.parse(rawBody) as Record<string, unknown> : {};
    const json = (payload: unknown, status = 200) => ({ status, payload });
    if (!path.startsWith('/rest/v1/')) return json({ message: 'Unexpected Supabase test request.' }, 404);
    if (path.endsWith('/rest/v1/profiles')) {
      if (method === 'PATCH') {
        profile = { ...profile, ...body };
        return json(profile);
      }
      return json([profile]);
    }
    if (path.endsWith('/rest/v1/teams') && method === 'POST') {
      team = { ...body, id: teamId, created_at: '2026-12-03T00:00:00.000Z' };
      return json({ id: teamId });
    }
    if (path.endsWith('/rest/v1/team_members')) {
      if (!team) return json([]);
      const teamRecord = team;
      const member = {
        team_id: teamId, user_id: userId, role: 'owner', joined_at: '2026-12-03T00:00:00.000Z',
        team: { id: teamId, name: teamRecord.name, slug: teamRecord.slug, description: teamRecord.description, created_at: teamRecord.created_at },
        profile,
      };
      return json([member]);
    }
    if (path.endsWith('/rest/v1/team_invites')) {
      if (method === 'POST') {
        invites.unshift({ id: `invite-${invites.length + 1}`, ...body, expires_at: '2026-12-10T00:00:00.000Z', created_at: '2026-12-03T00:00:00.000Z' });
        return { status: 201, payload: null };
      }
      return json(invites);
    }
    if (path.endsWith('/rest/v1/ai_conversations')) {
      if (method === 'POST') {
        const conversation = { id: `conversation-${conversations.length + 1}`, ...body, created_at: new Date().toISOString(), updated_at: new Date().toISOString() };
        conversations.unshift(conversation);
        return json(conversation);
      }
      return json(conversations);
    }
    if (path.endsWith('/rest/v1/ai_messages')) {
      if (method === 'POST') {
        const message = { id: `message-${messages.length + 1}`, ...body, created_at: new Date().toISOString() };
        messages.push(message);
        return json(message);
      }
      if (method === 'PATCH') {
        const id = url.searchParams.get('id')?.replace('eq.', '');
        const match = messages.find(item => item.id === id);
        if (match) Object.assign(match, body);
        return { status: 204, payload: null };
      }
      return json(messages);
    }
    return json([]);
  });
  await page.addInitScript(host => {
    const originalFetch = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const request = input instanceof Request ? new Request(input, init) : new Request(input, init);
      const url = new URL(request.url);
      if (url.origin === 'https://api.openai.com' && url.pathname === '/v1/responses') {
        return new Response(JSON.stringify({ output_text: 'Pip check: your workspace is ready. This response came from the local test fixture.' }), {
          status: 200, headers: { 'content-type': 'application/json' },
        });
      }
      if (url.origin === host && url.pathname.startsWith('/rest/v1/')) {
        const result = await (window as Window & { __dualstateMockRest: (url: string, method: string, body: string) => Promise<{ status: number; payload: unknown }> })
          .__dualstateMockRest(url.href, request.method, await request.clone().text());
        return new Response(result.status === 204 ? null : JSON.stringify(result.payload), {
          status: result.status, headers: { 'content-type': 'application/json' },
        });
      }
      return originalFetch(input, init);
    };
  }, supabaseHost);

  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/projects') return respond(route, []);
    if (path === '/api/access/session') return respond(route, { actor: { id: userId, email: 'qa@example.invalid' }, admin: true, roles: {} });
    if (path === '/api/github/status') return respond(route, { configured: false, publish: false });
    if (path === '/api/events') return route.fulfill({ status: 204, body: '' });
    return respond(route, { message: 'Not part of this mobile UI check.' }, 404);
  });

  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Add key' })).toBeVisible();
  await expect(page.getByRole('heading', { name: /What should we make better/ })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('ai-studio-mobile.png') });

  await page.getByRole('button', { name: 'Open chats and navigation' }).click();
  await page.getByRole('button', { name: 'AI settings' }).click();
  const settings = page.getByRole('dialog', { name: 'Settings' });
  await expect(settings).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('ai-settings-mobile.png') });
  await settings.getByRole('button', { name: 'Skills' }).click();
  await expect(settings.getByText('Careful code review')).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('ai-skills-mobile.png') });
  await settings.getByRole('button', { name: 'Providers' }).click();
  await settings.locator('input[type="password"]').fill('qa-not-a-real-provider-key');
  await settings.getByRole('button', { name: 'Save for this tab' }).click();
  await settings.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByRole('button', { name: 'Key ready' })).toBeVisible();

  await page.getByRole('textbox', { name: 'Message DualState AI' }).fill('Give me a short workspace readiness check.');
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(page.getByText(/This response came from the local test fixture/)).toBeVisible();
  expect(messages.some(message => message.role === 'assistant' && String(message.content).includes('This response came from the local test fixture'))).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('ai-chat-mobile.png') });

  await page.getByRole('button', { name: 'Open chats and navigation' }).click();
  await page.getByRole('button', { name: 'Teams & invitations' }).click();
  await expect(page.getByRole('heading', { name: 'Teams & people' })).toBeVisible();
  await page.getByRole('button', { name: 'Create a team' }).click();
  const createDialog = page.getByRole('dialog', { name: 'Create your team' });
  await createDialog.getByLabel('Team name').fill('Mobile QA team');
  await createDialog.getByLabel(/What does this team do/).fill('Disposable UI test workspace');
  await createDialog.getByRole('button', { name: 'Create team' }).click();
  await expect(page.getByRole('heading', { name: 'Mobile QA team' })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('team-mobile.png') });

  await page.getByRole('button', { name: 'Invite people' }).click();
  const inviteDialog = page.getByRole('dialog', { name: 'Invite people to Mobile QA team' });
  await inviteDialog.getByLabel('Email address').fill('collaborator@example.invalid');
  await inviteDialog.getByLabel('Team role').selectOption('admin');
  await inviteDialog.getByRole('button', { name: 'Create invite link' }).click();
  await expect(inviteDialog.getByText('Your invite link is ready')).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('invite-mobile.png') });
  expect(invites).toHaveLength(1);

  await inviteDialog.getByRole('button', { name: 'Done' }).click();
  await page.getByRole('button', { name: 'Open navigation' }).click();
  await page.getByRole('button', { name: 'My profile' }).click();
  await expect(page.getByRole('heading', { name: 'My profile' })).toBeVisible();
  await page.getByLabel('Username').fill('stormmobile');
  await page.getByLabel('What do you do?').fill('Mobile QA');
  await page.getByRole('button', { name: 'Save profile' }).click();
  await expect(page.getByText('@stormmobile#12345678')).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('profile-mobile.png') });

  await page.getByRole('button', { name: 'Open navigation' }).click();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('workspace-settings-mobile.png') });

  await page.getByRole('button', { name: 'Open navigation' }).click();
  await page.getByRole('button', { name: 'AI builder' }).click();
  await page.getByRole('button', { name: 'Open chats and navigation' }).click();
  await page.getByRole('button', { name: 'Workspace overview' }).click();
  await page.getByRole('button', { name: 'Open navigation' }).click();
  await page.getByRole('button', { name: 'Repositories', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Know what changes before you merge.' })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('repositories-mobile.png') });
  await page.getByRole('button', { name: 'Import repository' }).click();
  await expect(page.getByRole('heading', { name: 'Import a public Git repository' })).toBeVisible();
  await expect(page.getByLabel('Public repository URL')).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('github-import-mobile.png') });
});
