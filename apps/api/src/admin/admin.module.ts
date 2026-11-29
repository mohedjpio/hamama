import { Module } from '@nestjs/common';
import { AdminPrismaService } from '../prisma/admin-prisma.service';
import { PrismaModule } from '../prisma/prisma.module';
import { PrismaService } from '../prisma/prisma.service';
import { AdminService } from './admin.service';
import { AdminController } from './admin.controller';
import { PlatformAdminGuard } from '../common/guards/platform-admin.guard';

@Module({
  imports: [PrismaModule],
  providers: [
    AdminService,
    PlatformAdminGuard,
    // Superadmin console is cross-tenant by definition (guarded by
    // PlatformAdminGuard), so its PrismaService resolves to the bypass client.
    { provide: PrismaService, useExisting: AdminPrismaService },
  ],
  controllers: [AdminController],
})
export class AdminModule {}
