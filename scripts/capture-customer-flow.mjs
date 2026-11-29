// Customer-flow video capture: public menu on mobile, browse, search,
// add variant item + simple item, cart, checkout, place order, tracking.
import { chromium } from 'playwright';

const BASE = process.env.BASE_URL || 'http://localhost:3100';
const SLUG = process.env.SLUG || 'mtam-alnyl';
const OUT = '/tmp/custvid';
const SHOTS = '/downloads';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function slowScroll(page, times, delta) {
  for (let i = 0; i < times; i++) {
    await page.evaluate((d) => window.scrollBy({ top: d, behavior: 'smooth' }), delta);
    await sleep(450);
  }
}

const run = async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    locale: 'ar-EG',
    recordVideo: { dir: OUT, size: { width: 390, height: 844 } },
  });
  const page = await context.newPage();
  const shot = async (name) => page.screenshot({ path: `${SHOTS}/${name}` });

  // 1. Open the public menu
  await page.goto(`${BASE}/m/${SLUG}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('input[type="search"]', { timeout: 20000 });
  await sleep(3000);
  await shot('cust-1-hero.png');

  // 2. Browse: scroll through categories
  await slowScroll(page, 6, 500);
  await sleep(800);
  await shot('cust-2-browse.png');
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' }));
  await sleep(1200);

  // 3. Search for pizza
  const search = page.locator('input[type="search"]');
  await search.click();
  await search.pressSequentially('بيتزا', { delay: 140 });
  await sleep(1400);
  await shot('cust-3-search.png');

  // 4. Open the variant product (only pizza visible under the filter)
  await page.locator('button[aria-label="customize and add"]').first().click();
  await sleep(1200);
  // pick the second variant
  const variants = page.locator('input[name="variant"]');
  const vCount = await variants.count();
  if (vCount > 1) {
    await variants.nth(1).click({ force: true });
    await sleep(700);
  }
  // check the first modifier option if any
  const mods = page.locator('input[type="checkbox"]');
  if ((await mods.count()) > 0) {
    await mods.first().click({ force: true });
    await sleep(600);
  }
  // qty -> 2
  await page.locator('button', { hasText: '+' }).last().click();
  await sleep(500);
  await shot('cust-4-configure.png');
  // add to cart (fly-to-cart animation)
  await page.locator('button', { hasText: 'أضف للطلب' }).last().click();
  await sleep(1600);
  await shot('cust-5-added.png');
  // close auto-opened cart drawer
  const drawerClose = page.locator('button[aria-label="close"]').first();
  if (await drawerClose.isVisible().catch(() => false)) {
    await drawerClose.click();
    await sleep(700);
  }

  // 5. Search + quick-add a simple item (hummus)
  await search.click();
  await search.fill('');
  await search.pressSequentially('حمص', { delay: 140 });
  await sleep(1200);
  await page.locator('button[aria-label="add to cart"]').first().click();
  await sleep(1500);
  const dc2 = page.locator('button[aria-label="close"]').first();
  if (await dc2.isVisible().catch(() => false)) {
    await dc2.click();
    await sleep(600);
  }
  await search.fill('');
  await sleep(600);

  // 6. Open cart (skip if the drawer is already open from the last add)
  const checkoutBtn = page.locator('button', { hasText: 'إتمام الطلب' });
  if (!(await checkoutBtn.isVisible().catch(() => false))) {
    await page.locator('button.menu-cart-btn').dispatchEvent('click');
    await sleep(1300);
  }
  await shot('cust-6-cart.png');

  // 7. Checkout
  await page.locator('button', { hasText: 'إتمام الطلب' }).click();
  await sleep(1100);
  await page.locator('button', { hasText: 'استلام من الفرع' }).click();
  await sleep(700);
  await page.locator('label:has-text("الاسم") input').pressSequentially('كريم مصطفى', { delay: 90 });
  await sleep(400);
  await page.locator('label:has-text("رقم الموبايل") input').pressSequentially('01001234567', { delay: 90 });
  await sleep(400);
  const notes = page.locator('label:has-text("ملاحظات") textarea');
  if (await notes.count()) await notes.pressSequentially('من غير بصل', { delay: 80 });
  await sleep(800);
  await shot('cust-7-checkout.png');
  await page.locator('button', { hasText: 'أكّد الطلب' }).click();
  await page.waitForSelector('text=تم استلام طلبك', { timeout: 20000 });
  await sleep(1800);
  await shot('cust-8-placed.png');

  // 8. Tracking: scroll inside drawer to the status timeline and refresh once
  const refreshBtn = page.locator('button', { hasText: 'تحديث' });
  if (await refreshBtn.count()) {
    await refreshBtn.first().scrollIntoViewIfNeeded().catch(() => {});
    await sleep(700);
    await refreshBtn.first().click().catch(() => {});
    await sleep(1200);
  }
  await shot('cust-9-tracking.png');
  await sleep(800);

  await context.close(); // flushes video
  await browser.close();
  console.log('CAPTURE_DONE');
};

run().catch((e) => { console.error(e); process.exit(1); });
