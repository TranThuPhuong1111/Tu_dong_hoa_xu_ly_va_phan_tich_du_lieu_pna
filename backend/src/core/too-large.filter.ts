import {
  Catch,
  PayloadTooLargeException,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';
import type { Response } from 'express';

/** The upload parser answers in English when a file is over its limit. */
@Catch(PayloadTooLargeException)
export class TooLargeFilter implements ExceptionFilter {
  constructor(private readonly message: string) {}

  catch(_: PayloadTooLargeException, host: ArgumentsHost): void {
    const { message } = this;
    host
      .switchToHttp()
      .getResponse<Response>()
      .status(413)
      .json({ statusCode: 413, message, error: 'Payload Too Large' });
  }
}
