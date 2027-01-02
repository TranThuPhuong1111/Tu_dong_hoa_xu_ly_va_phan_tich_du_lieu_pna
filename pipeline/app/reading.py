"""Checks an uploaded file and reads it into plain text cells (tasks 3.1, 3.3 and 5.2)."""

import csv
import datetime
import io
import re
import unicodedata
import zipfile
from dataclasses import dataclass

import openpyxl
import xlrd

from .text import PipelineError, fold

MAX_UNZIPPED = 200 * 1024 * 1024
MAX_ROWS = 200_000
MAX_COLUMNS = 200
HEADER_SEARCH_ROWS = 30

ALIASES = {
    "order_id": ["order id", "ma don", "so hoa don", "ma hoa don"],
    "date": ["date", "ngay ban", "order date", "ngay", "ngay giao dich"],
    "product": ["product", "san pham", "ten hang", "ten san pham"],
    "category": ["category", "danh muc", "nhom hang"],
    "quantity": ["quantity", "so luong", "qty", "sl"],
    "unit_price": ["unit price", "don gia", "price", "gia"],
    "customer_id": ["customer id", "ma kh", "customer", "khach hang", "ma khach hang"],
    "channel": ["channel", "kenh ban", "kenh"],
}
COLUMN_BY_ALIAS = {alias: column for column, aliases in ALIASES.items() for alias in aliases}
SEPARATORS = {";": "dấu ;", ",": "dấu ,", "\t": "Tab", "|": "dấu |"}
# Excel and Word files cannot hold these.
CONTROL_CHARACTERS = re.compile("[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]")

csv.field_size_limit(1024 * 1024)

Rows = list[list[str]]


@dataclass
class Table:
    kind: str
    format: str
    junk_rows: int
    header: list[str]
    data: Rows


def read_table(name: str, content: bytes) -> Table:
    extension = name.lower().rpartition(".")[2]
    check_content(extension, content)
    if extension in ("csv", "txt"):
        rows, format_ = _read_csv(content)
        kind = "csv"
    else:
        rows, format_ = _read_excel(extension, content)
        kind = "xls"
    if not rows:
        raise PipelineError(400, "File không có dữ liệu.")
    start = _find_header(rows)
    return Table(kind, format_, start, rows[start], rows[start + 1 :])


def check_content(extension: str, content: bytes) -> None:
    mismatch = PipelineError(415, f"Nội dung file không đúng định dạng .{extension}.")
    macro = PipelineError(415, "File có macro. Hãy lưu lại dạng .xlsx rồi tải lên.")
    if extension == "xlsx":
        try:
            entries = zipfile.ZipFile(io.BytesIO(content)).infolist()
        except zipfile.BadZipFile:
            raise mismatch from None
        names = [entry.filename.lower() for entry in entries]
        if "xl/workbook.xml" not in names:
            raise mismatch
        if any("vbaproject" in entry or entry.startswith("xl/macrosheets/") for entry in names):
            raise macro
        # Reading stops at the size an entry declares, so an entry cannot lie about it.
        if sum(entry.file_size for entry in entries) > MAX_UNZIPPED:
            raise PipelineError(413, "File quá lớn sau khi giải nén.")
    elif extension == "xls":
        if not content.startswith(bytes.fromhex("D0CF11E0A1B11AE1")):
            raise mismatch
        if "_VBA_PROJECT".encode("utf-16-le") in content:
            raise macro
    elif extension in ("csv", "txt"):
        if b"\x00" in content and not content.startswith((b"\xff\xfe", b"\xfe\xff")):
            raise mismatch
    else:
        raise PipelineError(415, "Chỉ nhận file .csv, .txt, .xlsx, .xls.")


def map_columns(header: list[str]) -> dict[str, int]:
    mapping: dict[str, int] = {}
    for index, name in enumerate(header):
        column = COLUMN_BY_ALIAS.get(fold(name))
        if column:
            mapping.setdefault(column, index)
    return mapping


def guess_branch(name: str) -> str:
    folded = fold(name)
    for pattern, branch in (
        (r"ha ?noi|\bhn\b", "Hà Nội"),
        (r"hcm|sai ?gon|\bsg\b", "TP.HCM"),
        (r"da ?nang|\bdn\b", "Đà Nẵng"),
    ):
        if re.search(pattern, folded):
            return branch
    return re.sub(r"[_-]+", " ", re.sub(r"\.[^.]+$", "", name))


def _find_header(rows: Rows) -> int:
    for index, row in enumerate(rows[:HEADER_SEARCH_ROWS]):
        if sum(fold(cell) in COLUMN_BY_ALIAS for cell in row) >= 3:
            return index
    return 0


