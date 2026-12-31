import csv
import io
import json
import zipfile

import openpyxl
import pyarrow.parquet as pq
import pytest
from conftest import ALL_RULES, sale, source
from docx import Document
from pptx import Presentation

from app.analysis import analyze
from app.charts import draw_charts
from app.cleaning import clean
from app.exporting import COLUMN_TITLES, EXPORTERS, Report, safe_csv

FORMULA = '=HYPERLINK("http://evil.vn","x")'


def report_of(*rows, filters=None, **options) -> Report:
    clean_rows, summary = clean([source(*rows, name="@nguon.csv", branch="+Hà Nội")], ALL_RULES)
    return Report(
        clean_rows, analyze(clean_rows, filters or {}, 1), {**summary, "rules": ALL_RULES}, **options
    )


@pytest.fixture(scope="module")
def report() -> Report:
    """Every name in it tries to be a formula or a tag."""
    return report_of(
        sale(product=FORMULA, category="-1+1", channel="<b>x</b>"),
        sale(order_id="A2", product="Ốp lưng", date="2026-02-01", unit_price="12.5"),
        sale(order_id="A3", product="$\\frac$ 😀"),
    )


@pytest.mark.parametrize(
    ("value", "text"),
    [
        ("=1+1", "'=1+1"), ("  @SUM(A1)", "'  @SUM(A1)"), ("+84", "'+84"), ("-1", "'-1"),
        ("\tx", "'\tx"), ("Hà Nội", "Hà Nội"), ("a=b", "a=b"), ("", ""), (-5, -5), (None, None),
    ],
)  # fmt: skip
def test_formulas_become_text_in_csv(value, text):
    assert safe_csv(value) == text


def test_csv(report):
    content = EXPORTERS["csv"](report)
    assert content.startswith(b"\xef\xbb\xbf")
    rows = list(csv.DictReader(io.StringIO(content.decode("utf-8-sig"), newline="")))
    assert list(rows[0]) == list(COLUMN_TITLES.values())
    assert len(rows) == 3
    by_order = {row["Mã đơn"]: row for row in rows}
    assert by_order["A1"]["Sản phẩm"] == "'" + FORMULA
    assert by_order["A1"]["Chi nhánh"] == "'+Hà Nội"
    assert (by_order["A2"]["Đơn giá"], by_order["A1"]["Đơn giá"]) == ("12.5", "1000")


def test_csv_with_semicolons_and_no_bom():
    content = EXPORTERS["csv"](report_of(sale(product="a;b"), separator=";", bom=False))
    assert content.startswith("Ngày;Mã đơn;".encode())
    assert '"a;b"' in content.decode()


def test_excel_holds_every_sheet_and_no_formula(report):
    book = openpyxl.load_workbook(io.BytesIO(EXPORTERS["xlsx"](report)))
    assert book.sheetnames == [
        "Tổng quan", "Theo tháng", "Danh mục", "Top sản phẩm", "Chất lượng dữ liệu", "Dữ liệu sạch",
    ]  # fmt: skip
    cells = [cell for sheet in book for row in sheet.iter_rows() for cell in row]
    assert FORMULA in [cell.value for cell in cells]
    assert not [cell.value for cell in cells if cell.data_type == "f"]
    assert book["Tổng quan"]["B2"].value == 2012.5


def test_json_and_parquet_hold_the_data_unchanged(report):
    rows = json.loads(EXPORTERS["json"](report))["rows"]
    table = pq.read_table(io.BytesIO(EXPORTERS["parquet"](report))).to_pylist()
    assert rows == table == report.rows
    assert rows[0]["product"] == FORMULA


def test_html_escapes_names_and_loads_nothing(report):
    content = EXPORTERS["html"](report).decode()
    assert "=HYPERLINK(&quot;http://evil.vn&quot;" in content
    assert "<script" not in content
    assert content.count('src="data:image/png;base64,') == content.count("src=") == 4
    assert "<b>+Hà Nội</b>" in content


def test_word_and_powerpoint_open_again(report):
    document = Document(io.BytesIO(EXPORTERS["docx"](report)))
    assert document.paragraphs[0].text == "Báo cáo doanh thu"
    assert len(document.inline_shapes) == 4
    deck = Presentation(io.BytesIO(EXPORTERS["pptx"](report)))
    titles = [slide.shapes.title.text for slide in deck.slides]
    assert titles[:2] == ["Báo cáo doanh thu", "Tổng quan"]
    assert len(titles) == 6


def test_no_embedded_workbook_in_powerpoint(report):
    names = zipfile.ZipFile(io.BytesIO(EXPORTERS["pptx"](report))).namelist()
    assert not [name for name in names if "embeddings" in name]


def test_archives(report):
    charts = {"doanh_thu_theo_thang.png", "danh_muc.png", "top_san_pham.png", "kenh_ban.png"}
    images = zipfile.ZipFile(io.BytesIO(EXPORTERS["png"](report)))
    assert set(images.namelist()) == charts
    assert images.read("danh_muc.png").startswith(b"\x89PNG")
    report.name = "thang_1"
    names = set(zipfile.ZipFile(io.BytesIO(EXPORTERS["zip"](report))).namelist())
    documents = {f"thang_1.{extension}" for extension in ("xlsx", "html", "csv", "docx", "pptx")}
    assert names == documents | {f"bieu_do/{name}" for name in charts}


def test_every_format_works_without_any_row():
    empty = report_of(sale(), filters={"branch": "Huế"})
    empty.rows = []
    assert draw_charts(empty.analysis) == []
    for export in EXPORTERS.values():
        assert export(empty)
