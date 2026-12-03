import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main(): Promise<void> {
  await prisma.plan.upsert({
    where: { code: 'starter' },
    update: {},
    create: {
      code: 'starter',
      name: 'Starter',
      monthlyPrice: 199,
      annualPrice: 1990,
      currency: 'EGP',
      maxProducts: 50,
      maxMenus: 1,
      maxTeamMembers: 0,
      staffAccounts: false,
      maxCouriers: 0,
      maxStorageMb: 200,
      analyticsEnabled: false,
      advancedCustomization: false,
    },
  });
  await prisma.plan.upsert({
    where: { code: 'pro' },
    update: {},
    create: {
      code: 'pro',
      name: 'Pro',
      monthlyPrice: 499,
      annualPrice: 4990,
      currency: 'EGP',
      maxProducts: null,
      maxMenus: 5,
      maxTeamMembers: 3,
      staffAccounts: true,
      maxCouriers: 5,
      maxStorageMb: 2048,
      analyticsEnabled: true,
      advancedCustomization: true,
    },
  });
  console.log('seeded plans: starter, pro');
}

main().finally(() => prisma.$disconnect());
