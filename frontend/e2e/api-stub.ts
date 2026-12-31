import type { BrowserContext, Route } from '@playwright/test';
import type {
  Analysis,
  CleanRow,
  HistoryEntry,
  Job,
  Rules,
  Ticket,
  UploadedFile,
} from '../src/api/types';

// Stands in for the file, job and ticket APIs until the backend has them. Shapes come from
// docs/contract.md. Remove a route here as soon as the real one exists.

const FILE: Omit<UploadedFile, 'id' | 'name'> = {
  sizeBytes: 84213,
  kind: 'csv',
  format: 'UTF-8, phân cách bằng dấu phẩy',
  rows: 100,
  junkRows: 0,
  header: ['Mã đơn', 'Ngày', 'Sản phẩm', 'Số lượng', 'Đơn giá'],
  preview: [['HN001', '01/02/2026', 'Laptop Dell', '2', '15000000']],
  columnMap: { order_id: 0, date: 1, product: 2, quantity: 3, unit_price: 4 },
  branch: 'Hà Nội',
};
const row = (order: string, product: string): CleanRow => ({
  date: '2026-02-01',
  order_id: order,
  branch: 'Hà Nội',
  product,
  category: 'Máy tính',
  quantity: 2,
  unit_price: 15_000_000,
  revenue: 30_000_000,
  customer_id: 'KH01',
  channel: 'Online',
  source: 'ban_hang.csv',
  outlier: false,
});
const ROWS = [row('HN001', 'Laptop Dell'), row('HN002', "Chuột <b>'Logitech'</b>")];
const ANALYSIS: Analysis = {
  rows: 90,
  fileCount: 1,
  outliersExcluded: true,
  filterOptions: {
    months: ['2026-01', '2026-02'],
    branches: ['Hà Nội', 'Đà Nẵng'],
    categories: ['Máy tính'],
    channels: ['Online'],
  },
  kpi: {
    revenue: 2_700_000_000,
    orders: 80,
    units: 180,
    averageOrder: 33_750_000,
    customers: 40,
    top20Share: 0.55,
  },
  months: ['2026-01', '2026-02'],
  revenueByMonth: [{ branch: 'Hà Nội', values: [1_200_000_000, 1_500_000_000] }],
  revenueByCategory: [{ name: 'Máy tính', revenue: 2_700_000_000 }],
  topProducts: [{ name: 'Laptop Dell', revenue: 2_700_000_000 }],
  channelsByBranch: [{ branch: 'Hà Nội', values: { Online: 2_700_000_000 } }],
  insights: ['Doanh thu tháng 2 **tăng 25%**.'],
};

export interface Stub {
  calls: { method: string; path: string; query: Record<string, string>; body: unknown }[];
  history: HistoryEntry[];
  tickets: Ticket[];
  file: Partial<UploadedFile>;
  /** Set to make every stubbed route answer with this error. */
  failure: { status: number; message: string } | null;
}

export async function stubUserApi(context: BrowserContext): Promise<Stub> {
  const stub: Stub = { calls: [], history: [], tickets: [], file: {}, failure: null };
  let rules: Rules;
  let polls = 0;
  let nextId = 1;

  const job = (id: string): Job => ({
    id,
    status: 'done',
    errorMessage: null,
    rules,
    rawRows: 100,
    cleanRows: rules.dedupe ? 90 : 95,
    ruleCounts: {
      trim: 3,
      vmap: 4,
      missing: 2,
      fill: 6,
      nonpos: 3,
      dedupe: 5,
      outlier: 1,
      baddate: 0,
    },
    diffs: [{ column: 'channel', before: 'ONLINE', after: 'Online', file: 'ban_hang.csv' }],
  });

  const answer = async (route: Route): Promise<void> => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace('/api', '');
    const method = request.method();
    const isForm = request.headers()['content-type']?.startsWith('multipart/');
    const body = isForm || !request.postData() ? null : request.postDataJSON();
    const query = Object.fromEntries(url.searchParams);
    stub.calls.push({ method, path, query, body });
    const json = (data: unknown, status = 200) => route.fulfill({ status, json: data });
    const done = () => route.fulfill({ status: 204 });

    if (stub.failure) return json({ message: stub.failure.message }, stub.failure.status);
    const key = `${method} ${path.replace(/^\/(files|jobs|tickets)\/[^/]+/, '/$1/:id')}`;
    const id = path.split('/')[2];
    switch (key) {
      case 'POST /files': {
        const name =
          /filename="([^"]+)"/.exec(request.postDataBuffer()?.toString() ?? '')?.[1] ??
          'ban_hang.csv';
        return json({ id: `f${nextId++}`, name, ...FILE, ...stub.file }, 201);
      }
      case 'POST /jobs':
      case 'PATCH /jobs/:id':
        ({ rules } = body);
        polls = 0;
        return json({ id: id ?? `j${nextId++}`, status: 'queued' }, 202);
      case 'GET /jobs/:id':
        // The first look finds it still running.
        return polls++ ? json(job(id)) : json({ id, status: 'running' });
      case 'GET /jobs/:id/rows': {
        const rows = ROWS.filter(({ product }) =>
          product.toLowerCase().includes((query.q ?? '').toLowerCase()),
        );
        return json({ total: rows.length, rows });
      }
      case 'GET /jobs/:id/analysis':
        return json(query.branch ? { ...ANALYSIS, rows: 45 } : ANALYSIS);
      case 'GET /jobs/:id/export':
        return query.format === 'json'
          ? json({ rows: ROWS })
          : route.fulfill({ body: `file ${query.format}` });
      case 'GET /me/jobs':
        return json(stub.history);
      case 'GET /tickets':
        return json(stub.tickets);
      case 'POST /tickets': {
        const now = new Date().toISOString();
        const ticket: Ticket = {
          id: `t${nextId++}`,
          number: 101,
          type: 'file',
          title: 'Không đọc được file',
          status: 'new',
          context: '',
          hasAttachment: false,
          hasUnreadReply: false,
          createdAt: now,
          messages: [{ author: 'Lan', fromAdmin: false, body: 'Mô tả', createdAt: now }],
        };
        stub.tickets.unshift(ticket);
        return json(ticket, 201);
      }
      case 'DELETE /jobs/:id':
      case 'DELETE /files/:id':
      case 'POST /jobs/:id/exports':
      case 'POST /tickets/:id/seen':
        return done();
      default:
        return json({ message: `Cannot ${method} /api${path}` }, 404);
    }
  };
  await context.route(/\/api\/(files|jobs|me|tickets)(\/|\?|$)/, answer);
  return stub;
}
