// Shapes follow docs/contract.md. Change that file first.

export interface User {
  id: string;
  email: string;
  name: string;
  role: 'user' | 'admin';
}

export type StandardColumn =
  | 'order_id'
  | 'date'
  | 'product'
  | 'category'
  | 'quantity'
  | 'unit_price'
  | 'customer_id'
  | 'channel';

/** Standard column -> index in `header`. */
export type ColumnMap = Partial<Record<StandardColumn, number>>;

export interface UploadedFile {
  id: string;
  name: string;
  sizeBytes: number;
  kind: 'csv' | 'xls';
  format: string;
  rows: number;
  junkRows: number;
  header: string[];
  preview: string[][];
  columnMap: ColumnMap;
  branch: string;
}

/** `message` is Vietnamese text meant to be shown to the user as is. */
export class ApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export interface Api {
  me(): Promise<User | null>;
  login(input: { identifier: string; password: string; remember: boolean }): Promise<User>;
  loginWithGoogle(): Promise<User>;
  register(input: { name: string; email: string; password: string }): Promise<User>;
  logout(): Promise<void>;
  forgotPassword(input: { email: string }): Promise<void>;
  resetPassword(input: { token: string; password: string }): Promise<void>;

  uploadFile(file: File): Promise<UploadedFile>;
  deleteFile(id: string): Promise<void>;
}
