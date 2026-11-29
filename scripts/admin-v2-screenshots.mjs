import { chromium } from 'playwright';
import { createHmac } from 'node:crypto';
const B32='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function dec(s){let b=0,v=0,o=[];for(const c of s){const i=B32.indexOf(c);v=(v<<5)|i;b+=5;if(b>=8){o.push((v>>>(b-8))&255);b-=8;}}return Buffer.from(o);}
function code(sec){const c=Math.floor(Date.now()/30000);const buf=Buffer.alloc(8);buf.writeBigUInt64BE(BigInt(c));const d=createHmac('sha1',dec(sec)).update(buf).digest();const off=d[d.length-1]&15;return String((d.readUInt32BE(off)&0x7fffffff)%1e6).padStart(6,'0');}

const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1280, height: 940 } });
await ctx.addCookies([{ name: 'menusaas_locale', value: 'ar', url: 'http://localhost:3100' }]);
const p = await ctx.newPage();
await p.goto('http://localhost:3100/login');
await p.fill('input[type=email]', 'admin-demo@menusaas.dev');
await p.fill('input[type=password]', 'password123');
await p.click('button:has-text("دخول")');
await p.waitForURL('**/dashboard');
await p.goto('http://localhost:3100/admin');
await p.waitForTimeout(2200);
await p.screenshot({ path: '/downloads/admin-v2-01-top.png' });
await p.evaluate(() => window.scrollTo(0, document.body.scrollHeight * 0.45));
await p.waitForTimeout(600);
await p.screenshot({ path: '/downloads/admin-v2-02-analytics.png' });
await p.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
await p.waitForTimeout(600);
await p.screenshot({ path: '/downloads/admin-v2-03-admins-2fa.png' });

// 2FA setup visual
await p.locator('button', { hasText: 'تفعيل التحقق بخطوتين' }).click();
await p.waitForTimeout(1000);
await p.screenshot({ path: '/downloads/admin-v2-04-2fa-setup.png' });

// enable it for real, then capture the login 2FA step
const secret = (await p.locator('code').innerText()).trim();
await p.locator('input[aria-label="2FA code"]').fill(code(secret));
await p.locator('button', { hasText: 'تأكيد وتفعيل' }).click();
await p.waitForTimeout(1500);
await p.screenshot({ path: '/downloads/admin-v2-05-2fa-on.png' });

await p.evaluate(() => localStorage.clear());
await p.goto('http://localhost:3100/login');
await p.fill('input[type=email]', 'admin-demo@menusaas.dev');
await p.fill('input[type=password]', 'password123');
await p.click('button:has-text("دخول")');
await p.waitForTimeout(1200);
await p.screenshot({ path: '/downloads/admin-v2-06-login-2fa.png' });
// finish login with the code so the account stays usable
await p.locator('input[aria-label="2FA code"]').fill(code(secret));
await p.click('button:has-text("تأكيد الدخول")');
await p.waitForURL('**/dashboard');
console.log('2FA login ok, secret saved to /tmp/admin-2fa-secret.txt');
import fs from 'fs'; fs.writeFileSync('/tmp/admin-2fa-secret.txt', secret);

// suspend demo restaurant, capture customer-facing not-found, restore
await p.goto('http://localhost:3100/admin');
await p.waitForTimeout(2000);
const row = p.locator('tr', { hasText: 'مطعم النيل' });
await row.locator('button', { hasText: 'إيقاف' }).click();
await p.waitForTimeout(1500);
await p.goto('http://localhost:3100/m/mtam-alnyl');
await p.waitForTimeout(1200);
await p.screenshot({ path: '/downloads/admin-v2-07-menu-offline.png' });
await p.goto('http://localhost:3100/admin');
await p.waitForTimeout(2000);
await p.locator('tr', { hasText: 'مطعم النيل' }).locator('button', { hasText: 'رفع الإيقاف' }).click();
await p.waitForTimeout(1500);
const restored = await p.request.get('http://localhost:3100/m/mtam-alnyl');
console.log('menu restored status:', restored.status());
await b.close();
