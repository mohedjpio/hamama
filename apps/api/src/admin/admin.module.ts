import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { AdminService } from './admin.service';
import { AdminController } from './admin.controller';
import { PlatformAdminGuard } from '../common/guards/platform-admin.guard';

@Module({
  imports: [PrismaModule],
  providers: [AdminService, PlatformAdminGuard],
  controllers: [AdminController],
})
export class AdminModule {}
