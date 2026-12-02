import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Observable, tap } from 'rxjs';
import { randomUUID } from 'node:crypto';

@Injectable()
export class LoggingInterceptor implements NestInterceptor {
  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = ctx.switchToHttp().getRequest();
    const requestId = randomUUID();
    req.requestId = requestId;
    const start = Date.now();
    return next.handle().pipe(
      tap({
        next: () => this.log(req, requestId, start, null),
        error: (err) => this.log(req, requestId, start, err),
      }),
    );
  }

  private log(req: { method: string; url: string; user?: { id: string } }, requestId: string, start: number, err: unknown): void {
    // JSON line; never includes bodies, tokens, or secrets.
    process.stdout.write(JSON.stringify({
      requestId,
      method: req.method,
      // Path only: query strings carry tokens (invite preview), phone numbers and webhook signatures.
      url: String(req.url).split('?')[0],
      userId: req.user?.id,
      ms: Date.now() - start,
      error: err ? (err as Error).name : undefined,
    }) + '\n');
  }
}
