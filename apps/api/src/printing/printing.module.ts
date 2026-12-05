import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { PrintAgentController, PrintAgentGuard, PrintingController } from './printing.controller';
import { PrintEvents } from './print-events';
import { PrintingService } from './printing.service';

@Module({
  imports: [PrismaModule],
  controllers: [PrintingController, PrintAgentController],
  providers: [PrintingService, PrintEvents, PrintAgentGuard],
  exports: [PrintingService],
})
export class PrintingModule {}
