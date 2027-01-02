import { Transform } from 'class-transformer';
import { IsIn, IsOptional, Length, Matches } from 'class-validator';
import {
  MAX_BODY,
  TICKET_STATUS_LABELS,
  type TicketStatus,
} from '../tickets/dto.js';
import type { Role, User } from '../users/user.entity.js';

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
  @Length(1, MAX_BODY, {
    message: ({ value }) =>
      value ? `Phản hồi tối đa ${MAX_BODY} ký tự.` : 'Nhập nội dung phản hồi.',
  })
  // PostgreSQL text cannot hold NUL.
  @Matches(/^[^\0]*$/, { message: 'Phản hồi không hợp lệ.' })
  reply?: string;
}
