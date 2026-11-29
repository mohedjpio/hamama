import { chromium } from 'playwright';
const EMAIL = process.env.DEMO_EMAIL, RID = process.env.DEMO_RID;
const b = await chromium.launch();
const page = await (await b.newContext({ viewport: { width: 1280, height: 900 }, locale: 'ar-EG' })).newPage();
const events = [];
page.on('request', (r) => { if (r.url().includes('/events')) events.push(r.postData()); });
// 1. open the public menu -> should fire a 'view' event
await page.goto('http://localhost:3100/m/mtam-alnyl');
await page.waitForSelector('.ob-slider-track', { timeout: 15000 });
await page.waitForTimeout(1500);
// scroll so a category_view fires
await page.mouse.wheel(0, 800);
await page.waitForTimeout(1000);
// tap an add button -> product_view
await page.locator('.ob-slider-track [aria-hidden="false"] button.ob-btn').first().click();
await page.waitForTimeout(1200);
await page.keyboard.press('Escape');
console.log('EVENTS:', JSON.stringify(events));
// 2. login -> builder -> open options editor on a product
await page.goto('http://localhost:3100/login');
await page.fill('input[type=email]', EMAIL);
await page.fill('input[type=password]', 'password123');
await page.click('button:has-text("دخول")');
await page.waitForURL(/dashboard/, { timeout: 15000 });
await page.goto(`http://localhost:3100/dashboard/restaurants/${RID}`);
await page.waitForSelector('text=الأحجام والإضافات', { timeout: 15000 });
await page.locator('button:has-text("الأحجام والإضافات")').first().click();
await page.waitForTimeout(600);
await page.screenshot({ path: '/downloads/audit-1-options-editor.png' });
// add a variant
await page.getByLabel('اسم الحجم').fill('عائلي');
await page.getByLabel('السعر').first().fill('220');
await page.click('button:has-text("أضف حجم")');
await page.waitForTimeout(1200);
// create + attach a group
await page.getByLabel('مجموعة إضافات جديدة').fill('إضافات البيلدر');
await page.click('button:has-text("أنشئ وأرفق")');
await page.waitForTimeout(1200);
await page.screenshot({ path: '/downloads/audit-2-options-added.png' });
// add an option to the new group
await page.getByLabel('اسم الإضافة').first().fill('جبنة موتزاريلا');
await page.getByLabel('الزيادة').first().fill('25');
await page.locator('form button:has-text("أضف")').first().click();
await page.waitForTimeout(1200);
await page.screenshot({ path: '/downloads/audit-3-option-added.png' });
// 3. analytics page
await page.goto(`http://localhost:3100/dashboard/restaurants/${RID}/analytics`);
await page.waitForTimeout(2000);
await page.screenshot({ path: '/downloads/audit-4-analytics.png' });
await b.close();
console.log('done');
