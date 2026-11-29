# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: customer-order.spec.ts >> customer ordering (real browser + real API + real DB) >> customer configures items, checks out, owner advances, customer sees status
- Location: e2e/customer-order.spec.ts:60:3

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: getByRole('dialog').getByText('جديد — بانتظار تأكيد المطعم')
Expected: visible
Timeout: 5000ms
Error: element(s) not found

Call log:
  - Expect "toBeVisible" getByRole('dialog').getByText('جديد — بانتظار تأكيد المطعم') with timeout 5000ms
  - waiting for getByRole('dialog').getByText('جديد — بانتظار تأكيد المطعم')

```

```yaml
- banner:
  - heading "مطعم الطلبات 1795978690860" [level=1]
  - paragraph: المنيو
  - group "Language":
    - button "عربي" [pressed]
    - button "English"
    - button "Français"
- navigation "menu categories":
  - link "أطباق":
    - /url: "#cat-f10c1731-09c2-48cf-97e9-9600d412ff7c"
  - link "مشروبات":
    - /url: "#cat-5bd71b2a-7404-462a-8460-5f5944af50cb"
- heading "أطباق" [level=2]
- article:
  - heading "برجر" [level=3]
  - strong: ‏٦٠ ج.م.‏
  - button "add to cart": ＋
- article:
  - img "بيتزا"
  - heading "بيتزا" [level=3]
  - strong: ‏٨٥ ج.م.‏
  - button "customize and add": ＋・
  - list:
    - listitem: وسط ‏٨٥ ج.م.‏
    - listitem: كبير ‏١٢٠ ج.م.‏
  - text: "إضافات: جبنة زيادة"
- heading "مشروبات" [level=2]
- article:
  - heading "شاي" [level=3]
  - strong: ‏١٥ ج.م.‏
  - button "add to cart": ＋
- contentinfo: Powered by MenuSaaS
- alert
- dialog:
  - heading "تم استلام طلبك" [level=3]
  - button "close": ✕
  - paragraph: المطعم استلم طلبك ورقمه
  - paragraph: "#1"
  - paragraph: ‏٣٤٠ ج.م.‏
  - paragraph: هتلاقي رقم طلبك فوق — اضغط عليه أي وقت لمتابعة حالته.
  - list "متابعة الطلب":
    - listitem: اتبعت — بانتظار تأكيد المطعم
    - listitem: المطعم أكّد طلبك
    - listitem: طلبك بيتحضّر
    - listitem: طلبك جاهز
    - listitem: طلبك في الطريق إليك
    - listitem: تم التسليم
  - button "تحديث الحالة"
