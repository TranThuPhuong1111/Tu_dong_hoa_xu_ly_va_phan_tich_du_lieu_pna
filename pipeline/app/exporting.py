"""Turns the result of a job into files to download (tasks 2.7 and 5.3)."""

import base64
import csv
import datetime
import html
import io
import json
import re
import zipfile
from collections.abc import Callable
from dataclasses import dataclass

import openpyxl
import pyarrow as pa
import pyarrow.parquet as pq
from docx import Document
from docx.shared import Inches as DocxInches
from openpyxl.cell import WriteOnlyCell
from openpyxl.utils import get_column_letter
from pptx import Presentation
from pptx.util import Inches, Pt

from .charts import draw_charts
from .text import money, number, whole

COLUMN_TITLES = {
    "date": "Ngày",
    "order_id": "Mã đơn",
    "branch": "Chi nhánh",
    "product": "Sản phẩm",
    "category": "Danh mục",
    "quantity": "Số lượng",
    "unit_price": "Đơn giá",
    "revenue": "Doanh thu",
    "customer_id": "Mã KH",
    "channel": "Kênh",
    "source": "File nguồn",
    "outlier": "Ngoại lai",
}
RULE_TITLES = {
    "trim": "Cắt khoảng trắng thừa",
    "vmap": "Chuẩn hóa danh mục & kênh bán",
    "missing": "Bỏ dòng thiếu số lượng / đơn giá",
    "fill": 'Điền mã KH trống = "KHÁCH LẺ"',
    "nonpos": "Bỏ số lượng ≤ 0",
    "dedupe": "Bỏ dòng trùng",
    "outlier": "Loại ngoại lai khỏi phân tích",
}
SCHEMA = pa.schema(
    [
        ("date", pa.string()),
        ("order_id", pa.string()),
        ("branch", pa.string()),
        ("product", pa.string()),
        ("category", pa.string()),
        ("quantity", pa.int64()),
        ("unit_price", pa.float64()),
        ("revenue", pa.float64()),
        ("customer_id", pa.string()),
        ("channel", pa.string()),
        ("source", pa.string()),
        ("outlier", pa.bool_()),
    ]
)
# A fixed offset, since Windows has no time zone database for Python.
VIETNAM_TIME = datetime.timezone(datetime.timedelta(hours=7))
TITLE = "Báo cáo doanh thu"
IN_ZIP = ("xlsx", "html", "csv", "docx", "pptx")


@dataclass
class Report:
    rows: list[dict]
    analysis: dict
    # What the cleaning did: rules, rawRows, cleanRows, ruleCounts.
    cleaning: dict
    name: str = "bao_cao_doanh_thu"
    separator: str = ","
    bom: bool = True


Table = tuple[str, list[str], list[list]]


def to_parquet(rows: list[dict]) -> bytes:
    buffer = io.BytesIO()
    pq.write_table(pa.Table.from_pylist(rows, schema=SCHEMA), buffer)
    return buffer.getvalue()


def row_json(row: dict) -> dict:
    return {key: whole(row[key]) for key in COLUMN_TITLES}


def safe_csv(value: object) -> object:
    """Excel runs text that starts like a formula. A quote in front makes it plain text."""
    if isinstance(value, str) and re.match(r" *[=+\-@\t\r\n]", value):
        return "'" + value
    return value


def _data_table(report: Report) -> list[list]:
    def cell(row: dict, key: str) -> object:
        return ("x" if row[key] else "") if key == "outlier" else whole(row[key])

    body = [[cell(row, key) for key in COLUMN_TITLES] for row in report.rows]
    return [list(COLUMN_TITLES.values()), *body]


def _csv(report: Report) -> bytes:
    buffer = io.StringIO(newline="")
    writer = csv.writer(buffer, delimiter=report.separator, lineterminator="\r\n")
    for row in _data_table(report):
        writer.writerow([safe_csv(value) for value in row])
    return buffer.getvalue().encode("utf-8-sig" if report.bom else "utf-8")


def _json(report: Report) -> bytes:
    rows = [row_json(row) for row in report.rows]
    return json.dumps({"rows": rows}, ensure_ascii=False).encode()


def _parquet(report: Report) -> bytes:
    return to_parquet(report.rows)


def _branch_totals(report: Report) -> list[tuple[str, float]]:
    totals = [(row["branch"], sum(row["values"])) for row in report.analysis["revenueByMonth"]]
    return sorted(totals, key=lambda item: -item[1])


def _cleaning_log(report: Report) -> list[list]:
    cleaning = report.cleaning
    used = [key for key in RULE_TITLES if key == "trim" or cleaning["rules"][key]]
    return [
        ["Dòng thô", cleaning["rawRows"]],
        *([RULE_TITLES[key], cleaning["ruleCounts"][key]] for key in used),
        ["Dòng sạch", cleaning["cleanRows"]],
    ]


