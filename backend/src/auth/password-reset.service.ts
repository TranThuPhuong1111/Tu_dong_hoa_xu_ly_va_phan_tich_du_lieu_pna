import { randomBytes } from 'node:crypto';
import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { hash } from 'argon2';
import { DataSource } from 'typeorm';
import { AuditService } from '../audit/audit.module.js';
import { appOrigin } from '../core/env.js';
import { MailService } from '../core/mail.service.js';
import type { ResetPasswordDto } from './dto.js';
import { LoginAttemptsService } from './login-attempts.service.js';
import { assertHardToGuess } from './password-policy.js';
import { hashToken } from './sessions.service.js';

const LINK_MINUTES = 15;
/** Keeps anyone from flooding a mailbox by asking again and again. */
const SECONDS_BETWEEN_LINKS = 60;

@Injectable()
export class PasswordResetService {
  private readonly logger = new Logger(PasswordResetService.name);
  private readonly origin = appOrigin();

  constructor(
    private readonly db: DataSource,
    private readonly mail: MailService,
    private readonly audit: AuditService,
    private readonly attempts: LoginAttemptsService,
  ) {}

  /**
   * Works in the background. Neither the answer nor the time it takes may tell the caller
   * whether the email belongs to an account.
   */
  requestLink(email: string): void {
    this.sendLink(email).catch((error) =>
      this.logger.error('Không gửi được link đặt lại mật khẩu', error),
    );
  }

  private async sendLink(email: string): Promise<void> {
    const token = randomBytes(32).toString('base64url');
    const tokenHash = hashToken(token);
    const [user]: { user_id: string }[] = await this.db.query(
      `INSERT INTO password_reset_tokens (token_hash, user_id, expires_at)
       SELECT $1, u.id, now() + make_interval(mins => $3) FROM users u
       WHERE lower(u.email) = $2 AND u.status = 'active' AND NOT EXISTS (
         SELECT 1 FROM password_reset_tokens t
         WHERE t.user_id = u.id AND t.created_at > now() - make_interval(secs => $4)
       )
       RETURNING user_id`,
      [tokenHash, email, LINK_MINUTES, SECONDS_BETWEEN_LINKS],
    );
    if (!user) return;

    await this.db.query(
      `DELETE FROM password_reset_tokens WHERE user_id = $1 AND expires_at < now()`,
      [user.user_id],
    );
    const link = `${this.origin}/?reset=${token}`;
    try {
      // The account's name stays out: whoever registered the email could have put anything in it.
      await this.mail.send({
        to: email,
        subject: 'Đặt lại mật khẩu',
        text: [
          'Chào bạn,',
          'Chúng tôi nhận được yêu cầu đặt lại mật khẩu cho tài khoản Tự động hóa xử lý và phân tích dữ liệu của bạn. Mở link sau để đặt mật khẩu mới:',
          link,
          `Link chỉ dùng được một lần và hết hạn sau ${LINK_MINUTES} phút.`,
          'Nếu bạn không yêu cầu, hãy bỏ qua email này. Mật khẩu của bạn không thay đổi.',
        ].join('\n\n'),
      });
    } catch (error) {
      // Without this the person would have to wait before asking again.
      await this.db.query(
        `DELETE FROM password_reset_tokens WHERE token_hash = $1`,
        [tokenHash],
      );
      throw error;
    }
  }

  async reset(
    { token, password }: ResetPasswordDto,
    ip?: string,
  ): Promise<void> {
    const user = await this.db.transaction(async (tx) => {
      // One statement both checks and spends the link, so it cannot be used twice at once.
      const [[used]]: [{ user_id: string }[], number] = await tx.query(
        `UPDATE password_reset_tokens SET used_at = now()
         WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now()
         RETURNING user_id`,
        [hashToken(token)],
      );
      if (!used) {
        throw new BadRequestException(
          'Link đặt lại mật khẩu không hợp lệ hoặc đã hết hạn.',
        );
      }
      const id = used.user_id;
      const [[changed]]: [{ email: string }[], number] = await tx.query(
        `UPDATE users SET password_hash = $2 WHERE id = $1 RETURNING email`,
        [id, await hash(password)],
      );
      // Rolls everything back, so the link still works for another try.
      assertHardToGuess(password, changed.email.toLowerCase());
      await tx.query(
        `UPDATE password_reset_tokens SET used_at = now() WHERE user_id = $1 AND used_at IS NULL`,
        [id],
      );
      // Whoever knew the old password must not stay logged in.
      await tx.query(`DELETE FROM sessions WHERE user_id = $1`, [id]);
      return { id, email: changed.email };
    });
    await this.attempts.clear(user.email);
    await this.audit.log(user.id, 'password_reset', {
      targetType: 'user',
      targetId: user.id,
      targetLabel: user.email,
      ip,
    });
  }
}
