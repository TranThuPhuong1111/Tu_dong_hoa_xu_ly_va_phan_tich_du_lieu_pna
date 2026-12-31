import { Injectable, Logger } from '@nestjs/common';
import { createTransport } from 'nodemailer';

const TLS_FROM_START_PORT = 465;

export interface Mail {
  to: string;
  subject: string;
  text: string;
}

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly transport = this.createSmtpTransport();

  async send(mail: Mail): Promise<void> {
    if (this.transport) {
      await this.transport.sendMail(mail);
    } else if (process.env.NODE_ENV === 'production') {
      throw new Error('Chưa cấu hình SMTP_HOST trong .env.');
    } else {
      // Lets developers follow the links without a mail account.
      this.logger.warn(
        `Chưa cấu hình SMTP, email không được gửi đi.\nTới: ${mail.to}\n${mail.subject}\n\n${mail.text}`,
      );
    }
  }

  private createSmtpTransport() {
    const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, MAIL_FROM } =
      process.env;
    if (!SMTP_HOST) return null;
    const port = Number(SMTP_PORT || 587);
    const secure = port === TLS_FROM_START_PORT;
    return createTransport(
      {
        host: SMTP_HOST,
        port,
        secure,
        // Never send the mail account's password over an unencrypted connection.
        requireTLS: !secure && !!SMTP_USER,
        auth: SMTP_USER ? { user: SMTP_USER, pass: SMTP_PASS } : undefined,
      },
      { from: MAIL_FROM || SMTP_USER },
    );
  }
}
