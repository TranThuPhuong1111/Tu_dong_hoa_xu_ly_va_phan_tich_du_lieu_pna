import {
  HttpException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';

const REQUEST_TIMEOUT_MS = 2 * 60 * 1000;
export const CLEAN_TIMEOUT_MS = 4 * 60 * 1000;

/**
 * The Python service that reads, cleans and analyses files. It checks no permissions,
 * so callers must have checked who owns the data.
 */
@Injectable()
export class PipelineClient {
  private readonly logger = new Logger(PipelineClient.name);

  async post<T>(
    path: string,
    body: object,
    timeout = REQUEST_TIMEOUT_MS,
  ): Promise<T> {
    return (await (await this.send(path, body, timeout)).json()) as T;
  }

  async download(path: string, body: object): Promise<Buffer> {
    const res = await this.send(path, body, REQUEST_TIMEOUT_MS);
    return Buffer.from(await res.arrayBuffer());
  }

  private async send(
    path: string,
    body: object,
    timeout: number,
  ): Promise<Response> {
    let res: Response;
    try {
      res = await fetch(
        `${process.env.PIPELINE_URL || 'http://127.0.0.1:8000'}${path}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(timeout),
        },
      );
    } catch (error) {
      this.logger.error(`Pipeline ${path}: ${String(error)}`);
      const timedOut = (error as Error).name === 'TimeoutError';
      throw new ServiceUnavailableException(
        timedOut
          ? 'Xử lý quá lâu nên đã dừng. Hãy thử với ít dữ liệu hơn.'
          : 'Dịch vụ xử lý dữ liệu chưa sẵn sàng. Vui lòng thử lại sau.',
      );
    }
    if (res.ok) return res;

    const answer = (await res.json().catch(() => null)) as {
      message?: string;
    } | null;
    // These explain to the user what is wrong with the file.
    if (res.status < 500 && answer?.message) {
      throw new HttpException(answer.message, res.status);
    }
    this.logger.error(
      `Pipeline ${path}: ${res.status} ${JSON.stringify(answer)}`,
    );
    throw new ServiceUnavailableException(
      'Không xử lý được dữ liệu. Vui lòng thử lại.',
    );
  }
}
