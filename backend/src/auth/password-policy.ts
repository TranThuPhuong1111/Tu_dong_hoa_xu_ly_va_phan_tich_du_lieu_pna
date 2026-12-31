import { BadRequestException } from '@nestjs/common';

/** What people guess first. Letters are compared in lower case. */
const COMMON = new Set(
  `123456 1234567 12345678 123456789 1234567890 0123456789 987654321 0987654321 654321
  123123 123321 112233 121212 123123123 147258 147258369 789456 159753 102030
  qwerty qwerty123 qwertyuiop qwer1234 1q2w3e 1q2w3e4r 1qaz2wsx asdfgh asdfghjkl zxcvbn
  zxcvbnm abc123 abcd1234 abcdef a123456 a12345678 aa123456 password password1 password123
  p@ssw0rd passw0rd admin123 admin1234 administrator welcome welcome1 letmein iloveyou
  dragon monkey sunshine princess football superman demo123 test123 test1234 user123
  matkhau matkhau1 matkhau123 matkhau@123 anhyeuem anhyeuem123 emyeuanh yeuem123 conyeume
  vietnam vietnam123 hanoi123 saigon123 xinchao khongbiet khongco`.split(/\s+/),
);

/** Length is checked by the DTO. This refuses the passwords an attacker tries first. */
export function assertHardToGuess(password: string, email: string): void {
  const value = password.toLowerCase();
  const isRepeated = new Set(value).size === 1;
  if (
    COMMON.has(value) ||
    isRepeated ||
    value === email ||
    value === email.split('@')[0]
  ) {
    throw new BadRequestException(
      'Mật khẩu quá dễ đoán. Hãy chọn mật khẩu khác.',
    );
  }
}
