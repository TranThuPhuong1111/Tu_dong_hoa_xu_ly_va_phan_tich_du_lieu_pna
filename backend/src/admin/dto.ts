import { Transform } from 'class-transformer';
import { IsIn, IsOptional, Length, Matches } from 'class-validator';
import type { Role, User } from '../users/user.entity.js';

export const TICKET_STATUS_LABELS = {
  new: 'Mới',
  in_progress: 'Đang xử lý',
  resolved: 'Đã giải quyết',
} as const;
export type TicketStatus = keyof typeof TICKET_STATUS_LABELS;

const MAX_REPLY = 5000;

export class UpdateUserDto {
  @IsOptional()
  @IsIn(['active', 'locked'], { message: 'Trạng thái không hợp lệ.' })
  status?: User['status'];

  @IsOptional()
  @IsIn(['user', 'admin'], { message: 'Vai trò không hợp lệ.' })
  role?: Role;
}

export class UpdateTicketDto {
  @IsOptional()
  @IsIn(Object.keys(TICKET_STATUS_LABELS), {
    message: 'Trạng thái không hợp lệ.',
  })
  status?: TicketStatus;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @Length(1, MAX_REPLY, {
    message: ({ value }) =>
      value ? `Phản hồi tối đa ${MAX_REPLY} ký tự.` : 'Nhập nội dung phản hồi.',
  })
  // PostgreSQL text cannot hold NUL.
  @Matches(/^[^\0]*$/, { message: 'Phản hồi không hợp lệ.' })
  reply?: string;
}
