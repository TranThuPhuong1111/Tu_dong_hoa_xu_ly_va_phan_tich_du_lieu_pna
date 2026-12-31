import {
  NotFoundException,
  ParseUUIDPipe,
  type ArgumentMetadata,
} from '@nestjs/common';

class UuidParamPipe extends ParseUUIDPipe {
  constructor() {
    super({
      // An id that is not a UUID cannot exist, so it gets the same answer as an unknown one.
      exceptionFactory: () => new NotFoundException('Không tìm thấy dữ liệu.'),
    });
  }

  /** Ids are also file names, where upper and lower case may differ. */
  override async transform(
    value: string,
    metadata: ArgumentMetadata,
  ): Promise<string> {
    await super.transform(value, metadata);
    return value.toLowerCase();
  }
}

export const uuidParam = new UuidParamPipe();
