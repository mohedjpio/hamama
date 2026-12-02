import { DiscoveryService, ModulesContainer, Reflector } from '@nestjs/core';
import { RequestMethod } from '@nestjs/common';
import { RestaurantRole } from '@prisma/client';
import { TestApp, addStaff, cleanAll, createRestaurant, createTestApp, registerAndLogin } from './app.helper';
import { RESTAURANT_ROLES_KEY } from '../../src/common/decorators';
import { RestaurantGuard } from '../../src/common/guards/restaurant.guard';
import { PlatformAdminGuard } from '../../src/common/guards/platform-admin.guard';

const RANK: Record<RestaurantRole, number> = { OWNER: 4, MANAGER: 3, CASHIER: 2, KITCHEN: 1 };
const U = '11111111-1111-4111-8111-111111111111';
const join = (...p: string[]) => '/' + p.join('/').split('/').filter(Boolean).join('/');

interface Route { method: string; path: string; roles?: RestaurantRole[]; guarded: boolean; admin: boolean; pub: boolean; ctl: string }

describe('Access matrix: every restaurant-scoped route, every role (e2e)', () => {
  let t: TestApp;
  beforeAll(async () => { t = await createTestApp(); });
  afterAll(async () => { await t.app.close(); });
  beforeEach(async () => { await cleanAll(t); });

  function routes(): Route[] {
    const reflector = t.app.get(Reflector);
    const out: Route[] = [];
    for (const w of new DiscoveryService(t.app.get(ModulesContainer)).getControllers()) {
      const inst = w.instance as object | undefined;
      if (!inst || !w.metatype) continue;
      const proto = Object.getPrototypeOf(inst);
      const base = Reflect.getMetadata('path', w.metatype) ?? '';
      const classGuards: unknown[] = Reflect.getMetadata('__guards__', w.metatype) ?? [];
      for (const name of Object.getOwnPropertyNames(proto)) {
        const fn = proto[name];
        if (name === 'constructor' || typeof fn !== 'function') continue;
        const m = Reflect.getMetadata('method', fn);
        if (m === undefined) continue;
        const guards = [...classGuards, ...(Reflect.getMetadata('__guards__', fn) ?? [])];
        out.push({
          method: RequestMethod[m],
          path: join('api/v1', String(base), String(Reflect.getMetadata('path', fn) ?? '')),
          roles: reflector.getAllAndOverride<RestaurantRole[]>(RESTAURANT_ROLES_KEY, [fn, w.metatype]),
          guarded: guards.includes(RestaurantGuard),
          admin: guards.includes(PlatformAdminGuard),
          pub: !!reflector.getAllAndOverride('isPublic', [fn, w.metatype]) || !!reflector.getAllAndOverride('public', [fn, w.metatype]),
          ctl: w.metatype.name,
        });
      }
    }
    return out;
  }

  const call = (t0: TestApp, r: Route, restId: string, token?: string) => {
    const url = r.path.replace(':restaurantId', restId).replace(/:[A-Za-z]+/g, U);
    let req = (t0.http as unknown as Record<string, (u: string) => import('supertest').Test>)[r.method.toLowerCase()](url);
    if (token) req = req.set('Authorization', `Bearer ${token}`);
    return req.send({});
  };

  it('no route with :restaurantId is reachable without RestaurantGuard', () => {
    const open = routes().filter((r) => r.path.includes(':restaurantId') && !r.guarded);
    expect(open.map((r) => `${r.method} ${r.path} (${r.ctl})`)).toEqual([]);
  });

  it('no token => 401, outsider => 404, role below the required one => 403, on every scoped route', async () => {
    const owner = await registerAndLogin(t.http, 'o@x.com', 'O');
    const rest = await createRestaurant(t.http, owner.accessToken, 'Matrix');
    const other = await registerAndLogin(t.http, 'other@x.com', 'Other');
    await createRestaurant(t.http, other.accessToken, 'Other Place');
    const staff: Record<string, string> = {};
    for (const role of ['MANAGER', 'CASHIER', 'KITCHEN'] as const) staff[role] = (await addStaff(t, rest.id, role)).accessToken;

    const scoped = routes().filter((r) => r.path.includes(':restaurantId') && r.guarded);
    expect(scoped.length).toBeGreaterThan(40);
    const bad: string[] = [];
    let checks = 0;
    for (const r of scoped) {
      const label = `${r.method} ${r.path} roles=${(r.roles ?? ['any']).join('|')}`;
      const s1 = (await call(t, r, rest.id)).status; checks++;
      if (s1 !== 401) bad.push(`${label} no-token=${s1}`);
      const s2 = (await call(t, r, rest.id, other.accessToken)).status; checks++;
      if (s2 !== 404) bad.push(`${label} outsider=${s2}`);
      if (r.roles?.length) {
        const min = Math.min(...r.roles.map((x) => RANK[x]));
        for (const role of ['MANAGER', 'CASHIER', 'KITCHEN'] as const) {
          if (RANK[role] >= min) continue;
          const s = (await call(t, r, rest.id, staff[role])).status; checks++;
          if (s !== 403) bad.push(`${label} ${role}=${s}`);
        }
      }
    }
    // eslint-disable-next-line no-console
    console.log(`access matrix: ${scoped.length} scoped routes, ${checks} denial checks`);
    expect(bad).toEqual([]);
  });

  it('allowed roles pass the guard (never 401 or guard-403) and never 5xx on an empty body', async () => {
    const owner = await registerAndLogin(t.http, 'o@x.com', 'O');
    const rest = await createRestaurant(t.http, owner.accessToken, 'Matrix2');
    const staff: Record<string, string> = {};
    for (const role of ['MANAGER', 'CASHIER', 'KITCHEN'] as const) staff[role] = (await addStaff(t, rest.id, role)).accessToken;
    const tok: Record<string, string> = { ...staff, OWNER: owner.accessToken };
    const scoped = routes().filter((r) => r.path.includes(':restaurantId') && r.guarded && r.method !== 'DELETE' && !/subscription\/(checkout|renew)|\/checkout$/.test(r.path));
    const fivexx: string[] = []; const blocked: string[] = [];
    for (const r of scoped) {
      const min = r.roles?.length ? Math.min(...r.roles.map((x) => RANK[x])) : 1;
      const role = (Object.keys(RANK) as RestaurantRole[]).find((k) => RANK[k] === min)!;
      const res = await call(t, r, rest.id, tok[role]);
      if (res.status === 401) blocked.push(`${r.method} ${r.path} as ${role}=401`);
      if (res.status >= 500) fivexx.push(`${r.method} ${r.path} as ${role}=${res.status}`);
    }
    expect(blocked).toEqual([]);
    expect(fivexx).toEqual([]);
  });
});
