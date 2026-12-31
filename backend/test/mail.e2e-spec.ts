import { Logger } from '@nestjs/common';
import { MailService } from '../src/core/mail.service.js';

describe('mail settings', () => {
  const withEnv = (env: Record<string, string>) => {
    for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
    return () => new MailService();
  };
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it.each(['production', 'staging', ''])(
    'refuses to start without SMTP when NODE_ENV is "%s"',
    (NODE_ENV) => {
      expect(withEnv({ NODE_ENV, SMTP_HOST: '' })).toThrow('Thiếu SMTP_HOST');
    },
  );

  it('refuses to start with half of the SMTP settings', () => {
    expect(withEnv({ MAIL_FROM: '' })).toThrow('MAIL_FROM');
    expect(withEnv({ SMTP_USER: 'web@demo.vn' })).toThrow('SMTP_PASS');
  });

  it('prints the mail in development only', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockReturnValue();
    const mail = { to: 'lan@demo.vn', subject: 'Thử', text: '/?reset=abc' };
    await withEnv({ NODE_ENV: 'development', SMTP_HOST: '' })().send(mail);
    expect(warn.mock.lastCall![0]).toContain('/?reset=abc');

    warn.mockClear();
    const send = withEnv({ NODE_ENV: 'production', SMTP_HOST: '127.0.0.1' })();
    await expect(send.send(mail)).rejects.toThrow();
    expect(warn).not.toHaveBeenCalled();
  });
});