def _collect(source, limit: int) -> Rows:
    """Keeps the rows with something in them, without the empty cells at their end."""
    rows = []
    for row in source:
        cells = [CONTROL_CHARACTERS.sub("", cell) for cell in row[:MAX_COLUMNS]]
        while cells and not cells[-1]:
            cells.pop()
        if any(cell.strip() for cell in cells):
            rows.append(cells)
            # Stops early on a file that is too long, with room for the lines above the header.
            if len(rows) > limit + HEADER_SEARCH_ROWS:
                raise PipelineError(413, too_many_rows("File", MAX_ROWS))
    return rows


def too_many_rows(what: str, limit: int) -> str:
    return f"{what} có quá nhiều dòng. Tối đa {limit:,} dòng.".replace(",", ".")


def _read_csv(content: bytes) -> tuple[Rows, str]:
    if content.startswith((b"\xff\xfe", b"\xfe\xff")):
        encoding = "UTF-16"
        text = content.decode("utf-16", errors="replace")
    else:
        try:
            encoding = "UTF-8"
            text = content.decode("utf-8")
        except UnicodeDecodeError:
            encoding = "Windows-1258"
            text = content.decode("cp1258", errors="replace")
        if text.startswith("\ufeff"):
            text = text[1:]
            encoding += " BOM"
    # Windows-1258 stores tone marks as separate characters.
    text = unicodedata.normalize("NFC", text)
    head = "\n".join(re.split(r"\r?\n", text, maxsplit=5)[:5])
    separator = max(SEPARATORS, key=head.count)
    try:
        rows = _collect(csv.reader(io.StringIO(text, newline=""), delimiter=separator), MAX_ROWS)
    except csv.Error:
        raise PipelineError(400, "File CSV bị lỗi định dạng, có ô quá dài.") from None
    return rows, f"{encoding} · {SEPARATORS[separator]}"


def _read_excel(extension: str, content: bytes) -> tuple[Rows, str]:
    read_sheets = _xlsx_sheets if extension == "xlsx" else _xls_sheets
    rows: Rows = []
    header: list[str] = []
    sheet_count = 0
    try:
        for source in read_sheets(content):
            sheet = _collect(source, MAX_ROWS - len(rows))
            if not sheet:
                continue
            sheet_count += 1
            start = _find_header(sheet)
            if not rows:
                rows, header = sheet, sheet[start]
            else:
                rows += _align(sheet[start + 1 :], sheet[start], header)
    except PipelineError:
        raise
    except Exception:  # The two libraries raise all sorts of errors on a damaged file.
        raise PipelineError(415, f"Nội dung file không đúng định dạng .{extension}.") from None
    return rows, f"Excel · {sheet_count} sheet"


def _align(rows: Rows, header: list[str], target: list[str]) -> Rows:
    """Puts the columns of a later sheet in the order of the first one."""
    source, wanted = map_columns(header), map_columns(target)
    if source == wanted or len(source) < 3:
        return rows
    column_at = {index: column for column, index in wanted.items()}
    order = [source.get(column_at.get(index, ""), -1) for index in range(len(target))]
    return [[row[i] if 0 <= i < len(row) else "" for i in order] for row in rows]


def _xlsx_sheets(content: bytes):
    book = openpyxl.load_workbook(io.BytesIO(content), read_only=True, data_only=True)
    for sheet in book.worksheets:
        # The size a sheet declares may be wrong, or made up to exhaust the server.
        sheet.reset_dimensions()
        rows = sheet.iter_rows(max_col=MAX_COLUMNS, values_only=True)
        yield ([_cell_text(value) for value in row] for row in rows)


def _xls_sheets(content: bytes):
    book = xlrd.open_workbook(file_contents=content)

    def value_of(cell: xlrd.sheet.Cell):
        if cell.ctype == xlrd.XL_CELL_DATE:
            return xlrd.xldate_as_datetime(cell.value, book.datemode)
        if cell.ctype == xlrd.XL_CELL_BOOLEAN:
            return bool(cell.value)
        if cell.ctype == xlrd.XL_CELL_ERROR:
            return xlrd.error_text_from_code.get(cell.value, "")
        return cell.value

    for sheet in book.sheets():
        yield (
            [_cell_text(value_of(cell)) for cell in sheet.row_slice(i, 0, MAX_COLUMNS)]
            for i in range(sheet.nrows)
        )


def _cell_text(value: object) -> str:
    if value is None:
        return ""
    if isinstance(value, bool):
        return str(value).upper()
    if isinstance(value, float):
        # At most two decimals: "1234.567" would be taken for a number with a thousands separator.
        return f"{value:.2f}".rstrip("0").rstrip(".")
    if isinstance(value, (datetime.datetime, datetime.date)):
        return value.strftime("%Y-%m-%d")
    return unicodedata.normalize("NFC", str(value))
