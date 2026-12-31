// Backs up and restores the database that runs in Docker Compose (task 5.9).
// Plain Node, because redirecting binary data in PowerShell corrupts it.
import { spawn } from 'node:child_process';
import {
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
} from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';

const ROOT = resolve(import.meta.dirname, '../..');
const BACKUPS = join(ROOT, 'backups');
const DB = 'dataflow';
// Logins and reset links must not come back to life after a restore.
const SKIPPED_DATA = [
  'sessions',
  'password_reset_tokens',
  'login_attempts',
  'rate_limits',
];

/** Runs a PostgreSQL program inside the container and returns what it prints. */
async function run(args, { from, to } = {}) {
  const child = spawn('docker', ['compose', 'exec', '-T', 'db', ...args], {
    cwd: ROOT,
    stdio: [from ? 'pipe' : 'ignore', 'pipe', 'pipe'],
  });
  let output = '';
  let errors = '';
  child.stderr.on('data', (chunk) => (errors += chunk));
  if (!to) child.stdout.on('data', (chunk) => (output += chunk));
  const exit = new Promise((done, fail) => {
    child.on('error', () => fail(new Error('Không chạy được Docker.')));
    child.on('close', done);
  });
  const [code] = await Promise.all([
    exit,
    to && pipeline(child.stdout, createWriteStream(to, { mode: 0o600 })),
    // A program that stops early closes its input; its exit code tells the real reason.
    from && pipeline(createReadStream(from), child.stdin).catch(() => {}),
  ]);
  if (code !== 0) throw new Error(errors.trim() || `${args[0]} lỗi ${code}.`);
  return output.trim();
}

const sql = (database, query) =>
  run([
    'psql',
    '-U',
    DB,
    '-d',
    database,
    '-v',
    'ON_ERROR_STOP=1',
    '-qtA',
    '-c',
    query,
  ]);

const timestamp = () =>
  new Date()
    .toLocaleString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' })
    .replace(/\D/g, '')
    .replace(/^(\d{8})/, '$1_');

async function backup() {
  mkdirSync(BACKUPS, { recursive: true });
  const file = join(BACKUPS, `${DB}_${timestamp()}.dump`);
  const unfinished = `${file}.partial`;
  try {
    await run(
      [
        'pg_dump',
        '-U',
        DB,
        '-Fc',
        ...SKIPPED_DATA.map((table) => `--exclude-table-data=${table}`),
        DB,
      ],
      { to: unfinished },
    );
    // Reads the file back, so a damaged one never looks like a good backup.
    await run(['pg_restore', '-f', '/dev/null'], { from: unfinished });
    renameSync(unfinished, file);
  } finally {
    rmSync(unfinished, { force: true });
  }
  console.log(
    `Đã sao lưu: ${file} (${Math.ceil(statSync(file).size / 1024)} KB)`,
  );
  console.log(`Khôi phục bằng lệnh: npm run db:restore ${basename(file)}`);
}

function findBackup(name) {
  const found = [
    name && resolve(process.env.INIT_CWD ?? '.', name),
    name && resolve(BACKUPS, name),
  ].find((path) => path && existsSync(path) && statSync(path).isFile());
  if (found) return found;
  const names = existsSync(BACKUPS)
    ? readdirSync(BACKUPS).filter((file) => file.endsWith('.dump'))
    : [];
  throw new Error(
    [
      name ? `Không tìm thấy file ${name}.` : 'Thiếu tên file sao lưu.',
      names.length
        ? `Các bản đang có:\n${names.sort().join('\n')}`
        : 'Chưa có bản sao lưu nào trong thư mục backups.',
    ].join(' '),
  );
}

/** Fills a new database first and swaps the names last, so a bad file changes nothing. */
async function restore(name) {
  const file = findBackup(name);
  const users = await sql(
    'postgres',
    `SELECT count(*) FROM pg_stat_activity WHERE datname = '${DB}'`,
  );
  if (users !== '0') {
    throw new Error('Database đang được dùng. Tắt backend rồi chạy lại.');
  }
  const stamp = timestamp();
  const restored = `${DB}_restore_${stamp}`;
  const previous = `${DB}_before_${stamp}`;
  await sql('postgres', `CREATE DATABASE ${restored}`);
  try {
    await run(
      ['pg_restore', '-U', DB, '-d', restored, '--exit-on-error', '--no-owner'],
      { from: file },
    );
    const count = await sql(restored, 'SELECT count(*) FROM users');
    // psql runs both in one transaction: either both names change or neither.
    await sql(
      'postgres',
      `ALTER DATABASE ${DB} RENAME TO ${previous}; ALTER DATABASE ${restored} RENAME TO ${DB}`,
    );
    console.log(`Đã khôi phục ${basename(file)}: ${count} tài khoản.`);
  } catch (error) {
    await sql('postgres', `DROP DATABASE IF EXISTS ${restored}`);
    throw new Error(`Chưa khôi phục, dữ liệu cũ giữ nguyên.\n${error.message}`);
  }
  console.log(
    `Dữ liệu trước khi khôi phục vẫn còn trong database ${previous}.`,
  );
  console.log('Chạy npm run migration:run rồi bật lại backend.');
}

const [command, name] = process.argv.slice(2);
try {
  await (command === 'restore' ? restore(name) : backup());
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
