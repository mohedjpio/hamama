import { MiddlewareConsumer, Module, NestModule, ValidationPipe } from '@nestjs/common';
import helmet from 'helmet';
import compression from 'compression';
import { ConfigModule } from './config.module';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR, APP_PIPE } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { PrismaModule } from './prisma/prisma.module';
import { AuthModule } from './auth/auth.module';
import { RestaurantsModule } from './restaurants/restaurants.module';
import { HealthModule } from './health/health.module';
import { CacheModule } from './cache/cache.module';
import { MenusModule } from './menus/menus.module';
import { PublicMenuModule } from './public-menu/public-menu.module';
import { DirectoryModule } from './directory/directory.module';
import { MediaModule } from './media/media.module';
import { QrModule } from './qr/qr.module';
import { BillingModule } from './billing/billing.module';
import { RateLimitModule } from './common/rate-limit/rate-limit.module';
import { AnalyticsModule } from './analytics/analytics.module';
import { AdminModule } from './admin/admin.module';
import { OrdersModule } from './orders/orders.module';
import { DiscountsModule } from './discounts/discounts.module';
import { ShiftsModule } from './shifts/shifts.module';
import { PrintingModule } from './printing/printing.module';
import { TablesModule } from './tables/tables.module';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { ApiExceptionFilter } from './common/filters/http-exception.filter';
import { TenantInterceptor } from './common/interceptors/tenant.interceptor';
import { LoggingInterceptor } from './common/interceptors/logging.interceptor';
import { StripSecretFieldsInterceptor } from './common/interceptors/strip-secret-fields.interceptor';
import { NotificationsModule } from './notifications/notifications.module';

@Module({
  imports: [
    NotificationsModule,
    ConfigModule,
    JwtModule.register({}),
    PrismaModule,
    AuthModule,
    RestaurantsModule,
    HealthModule,
    CacheModule,
    MenusModule,
    PublicMenuModule,
    DirectoryModule,
    MediaModule,
    QrModule,
    BillingModule,
    RateLimitModule,
    AnalyticsModule,
    AdminModule,
    OrdersModule,
    DiscountsModule,
    ShiftsModule,
    PrintingModule,
    TablesModule,
  ],
  providers: [
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_FILTER, useClass: ApiExceptionFilter },
    { provide: APP_INTERCEPTOR, useClass: LoggingInterceptor },
    { provide: APP_INTERCEPTOR, useClass: TenantInterceptor },
    // Last in the chain, so it sees the body every handler produced.
    { provide: APP_INTERCEPTOR, useClass: StripSecretFieldsInterceptor },
    {
      provide: APP_PIPE,
      useValue: new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    // Security headers on every API response (T-060). JSON API: default CSP is
    // fine; CORP must stay cross-origin so the Next dev server can load
    // uploaded images/QR PNGs from a different port.
    consumer
      .apply(
        helmet({
          crossOriginResourcePolicy: { policy: 'cross-origin' },
        }),
        compression(), // gzip public menu payloads etc. (PERFORMANCE budget)
      )
      .forRoutes('/*splat'); // Express 5 / path-to-regexp v8: named wildcard
  }
}
