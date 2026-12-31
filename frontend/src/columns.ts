import type { ColumnMap, StandardColumn } from './api/types';

export const COLUMN_LABELS: Record<StandardColumn, string> = {
  order_id: 'Mã đơn',
  date: 'Ngày',
  product: 'Sản phẩm',
  category: 'Danh mục',
  quantity: 'Số lượng',
  unit_price: 'Đơn giá',
  customer_id: 'Mã KH',
  channel: 'Kênh',
};
export const STANDARD_COLUMNS = Object.keys(COLUMN_LABELS) as StandardColumn[];

const REQUIRED: StandardColumn[] = ['order_id', 'date', 'product', 'quantity', 'unit_price'];
export const missingColumns = (map: ColumnMap): StandardColumn[] =>
  REQUIRED.filter((column) => map[column] === undefined);
