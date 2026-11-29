import { Global, Module } from '@nestjs/common';
import { AdminPrismaService } from './admin-prisma.service';
import { PrismaService } from './prisma.service';

@Global()
@Module({
  providers: [PrismaService, AdminPrismaService],
  exports: [PrismaService, AdminPrismaService],
})
export class PrismaModule {}
