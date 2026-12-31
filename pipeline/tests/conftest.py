import io
from pathlib import Path

import openpyxl
import pytest

from app.cleaning import RULES, Source
from app.reading import guess_branch, map_columns, read_table

SAMPLES = Path(__file__).parents[2] / "frontend" / "public" / "samples"
SAMPLE_NAMES = ("ban_hang_HaNoi_2026.csv", "Sales_HCM_2026.xlsx", "DaNang_sales.xlsx")
ALL_RULES = dict.fromkeys(RULES, True)
NO_RULES = dict.fromkeys(RULES, False)
HEADER = ["Mã đơn", "Ngày bán", "Sản phẩm", "Danh mục", "Số lượng", "Đơn giá", "Mã KH", "Kênh bán"]


def source(*rows: list[str], name: str = "test.csv", branch: str = "Hà Nội") -> Source:
    return Source(name, branch, map_columns(HEADER), list(rows))


def sale(**changes: str) -> list[str]:
    values = {
        "order_id": "A1", "date": "2026-01-15", "product": "iPhone 15", "category": "Điện thoại",
        "quantity": "1", "unit_price": "1000", "customer_id": "KH1", "channel": "Online",
    }  # fmt: skip
    assert changes.keys() <= values.keys()
    return list({**values, **changes}.values())


def workbook(*sheets: list[list]) -> bytes:
    book = openpyxl.Workbook()
    book.remove(book.active)
    for index, rows in enumerate(sheets):
        sheet = book.create_sheet(f"Sheet{index}")
        for row in rows:
            sheet.append(row)
    buffer = io.BytesIO()
    book.save(buffer)
    return buffer.getvalue()


@pytest.fixture(scope="session")
def samples() -> list[Source]:
    sources = []
    for name in SAMPLE_NAMES:
        table = read_table(name, (SAMPLES / name).read_bytes())
        sources.append(Source(name, guess_branch(name), map_columns(table.header), table.data))
    return sources
