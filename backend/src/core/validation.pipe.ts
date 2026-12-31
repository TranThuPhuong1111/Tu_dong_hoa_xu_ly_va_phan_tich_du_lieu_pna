import { BadRequestException, ValidationPipe } from '@nestjs/common';

/** Answers with one Vietnamese sentence instead of the default list of messages. */
export const validationPipe = (): ValidationPipe =>
  new ValidationPipe({
    transform: true,
    // Drops fields the DTO does not declare, such as a `role` sent to /auth/register.
    whitelist: true,
    exceptionFactory: ([error]) =>
      new BadRequestException(
        Object.values(error.constraints ?? {})[0] ?? 'Dữ liệu không hợp lệ.',
      ),
  });
