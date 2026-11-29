// Owner analytics + superadmin platform dashboard screenshots with real demo data.
import { chromium } from 'playwright';
const EMAIL = process.env.EMAIL, RID = process.env.RID;
const b = await chromium.launch(); const page = await b.newPage({ viewport: { width: 1280, height: 1600 } });
await page.goto('http://localhost:3100/login');
await page.fill('input[type=email]', EMAIL); await page.fill('input[type=password]', 'password123');
await page.click('button:has-text("دخول")'); await page.waitForURL(/dashboard/, { timeout: 15000 });
await page.goto(`http://localhost:3100/dashboard/restaurants/${RID}/analytics`);
await page.waitForTimeout(2500);
await page.screenshot({ path: '/downloads/dash-1-owner-analytics.png', fullPage: true });
await page.goto('http://localhost:3100/login');
await page.fill('input[type=email]', 'admin@menusaas.local'); await page.fill('input[type=password]', 'password123');
await page.click('button:has-text("دخول")'); await page.waitForURL(/dashboard|admin/, { timeout: 15000 });
await page.goto('http://localhost:3100/admin');
await page.waitForTimeout(2500);
// scroll to the analytics card
await page.locator('text=التحليلات').last().scrollIntoViewIfNeeded();
await page.waitForTimeout(400);
await page.screenshot({ path: '/downloads/dash-2-admin-platform.png', fullPage: false });
await b.close(); console.log('shots saved');
