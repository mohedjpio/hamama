// Capture the options editor on the demo product (variants+options already seeded).
import { chromium } from 'playwright';
const EMAIL = process.env.EMAIL, RID = process.env.RID;
const b = await chromium.launch(); const page = await b.newPage({ viewport: { width: 1280, height: 900 } });
await page.goto('http://localhost:3100/login');
await page.fill('input[type=email]', EMAIL); await page.fill('input[type=password]', 'password123');
await page.click('button:has-text("دخول")'); await page.waitForURL(/dashboard/, { timeout: 15000 });
await page.goto(`http://localhost:3100/dashboard/restaurants/${RID}`);
await page.locator('button', { hasText: 'الأحجام والإضافات' }).first().click();
await page.waitForTimeout(1200);
await page.locator('text=الأحجام').last().scrollIntoViewIfNeeded();
await page.waitForTimeout(400);
await page.screenshot({ path: '/downloads/audit-3-options-editor.png', fullPage: false });
await b.close(); console.log('shot saved');
