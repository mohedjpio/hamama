import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus } from '@nestjs/common';
import { Response } from 'express';

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse<Response>();
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const body = exception.getResponse();
      if (typeof body === 'object' && body !== null && 'code' in (body as Record<string, unknown>)) {
        res.status(status).json(body);
        return;
      }
      res.status(status).json({
        statusCode: status,
        code: (body as { error?: string })?.error?.toUpperCase().replace(/\s+/g, '_') ?? 'HTTP_ERROR',
        message: typeof body === 'string' ? body : (body as { message?: string })?.message ?? 'Request failed',
      });
      return;
    }
    res.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
      statusCode: 500,
      code: 'INTERNAL_ERROR',
      message: 'Unexpected server error',
    });
  }
}