def _xlsx(report: Report) -> bytes:
    analysis, kpi = report.analysis, report.analysis["kpi"]
    series = analysis["revenueByMonth"]
    by_month = [
        [month, *values, sum(values)]
        for month, *values in zip(analysis["months"], *(row["values"] for row in series))
    ]
    sheets = {
        "Tổng quan": [
            ["Chỉ số", "Giá trị"],
            ["Doanh thu (VND)", kpi["revenue"]],
            ["Số đơn hàng", kpi["orders"]],
            ["Giá trị TB/đơn", kpi["averageOrder"]],
            ["Khách hàng có mã", kpi["customers"]],
            ["Số dòng", len(report.rows)],
        ],
        "Theo tháng": [["Tháng", *(row["branch"] for row in series), "Tổng"], *by_month],
        "Danh mục": [
            ["Danh mục", "Doanh thu"],
            *([item["name"], item["revenue"]] for item in analysis["revenueByCategory"]),
        ],
        "Top sản phẩm": [
            ["Sản phẩm", "Doanh thu"],
            *([item["name"], item["revenue"]] for item in analysis["topProducts"]),
        ],
        "Chất lượng dữ liệu": [["Bước", "Số dòng"], *_cleaning_log(report)],
        "Dữ liệu sạch": _data_table(report),
    }
    book = openpyxl.Workbook(write_only=True)
    for title, rows in sheets.items():
        sheet = book.create_sheet(title)
        for index, column in enumerate(zip(*rows[:200])):
            width = max(len(str(value if value is not None else "")) for value in column) + 2
            letter = get_column_letter(index + 1)
            sheet.column_dimensions[letter].width = min(40, max(10, width))
        for row in rows:
            sheet.append([_text_cell(sheet, value) for value in row])
    buffer = io.BytesIO()
    book.save(buffer)
    return buffer.getvalue()


def _text_cell(sheet, value: object) -> object:
    """openpyxl writes text starting with "=" as a formula unless told otherwise."""
    if not isinstance(value, str) or not value.startswith("="):
        return value
    cell = WriteOnlyCell(sheet, value)
    cell.data_type = "s"
    return cell


def _kpis(report: Report) -> list[tuple[str, str]]:
    kpi = report.analysis["kpi"]
    return [
        ("Doanh thu", money(kpi["revenue"])),
        ("Số đơn", number(kpi["orders"])),
        ("TB / đơn", money(kpi["averageOrder"])),
        ("Khách hàng", number(kpi["customers"])),
    ]


def _summary_tables(report: Report) -> list[Table]:
    revenue = report.analysis["kpi"]["revenue"] or 1
    return [
        (
            "Theo chi nhánh",
            ["Chi nhánh", "Doanh thu", "Tỷ trọng"],
            [[b, number(v), f"{v / revenue * 100:.1f}%"] for b, v in _branch_totals(report)],
        ),
        (
            "Top sản phẩm",
            ["Sản phẩm", "Doanh thu"],
            [[p["name"], number(p["revenue"])] for p in report.analysis["topProducts"]],
        ),
        (
            "Nhật ký làm sạch",
            ["Bước", "Số dòng"],
            [[step, number(count)] for step, count in _cleaning_log(report)],
        ),
    ]


def _subtitle(report: Report) -> str:
    now = datetime.datetime.now(VIETNAM_TIME)
    return (
        f"Tạo {now:%H:%M %d/%m/%Y} · {number(report.analysis['rows'])} dòng · "
        f"{report.analysis['fileCount']} file nguồn"
    )


def _bold_parts(text: str) -> list[tuple[str, bool]]:
    """'**Laptop** dẫn đầu' -> [('Laptop', True), (' dẫn đầu', False)]"""
    return [(part, bool(i % 2)) for i, part in enumerate(text.split("**")) if part]


STYLE = """body{font-family:system-ui,Segoe UI,sans-serif;color:#16181d;max-width:900px;margin:32px auto;padding:0 20px}
h1{margin:0}.s{color:#5f6672}.k{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin:18px 0}.k div{border:1px solid #e3e6eb;border-radius:10px;padding:10px 12px;color:#5f6672;font-size:13px}.k b{display:block;font-size:20px;color:#16181d}
table{border-collapse:collapse;width:100%;font-size:13px;margin:8px 0 18px}td,th{border-bottom:1px solid #eef0f3;padding:6px 8px;text-align:left}th{background:#f8f9fb}.r{text-align:right}img{width:100%;height:auto;margin:6px 0 16px}
@media print{body{margin:0}img,table{break-inside:avoid}}"""


