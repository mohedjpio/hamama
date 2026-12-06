import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';

/**
 * Fields that must never reach a client, whatever the endpoint returns.
 *
 * Prisma returns every scalar on a full-row read, so a handler that returns a
 * Restaurant, a User or a membership hands these over by accident. Removing
 * them one call site at a time leaves the next endpoint free to leak them
 * again; this is the one place every response passes through, so a new handler
 * cannot forget.
 *
 * A handler that genuinely needs one of these values (a password check) reads
 * it from the database itself and returns only the verdict.
 */
const SECRET_FIELDS = new Set([
  'editPasswordHash', // the restaurant's order edit password: gates edits, cancels and discounts
  'passwordHash',
  'pinHash', // the cashier's personal code
  'tokenHash', // print device and refresh tokens
  'twoFactorSecret',
]);

function strip(value: unknown, seen: WeakSet<object>): unknown {
  if (value === null || typeof value !== 'object') return value;
  if (seen.has(value as object)) return value;
  seen.add(value as object);

  if (Array.isArray(value)) return value.map((v) => strip(v, seen));

  // Only plain objects are walked: Dates, Buffers, StreamableFile and class
  // instances keep their identity so Nest can still serialize them.
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return value;

  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (SECRET_FIELDS.has(k)) continue;
    out[k] = strip(v, seen);
  }
  return out;
}

@Injectable()
export class StripSecretFieldsInterceptor implements NestInterceptor {
  intercept(_ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    return next.handle().pipe(map((body) => strip(body, new WeakSet())));
  }
}
