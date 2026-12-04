import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { createApi } from './server.ts';

afterEach(() => vi.unstubAllEnvs());

it('serves browser-safe Supabase settings from the running container environment', async () => {
  vi.stubEnv('VITE_SUPABASE_URL', 'https://project.supabase.co');
  vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_example-public-key');
  const root = await mkdtemp(join(tmpdir(), 'dualstate-runtime-config-'));
  const api = await createApi({ root, webRoot: root });
  try {
    const response = await api.inject('/runtime-config.js');
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toContain('application/javascript');
    expect(response.headers['cache-control']).toBe('no-store');
    const csp = response.headers['content-security-policy'] as string;
    expect(csp).toContain('https://project.supabase.co');
    expect(csp).toContain('wss://project.supabase.co');
    expect(csp).toContain('https://api.openai.com');
    expect(csp).toContain('https://fonts.googleapis.com');
    expect(response.body).toBe('window.__DUALSTATE_CONFIG__ = {"supabaseUrl":"https://project.supabase.co","supabasePublishableKey":"sb_publishable_example-public-key"};');

    vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', 'sb_secret_do-not-expose');
    const unsafe = await api.inject('/runtime-config.js');
    expect(unsafe.body).toContain('"supabasePublishableKey":null');
    expect(unsafe.body).not.toContain('sb_secret_');
  } finally {
    await api.close();
    await rm(root, { recursive: true, force: true });
  }
});

