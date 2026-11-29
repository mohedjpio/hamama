import * as http from 'http';
import { AddressInfo } from 'net';
import { TestApp, cleanAll, createRestaurant, createTestApp, registerAndLogin } from './app.helper';

/**
 * Live order push: GET /restaurants/:id/orders/stream (SSE). Verifies auth
 * rejection and that a customer order committed over HTTP lands on the
 * owner's stream as `event: new-order` with the order payload.
 */
describe('Orders live stream (SSE e2e)', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createTestApp();
    await t.app.listen(0);
  });
  afterAll(async () => { await t.app.close(); });
  beforeEach(async () => { await cleanAll(t); });

  it('rejects anonymous and pushes new-order to the owner stream', async () => {
    const owner = await registerAndLogin(t.http, 'stream-owner@x.com', 'Owner');
    const rest = await createRestaurant(t.http, owner.accessToken, 'Stream Bistro');
    const menu = await t.prisma.menu.create({
      data: { restaurantId: rest.id, name: 'Main', status: 'PUBLISHED' },
    });
    const cat = await t.prisma.category.create({
      data: { restaurantId: rest.id, menuId: menu.id, name: 'Mains' },
    });
    const product = await t.prisma.product.create({
      data: { restaurantId: rest.id, categoryId: cat.id, name: 'Fries', basePrice: 50 },
    });

    const port = (t.app.getHttpServer().address() as AddressInfo).port;
    const streamPath = `/api/v1/restaurants/${rest.id}/orders/stream`;

    const anonStatus = await new Promise<number>((resolve, reject) => {
      const req = http.get({ port, path: streamPath }, (res) => {
        resolve(res.statusCode ?? 0);
        res.destroy();
      });
      req.on('error', reject);
    });
    expect(anonStatus).toBe(401);

    const eventP = new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('no new-order event within 8s')), 8000);
      const req = http.get(
        { port, path: streamPath, headers: { authorization: `Bearer ${owner.accessToken}` } },
        (res) => {
          expect(res.headers['content-type']).toContain('text/event-stream');
          let buf = '';
          res.setEncoding('utf8');
          res.on('data', (chunk: string) => {
            buf += chunk;
            if (buf.includes('event: new-order')) {
              clearTimeout(timer);
              resolve(buf);
              req.destroy();
            }
          });
        },
      );
      req.on('error', (e) => { clearTimeout(timer); reject(e); });
    });
    await new Promise((r) => setTimeout(r, 300)); // let the stream subscribe

    await t.http.post(`/api/v1/public/menus/${rest.slug}/orders`).send({
      type: 'PICKUP', customerName: 'Stream Test', customerPhone: '01011112222',
      items: [{ productId: product.id, quantity: 2 }],
    }).expect(201);

    const raw = await eventP;
    expect(raw).toContain('"orderNumber":1');
    expect(raw).toContain('"total":"100"');
    expect(raw).toContain('Stream Test');
  }, 20000);
});
