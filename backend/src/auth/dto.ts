import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
  IsOptional,
  IsString,
  Length,
  Matches,
} from 'class-validator';

const MIN_PASSWORD = 6;
// Hashing cost grows with the input, so its length needs a ceiling.
const MAX_PASSWORD = 128;
// PostgreSQL text cannot hold NUL, and no name or email needs control characters.
const PRINTABLE = /^\P{Cc}+$/u;

const Trim = () =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  );
const TrimLower = () =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  );

const IsNewPassword = () =>
  Length(MIN_PASSWORD, MAX_PASSWORD, {
    message: `Mật khẩu từ ${MIN_PASSWORD} đến ${MAX_PASSWORD} ký tự.`,
  });

export class RegisterDto {
  @Trim()
  @Length(1, 100, {
    message: ({ value }) =>
      value ? 'Họ tên tối đa 100 ký tự.' : 'Nhập họ tên.',
  })
  @Matches(PRINTABLE, {
    message: ({ value }) => (value ? 'Họ tên không hợp lệ.' : 'Nhập họ tên.'),
  })
  name: string;

  @TrimLower()
  @IsEmail({}, { message: 'Email không hợp lệ.' })
  email: string;

  @IsNewPassword()
  password: string;
}

export class ForgotPasswordDto {
  @TrimLower()
  @IsEmail({}, { message: 'Email không hợp lệ.' })
  email: string;
}

export class ResetPasswordDto {
  @IsString({ message: 'Link đặt lại mật khẩu không hợp lệ hoặc đã hết hạn.' })
  token: string;

  @IsNewPassword()
  password: string;
}

export class LoginDto {
  @TrimLower()
  @Length(1, 254, { message: 'Vui lòng nhập email.' })
  @Matches(PRINTABLE, { message: 'Vui lòng nhập email.' })
  identifier: string;

  @Length(1, MAX_PASSWORD, {
    message: ({ value }) =>
      value ? 'Email hoặc mật khẩu không đúng.' : 'Vui lòng nhập mật khẩu.',
  })
  password: string;

  @IsOptional()
  @IsBoolean({ message: 'Lựa chọn ghi nhớ đăng nhập không hợp lệ.' })
  remember?: boolean;
}
