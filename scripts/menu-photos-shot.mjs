import { chromium } from 'playwright';
const browser = await chromium.launch();
const page = await (await browser.newContext({ viewport: { width: 430, height: 932 } })).newPage();
await page.goto('http://localhost:3100/m/mtam-alnyl', { waitUntil: 'networkidle' });
await page.waitForTimeout(1200);
await page.screenshot({ path: '/downloads/b5a-menu-photos-fixed.png', fullPage: false });
// count broken images
const broken = await page.evaluate(() => Array.from(document.querySelectorAll('img')).filter((i) => i.complete && i.naturalWidth === 0).length);
console.log('broken images:', broken);
await browser.close();
