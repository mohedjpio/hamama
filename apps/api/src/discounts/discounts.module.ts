import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { DiscountsService } from './discounts.service';
import { DiscountPresetsController, DiscountsReportController } from './discounts.controller';

@Module({
  imports: [PrismaModule],
  controllers: [DiscountPresetsController, DiscountsReportController],
  providers: [DiscountsService],
  exports: [DiscountsService],
})
export class DiscountsModule {}