def _html(report: Report) -> bytes:
    def line(tag: str, cells: list) -> str:
        return "".join(
            f"<{tag}{' class="r"' if i else ''}>{html.escape(str(cell))}</{tag}>"
            for i, cell in enumerate(cells)
        )

    def insight(text: str) -> str:
        parts = [(html.escape(part), bold) for part, bold in _bold_parts(text)]
        return "".join(f"<b>{part}</b>" if bold else part for part, bold in parts)

    kpis = "".join(f"<div><b>{value}</b>{label}</div>" for label, value in _kpis(report))
    insights = "".join(f"<li>{insight(text)}</li>" for text in report.analysis["insights"])
    charts = "".join(
        f'<img alt="{title}" src="data:image/png;base64,{base64.b64encode(png).decode()}">'
        for _, title, png in draw_charts(report.analysis)
    )
    tables = "".join(
        f"<h2>{title}</h2><table><tr>{line('th', head)}</tr>"
        + "".join(f"<tr>{line('td', row)}</tr>" for row in rows)
        + "</table>"
        for title, head, rows in _summary_tables(report)
    )
    return (
        f'<!DOCTYPE html><html lang="vi"><meta charset="utf-8"><title>{TITLE}</title>'
        f'<style>{STYLE}</style><h1>{TITLE}</h1><p class="s">{_subtitle(report)}</p>'
        f'<div class="k">{kpis}</div><h2>Nhận định</h2><ul>{insights}</ul>'
        f"<h2>Biểu đồ</h2>{charts}{tables}</html>"
    ).encode()


def _docx(report: Report) -> bytes:
    document = Document()

    def add_table(head: list[str], rows: list[list]) -> None:
        table = document.add_table(rows=0, cols=len(head), style="Light Grid Accent 1")
        for row in (head, *rows):
            for cell, value in zip(table.add_row().cells, row):
                cell.text = str(value)

    document.add_heading(TITLE, 0)
    document.add_paragraph(_subtitle(report))
    add_table(["Chỉ số", "Giá trị"], [list(kpi) for kpi in _kpis(report)])
    document.add_heading("Nhận định", 1)
    for text in report.analysis["insights"]:
        paragraph = document.add_paragraph(style="List Bullet")
        for part, bold in _bold_parts(text):
            paragraph.add_run(part).bold = bold
    for _, title, png in draw_charts(report.analysis):
        document.add_heading(title, 1)
        document.add_picture(io.BytesIO(png), width=DocxInches(6))
    for title, head, rows in _summary_tables(report):
        document.add_heading(title, 1)
        add_table(head, rows)
    buffer = io.BytesIO()
    document.save(buffer)
    return buffer.getvalue()


def _pptx(report: Report) -> bytes:
    deck = Presentation()
    title_layout, text_layout, title_only = (deck.slide_layouts[i] for i in (0, 1, 5))

    slide = deck.slides.add_slide(title_layout)
    slide.shapes.title.text = TITLE
    slide.placeholders[1].text = _subtitle(report)

    slide = deck.slides.add_slide(text_layout)
    slide.shapes.title.text = "Tổng quan"
    frame = slide.placeholders[1].text_frame
    lines = [f"{label}: **{value}**" for label, value in _kpis(report)]
    for index, text in enumerate(lines + report.analysis["insights"]):
        paragraph = frame.add_paragraph() if index else frame.paragraphs[0]
        for part, bold in _bold_parts(text):
            run = paragraph.add_run()
            run.text, run.font.bold, run.font.size = part, bold, Pt(18)

    # Pictures, because a native chart hides an Excel file that can carry formulas.
    for _, title, png in draw_charts(report.analysis):
        slide = deck.slides.add_slide(title_only)
        slide.shapes.title.text = title
        area_width, area_height = Inches(9), Inches(5.2)
        picture = slide.shapes.add_picture(io.BytesIO(png), Inches(0.5), Inches(1.8), area_width)
        if picture.height > area_height:
            picture.width = int(picture.width * area_height / picture.height)
            picture.height = area_height
            picture.left = (deck.slide_width - picture.width) // 2
    buffer = io.BytesIO()
    deck.save(buffer)
    return buffer.getvalue()


def _archive(files: list[tuple[str, bytes]]) -> bytes:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        for name, content in files:
            archive.writestr(name, content)
    return buffer.getvalue()


def _chart_files(report: Report) -> list[tuple[str, bytes]]:
    return [(f"{name}.png", png) for name, _, png in draw_charts(report.analysis)]


def _png(report: Report) -> bytes:
    return _archive(_chart_files(report))


def _zip(report: Report) -> bytes:
    documents = [(f"{report.name}.{id_}", EXPORTERS[id_](report)) for id_ in IN_ZIP]
    charts = [(f"bieu_do/{name}", png) for name, png in _chart_files(report)]
    return _archive(documents + charts)


EXPORTERS: dict[str, Callable[[Report], bytes]] = {
    "xlsx": _xlsx,
    "csv": _csv,
    "json": _json,
    "html": _html,
    "docx": _docx,
    "pptx": _pptx,
    "parquet": _parquet,
    "png": _png,
    "zip": _zip,
}
