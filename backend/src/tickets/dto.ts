import { IsIn, IsOptional, IsString, Length, MaxLength } from 'class-validator';
import { CleanText } from '../core/text.js';

export const TICKET_STATUS_LABELS = {
  new: 'Mới',
  in_progress: 'Đang xử lý',
  resolved: 'Đã giải quyết',
} as const;
export type TicketStatus = keyof typeof TICKET_STATUS_LABELS;

const TICKET_TYPES = ['file', 'export', 'ui', 'suggestion', 'other'];
const MAX_TITLE = 120;
/** Also the limit for replies from an admin. */
export const MAX_BODY = 5000;
const MAX_CONTEXT = 1000;

export class CreateTicketDto {
  @IsIn(TICKET_TYPES, { message: 'Loại báo lỗi không hợp lệ.' })
  type: string;

  @CleanText()
  @IsString({ message: 'Nhập tiêu đề.' })
  @Length(1, MAX_TITLE, {
    message: ({ value }) =>
      value ? `Tiêu đề tối đa ${MAX_TITLE} ký tự.` : 'Nhập tiêu đề.',
  })
  title: string;

  @CleanText()
  @IsString({ message: 'Nhập mô tả.' })
  @Length(1, MAX_BODY, {
    message: ({ value }) =>
      value ? `Mô tả tối đa ${MAX_BODY} ký tự.` : 'Nhập mô tả.',
  })
  body: string;

  /** Screen, browser and file names, which the page fills in by itself. */
  @IsOptional()
  @CleanText()
  @IsString()
  @MaxLength(MAX_CONTEXT)
  context = '';
}
