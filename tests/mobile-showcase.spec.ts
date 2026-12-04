import { expect, test } from '@playwright/test';

const supabaseHost = 'https://gziorzotbgxtkikoamfv.supabase.co';

test('mobile landing keeps the new product story, pricing, FAQs, and glow usable', async ({ page }, testInfo) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Build together, ship with confidence.' })).toBeVisible();
  await page.mouse.move(110, 150);
  await expect.poll(() => page.locator('.site-shell').evaluate(element => getComputedStyle(element).getPropertyValue('--pointer-x'))).toBe('110px');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(await page.evaluate(() => window.innerWidth));
  await page.screenshot({ path: testInfo.outputPath('landing-mobile.png') });

  await page.goto('/#pricing');
  const pricingHeading = page.getByRole('heading', { name: 'Start small. Bring your people when you’re ready.' });
  await pricingHeading.scrollIntoViewIfNeeded();
  await expect(pricingHeading).toBeVisible();
  await expect(page.getByText('Team plans are not connected to checkout yet.')).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('pricing-mobile.png') });

  await page.goto('/#faq');
  const mergeFaq = page.getByRole('button', { name: 'How are changes merged?' });
  await mergeFaq.scrollIntoViewIfNeeded();
  await mergeFaq.click();
  await expect(page.getByText(/combines selected states into a candidate/)).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('faq-mobile.png') });
});

test('mobile sign-in offers GitHub, Google, and email without sending real credentials', async ({ page }, testInfo) => {
  const oauthRequests: URL[] = [];
  await page.addInitScript(() => {
    const nativeFetch = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const requestUrl = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (new URL(requestUrl, window.location.href).pathname === '/auth/v1/otp') {
        const target = window as Window & { __dualstateEmailRequest?: { url: string; method: string; body: string } };
        target.__dualstateEmailRequest = { url: requestUrl, method: init?.method ?? 'GET', body: typeof init?.body === 'string' ? init.body : '' };
        return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
      }
      return nativeFetch(input, init);
    };
  });
  await page.route(`${supabaseHost}/auth/v1/authorize**`, async route => {
    oauthRequests.push(new URL(route.request().url()));
    await route.fulfill({ status: 200, contentType: 'text/html', body: '<title>Mocked OAuth handoff</title>' });
  });

  await page.goto('/');
  await page.getByRole('button', { name: 'Start building' }).click();
  const dialog = page.getByRole('dialog', { name: 'Pick up where good ideas start.' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Continue with GitHub' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Continue with Google' })).toBeVisible();
  await expect(dialog.getByLabel('Email address')).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('sign-in-mobile.png') });

  await dialog.getByRole('button', { name: 'Continue with GitHub' }).click();
  await expect.poll(() => oauthRequests.length).toBe(1);
  expect(oauthRequests[0].searchParams.get('provider')).toBe('github');
  expect(oauthRequests[0].searchParams.get('redirect_to')).toBe('http://127.0.0.1:3100/');

  await page.goto('/');
  await page.getByRole('button', { name: 'Start building' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Continue with Google' }).click();
  await expect.poll(() => oauthRequests.length).toBe(2);
  expect(oauthRequests[1].searchParams.get('provider')).toBe('google');

  await page.goto('/');
  await page.getByRole('button', { name: 'Start building' }).click();
  const emailDialog = page.getByRole('dialog');
  await emailDialog.getByLabel('Email address').fill('qa@example.invalid');
  await emailDialog.getByRole('button', { name: 'Email me a sign-in link' }).click();
  await expect.poll(() => page.evaluate(() => Boolean((window as Window & { __dualstateEmailRequest?: unknown }).__dualstateEmailRequest))).toBe(true);
  const emailRequest = await page.evaluate(() => (window as Window & { __dualstateEmailRequest?: { url: string; method: string; body: string } }).__dualstateEmailRequest);
  expect(emailRequest?.method).toBe('POST');
  expect(new URL(emailRequest!.url).pathname).toBe('/auth/v1/otp');
  expect(JSON.parse(emailRequest!.body).email).toBe('qa@example.invalid');
  await expect(emailDialog.getByRole('status')).toContainText('Check your inbox for a sign-in link');
  await page.screenshot({ path: testInfo.outputPath('email-link-sent-mobile.png') });
});
