import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateBy,
  ValidateNested,
} from 'class-validator';
import { CleanText } from '../core/text.js';

const REQUIRED_COLUMNS = [
  'order_id',
  'date',
  'product',
  'quantity',
  'unit_price',
];
const COLUMNS = [...REQUIRED_COLUMNS, 'category', 'customer_id', 'channel'];
/** The pipeline reads no more columns than this. */
const MAX_COLUMNS = 200;
const MAX_FILES = 20;
const MAX_TEXT = 200;

/** Made by the server. */
export const SERVER_FORMATS = [
  'xlsx',
  'csv',
  'json',
  'html',
  'docx',
  'pptx',
  'parquet',
  'png',
  'zip',
] as const;
/** Made by the browser out of the JSON rows and the analysis. */
const BROWSER_FORMATS = ['pdf', 'sql', 'md', 'svg'];

function isColumnMap(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false;
  const map = value as Record<string, unknown>;
  return (
    REQUIRED_COLUMNS.every((column) => Object.hasOwn(map, column)) &&
    Object.entries(map).every(
      ([column, index]) =>
        COLUMNS.includes(column) &&
        Number.isInteger(index) &&
        (index as number) >= 0 &&
        (index as number) < MAX_COLUMNS,
    )
  );
}

export class JobFileDto {
  @IsUUID()
  fileId: string;

  @CleanText()
  @IsString()
  @Length(1, MAX_TEXT)
  branch: string;

  @ValidateBy({ name: 'isColumnMap', validator: { validate: isColumnMap } })
  columnMap: Record<string, number>;
}

export class RulesDto {
  @IsBoolean()
  vmap: boolean;

  @IsBoolean()
  missing: boolean;

  @IsBoolean()
  fill: boolean;

  @IsBoolean()
  nonpos: boolean;

  @IsBoolean()
  dedupe: boolean;

  @IsBoolean()
  outlier: boolean;
}

export class UpdateJobDto {
  @Type(() => RulesDto)
  @ValidateNested()
  @ValidateBy({
    name: 'isObject',
    validator: { validate: (value) => value instanceof RulesDto },
  })
  rules: RulesDto;
}

export class CreateJobDto extends UpdateJobDto {
  @IsArray({ message: 'Chưa chọn file.' })
  @ArrayMinSize(1, { message: 'Chưa chọn file.' })
  @ArrayMaxSize(MAX_FILES, {
    message: `Mỗi lần xử lý tối đa ${MAX_FILES} file.`,
  })
  @ArrayUnique((file: JobFileDto) => file.fileId, {
    message: 'Có file bị chọn hai lần.',
  })
  @ValidateNested({ each: true })
  @Type(() => JobFileDto)
  files: JobFileDto[];
}

export class RowsQuery {
  @IsOptional()
  @IsString()
  @MaxLength(MAX_TEXT, { message: 'Từ khóa tìm kiếm quá dài.' })
  q = '';

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  limit = 60;
}

export class AnalysisQuery {
  @IsOptional()
  @Matches(/^(\d{4}-\d{2})?$/)
  from = '';

  @IsOptional()
  @IsString()
  @MaxLength(MAX_TEXT)
  branch = '';

  @IsOptional()
  @IsString()
  category = '';

  @IsOptional()
  @IsString()
  channel = '';
}

export class ExportQuery extends AnalysisQuery {
  @IsIn(SERVER_FORMATS, { message: 'Định dạng không hợp lệ.' })
  format: (typeof SERVER_FORMATS)[number];

  @IsOptional()
  @IsIn(['filtered', 'all'])
  scope = 'filtered';

  /** Used as a file name, also inside the ZIP file. */
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string'
      ? value
          .replace(/[\p{Cc}\\/:*?"<>|]/gu, '_')
          .trim()
          .slice(0, 100)
      : value,
  )
  @IsString()
  name = '';

  @IsOptional()
  @IsIn([',', ';'])
  sep = ',';

  @IsOptional()
  @IsIn(['0', '1'])
  bom = '1';

  /** The format the browser builds out of `format=json`, for the history. */
  @IsOptional()
  @IsIn(BROWSER_FORMATS)
  as?: string;
}

export class RecordExportsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(BROWSER_FORMATS.length)
  @IsIn(BROWSER_FORMATS, { each: true, message: 'Định dạng không hợp lệ.' })
  formats: string[];
}
