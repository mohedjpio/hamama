import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

const API = 'http://localhost:3001/api/v1';
const API_LOG = '/tmp/pw-api.log';

/** Dev log transport writes emails (with tokens) to the API log; fish them out. */
function tokenFor(email: string, kind: 'reset-password' | 'verify-email'): string {
  const log = readFileSync(API_LOG, 'utf8');
  const lines = log.split('\n').filter((l) => l.includes(`to=${email}`) && l.includes(`${kind}?token=`));
  expect(lines.length).toBeGreaterThan(0);
  const m = lines[lines.length - 1].match(new RegExp(`${kind}\\?token=([a-f0-9]+)`));
  expect(m).not.toBeNull();
  return m![1];
}

test.describe('auth email pages (real browser + real API)', () => {
  test('verify-email confirms a real token and rejects a bad one', async ({ page, request }) => {
    const email = `pw-verify-${Date.now()}@test.com`;
    await request.post(`${API}/auth/register`, { data: { email, password: 'password123', name: 'PW Verify' } });
    const token = tokenFor(email, 'verify-email');

    await page.goto(`/verify-email?token=${token}`);
    await expect(page.locator('p[role=status]')).toContainText('تم تأكيد بريدك');

    await page.goto('/verify-email?token=deadbeef');
    await expect(page.locator('p[role=alert]')).toContainText('غير صالح');
  });

  test('forgot + reset password journey ends in a working login', async ({ page, request }) => {
    const email = `pw-reset-${Date.now()}@test.com`;
    await request.post(`${API}/auth/register`, { data: { email, password: 'password123', name: 'PW Reset' } });

    // forgot-password page: uniform confirmation regardless of account existence
    await page.goto('/forgot-password');
    await page.fill('input[type=email]', email);
    await page.click('button:has-text("أرسل رابط إعادة التعيين")');
    await expect(page.locator('text=وصلك رابط إعادة التعيين')).toBeVisible();

    const token = tokenFor(email, 'reset-password');
    await page.goto(`/reset-password?token=${token}`);
    await page.fill('input[placeholder="كلمة السر الجديدة"]', 'NewPassword1!');
    await page.fill('input[placeholder="تأكيد كلمة السر"]', 'NewPassword1!');
    await page.click('button:has-text("تعيين كلمة السر")');
    await page.waitForURL('**/login**');

    // new password works through the real login form
    await page.fill('input[type=email]', email);
    await page.fill('input[type=password]', 'NewPassword1!');
    await page.click('button:has-text("دخول")');
    await page.waitForURL('**/dashboard');
  });

  test('reset page validates mismatch and bad tokens', async ({ page }) => {
    await page.goto('/reset-password?token=deadbeef');
    await page.fill('input[placeholder="كلمة السر الجديدة"]', 'NewPassword1!');
    await page.fill('input[placeholder="تأكيد كلمة السر"]', 'Different1!');
    await page.click('button:has-text("تعيين كلمة السر")');
    await expect(page.locator('p[role=alert]')).toContainText('غير متطابقتين');

    await page.fill('input[placeholder="تأكيد كلمة السر"]', 'NewPassword1!');
    await page.click('button:has-text("تعيين كلمة السر")');
    await expect(page.locator('p[role=alert]')).toContainText('غير صالح أو منتهي');
  });
});