```

# Test source

```ts
  27  |     const pizza = await (await request.post(`${API}/restaurants/${restaurantId}/categories/${cat.id}/products`, {
  28  |       headers, data: { name: 'بيتزا', basePrice: 85 },
  29  |     })).json();
  30  |     await request.post(`${API}/restaurants/${restaurantId}/products/${pizza.id}/variants`, { headers, data: { name: 'وسط', price: 85 } });
  31  |     await request.post(`${API}/restaurants/${restaurantId}/products/${pizza.id}/variants`, { headers, data: { name: 'كبير', price: 120 } });
  32  |     const group = await (await request.post(`${API}/restaurants/${restaurantId}/modifier-groups`, {
  33  |       headers, data: { name: 'إضافات', minSelections: 0, maxSelections: 2 },
  34  |     })).json();
  35  |     await request.post(`${API}/restaurants/${restaurantId}/modifier-groups/${group.id}/options`, {
  36  |       headers, data: { name: 'جبنة زيادة', priceAdjustment: 20 },
  37  |     });
  38  |     await request.post(`${API}/restaurants/${restaurantId}/products/${pizza.id}/modifier-groups`, {
  39  |       headers, data: { groupId: group.id },
  40  |     });
  41  |     await request.post(`${API}/restaurants/${restaurantId}/products/${pizza.id}/images`, {
  42  |       headers, data: { url: '/uploads/e2e-pizza.png', altText: 'بيتزا' },
  43  |     });
  44  |     const drinks = await (await request.post(`${API}/restaurants/${restaurantId}/menus/${menu.id}/categories`, { headers, data: { name: 'مشروبات' } })).json();
  45  |     await request.post(`${API}/restaurants/${restaurantId}/categories/${drinks.id}/products`, {
  46  |       headers, data: { name: 'شاي', basePrice: 15 },
  47  |     });
  48  |     const pub = await request.post(`${API}/restaurants/${restaurantId}/menus/${menu.id}/publish`, { headers });
  49  |     expect(pub.ok()).toBe(true);
  50  |   });
  51  | 
  52  |   async function login(page: Page) {
  53  |     await page.goto('/login');
  54  |     await page.fill('input[type=email]', email);
  55  |     await page.fill('input[type=password]', 'password123');
  56  |     await page.click('button:has-text("دخول")');
  57  |     await page.waitForURL(/dashboard/, { timeout: 15000 });
  58  |   }
  59  | 
  60  |   test('customer configures items, checks out, owner advances, customer sees status', async ({ page }) => {
  61  |     await page.goto(`/m/${slug}`);
  62  | 
  63  |     // liquid category nav: glow blob sits behind the active chip, first category active
  64  |     await expect(page.locator('.menu-cat-nav .ob-liquid')).toBeAttached();
  65  |     await expect(page.locator('.menu-cat-chip.ob-liquid-on')).toHaveText('أطباق');
  66  |     // tapping a chip moves the blob to it
  67  |     await page.locator('.menu-cat-chip', { hasText: 'مشروبات' }).click();
  68  |     await expect(page.locator('.menu-cat-chip.ob-liquid-on')).toHaveText('مشروبات');
  69  |     await page.locator('.menu-cat-chip', { hasText: 'أطباق' }).click();
  70  | 
  71  |     // plain item: one tap adds it and opens the cart
  72  |     const plainAdd = page.locator('article', { hasText: 'برجر' }).first().locator('button[aria-label="add to cart"]');
  73  |     await plainAdd.click();
  74  |     // fly-to-cart: a glowing dot arcs from the button toward the cart bar
  75  |     await expect(page.locator('.ob-fly-dot')).toBeAttached();
  76  |     await expect(page.getByRole('dialog').getByText('برجر')).toBeVisible();
  77  |     await page.keyboard.press('Escape');
  78  |     await page.locator('div[role=dialog]').click({ position: { x: 10, y: 10 } }); // backdrop closes
  79  | 
  80  |     // configurable item: variant + modifier + qty 2
  81  |     await page.locator('article', { hasText: 'بيتزا' }).first().locator('button[aria-label="customize and add"]').click();
  82  |     const modal = page.getByRole('dialog');
  83  |     // product-morph entrance: backdrop fade, sheet spring-up, sections stagger in
  84  |     await expect(modal).toHaveClass(/ob-backdrop/);
  85  |     await expect(modal.locator('.ob-sheet')).toBeAttached();
  86  |     await expect(modal.locator('.ob-rise').first()).toBeAttached();
  87  |     // hero: dish sits in a glow whose tint follows the selected variant
  88  |     await expect(modal.locator('.ob-hero img')).toBeAttached();
  89  |     const tintBefore = await modal.locator('.ob-glow').evaluate((el) => (el as HTMLElement).style.background);
  90  |     await modal.getByText('كبير').click();
  91  |     const tintAfter = await modal.locator('.ob-glow').evaluate((el) => (el as HTMLElement).style.background);
  92  |     expect(tintAfter).not.toBe(tintBefore);
  93  |     await modal.getByText('جبنة زيادة').click();
  94  |     // live unit price on the confirm button: 120 + 20 = 140 exactly,
  95  |     // digits in their own chip, currency smaller and apart (no ١٤٠٠ misread)
  96  |     const confirmBtn = modal.locator('button', { hasText: 'أضف للطلب' });
  97  |     await expect(confirmBtn).toContainText('١٤٠ ج.م.');
  98  |     await expect(confirmBtn.locator('.ob-price-chip strong')).toHaveText('١٤٠');
  99  |     await expect(confirmBtn.locator('.ob-price-chip small')).toHaveText('ج.م.');
  100 |     // price chip sits in the pop wrapper that reacts when the selection changes
  101 |     await expect(confirmBtn.locator('.ob-price-pop .ob-price-chip')).toBeAttached();
  102 |     await modal.locator('button', { hasText: '+' }).last().click(); // qty stepper up
  103 |     await expect(confirmBtn).toContainText('٢٨٠ ج.م.');
  104 |     // tap morphs the button (label folds out, check pops in), then adds
  105 |     await confirmBtn.click();
  106 |     await expect(confirmBtn).toHaveClass(/ob-added/);
  107 | 
  108 |     // cart: 3 items, total 60 + 2*(120+20) = 340
  109 |     const drawer = page.getByRole('dialog');
  110 |     await expect(drawer.getByText('٣٤٠', { exact: false }).first()).toBeVisible();
  111 |     await drawer.locator('button', { hasText: 'إتمام الطلب' }).click();
  112 | 
  113 |     // validation: a bad phone is rejected before any request
  114 |     await drawer.locator('input').first().fill('أحمد زبون');
  115 |     await drawer.locator('input[dir=ltr]').fill('12');
  116 |     await drawer.locator('textarea').first().fill('١٥ شارع التحرير، الدقي');
  117 |     await drawer.locator('button', { hasText: 'أكّد الطلب' }).click();
  118 |     await expect(drawer.getByText('اكتب رقم موبايل صحيح')).toBeVisible();
  119 | 
  120 |     await drawer.locator('input[dir=ltr]').fill('01012345678');
  121 |     await drawer.locator('textarea').nth(1).fill('الدور التالت، جرس مكسور');
  122 |     await drawer.locator('button', { hasText: 'أكّد الطلب' }).click();
  123 | 
  124 |     // confirmation with order number and live status
  125 |     await expect(drawer.getByText('تم استلام طلبك')).toBeVisible({ timeout: 10000 });
  126 |     await expect(drawer.getByText('#1')).toBeVisible();
> 127 |     await expect(drawer.getByText('جديد — بانتظار تأكيد المطعم')).toBeVisible();
      |                                                                   ^ Error: expect(locator).toBeVisible() failed
  128 | 
  129 |     // owner side: the order shows with every detail
  130 |     await login(page);
  131 |     await page.goto(`/dashboard/restaurants/${restaurantId}/orders`);
  132 |     const card = page.locator('article', { hasText: '#1' });
  133 |     await expect(card).toBeVisible({ timeout: 10000 });
  134 |     await expect(card.getByText('أحمد زبون')).toBeVisible();
  135 |     await expect(card.getByText('01012345678')).toBeVisible();
  136 |     await expect(card.getByText('١٥ شارع التحرير، الدقي')).toBeVisible();
  137 |     await expect(card.getByText('الدور التالت، جرس مكسور')).toBeVisible();
  138 |     await expect(card.getByText('2× بيتزا · كبير')).toBeVisible();
  139 |     await expect(card.getByText('جبنة زيادة')).toBeVisible();
  140 |     await expect(card.getByText('٣٤٠')).toBeVisible();
  141 | 
  142 |     // advance: confirm, then prepare
  143 |     await card.locator('button', { hasText: 'تأكيد' }).click();
  144 |     await expect(page.locator('article', { hasText: '#1' }).getByText('مؤكد').first()).toBeVisible({ timeout: 10000 });
  145 | 
  146 |     // customer sees the new status (persistent chip)
  147 |     await page.goto(`/m/${slug}`);
  148 |     await page.locator('button', { hasText: '#1' }).click();
  149 |     await expect(page.getByText('المطعم أكّد طلبك')).toBeVisible({ timeout: 10000 });
  150 |   });
  151 | 
  152 |   test('a required modifier group blocks the item until chosen', async ({ request, page }) => {
  153 |     // add a product with a required group to the same menu
  154 |     const loginRes = await (await request.post(`${API}/auth/login`, { data: { email, password: 'password123' } })).json();
  155 |     const headers = { authorization: `Bearer ${loginRes.accessToken}` };
  156 |     const menu = await (await request.get(`${API}/restaurants/${restaurantId}/menus`, { headers })).json();
  157 |     const detail = await (await request.get(`${API}/restaurants/${restaurantId}/menus/${menu[0].id}`, { headers })).json();
  158 |     const catId = detail.categories[0].id;
  159 |     const wings = await (await request.post(`${API}/restaurants/${restaurantId}/categories/${catId}/products`, {
  160 |       headers, data: { name: 'وينجز', basePrice: 90 },
  161 |     })).json();
  162 |     const sauces = await (await request.post(`${API}/restaurants/${restaurantId}/modifier-groups`, {
  163 |       headers, data: { name: 'صوص', minSelections: 1, maxSelections: 1 },
  164 |     })).json();
  165 |     await request.post(`${API}/restaurants/${restaurantId}/modifier-groups/${sauces.id}/options`, {
  166 |       headers, data: { name: 'ثوم', priceAdjustment: 0 },
  167 |     });
  168 |     await request.post(`${API}/restaurants/${restaurantId}/products/${wings.id}/modifier-groups`, {
  169 |       headers, data: { groupId: sauces.id },
  170 |     });
  171 | 
  172 |     await page.goto(`/m/${slug}`);
  173 |     await page.locator('article', { hasText: 'وينجز' }).first().locator('button[aria-label="customize and add"]').click();
  174 |     const modal = page.getByRole('dialog');
  175 |     await modal.locator('button', { hasText: 'أضف للطلب' }).click();
  176 |     await expect(modal.getByRole('alert')).toContainText('مطلوب');
  177 |     await modal.getByText('ثوم').click();
  178 |     await modal.locator('button', { hasText: 'أضف للطلب' }).click();
  179 |     await expect(page.getByRole('dialog').getByText('وينجز')).toBeVisible();
  180 |   });
  181 | });
  182 | 
```