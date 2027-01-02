import datetime
import io
import zipfile
from pathlib import Path

import pytest
from conftest import HEADER, SAMPLES, sale, workbook

from app import reading
from app.reading import guess_branch, map_columns, read_table
from app.text import PipelineError

XLS_HEADER = bytes.fromhex("D0CF11E0A1B11AE1")


def csv_bytes(*rows: list[str], separator: str = ";", encoding: str = "utf-8") -> bytes:
    return "\r\n".join(separator.join(row) for row in rows).encode(encoding)


def add_to_zip(content: bytes, name: str, data: bytes) -> bytes:
    buffer = io.BytesIO(content)
    with zipfile.ZipFile(buffer, "a", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr(name, data)
    return buffer.getvalue()


def refused(name: str, content: bytes) -> tuple[int, str]:
    with pytest.raises(PipelineError) as error:
        read_table(name, content)
    return error.value.status, error.value.message


@pytest.mark.parametrize(
    ("separator", "label"), [(";", "dấu ;"), (",", "dấu ,"), ("\t", "Tab"), ("|", "dấu |")]
)
def test_finds_the_separator(separator, label):
    table = read_table("a.csv", csv_bytes(HEADER, sale(), separator=separator))
    assert (table.kind, table.format) == ("csv", f"UTF-8 · {label}")
    assert (table.header, table.data) == (HEADER, [sale()])


@pytest.mark.parametrize(
    ("encoding", "label"),
    [("utf-8-sig", "UTF-8 BOM"), ("utf-16", "UTF-16"), ("cp1258", "Windows-1258")],
)
def test_reads_vietnamese_in_any_encoding(encoding, label):
    text = "Ma don;Ngày;Tên hàng\nA1;2026-01-01;Bếp"
    if encoding == "cp1258":
        # It has no single code for "ế", only "ê" and the tone apart.
        text = text.replace("ế", "ê\u0301")
    table = read_table("a.txt", text.encode(encoding))
    assert table.format == f"{label} · dấu ;"
    assert table.header == ["Ma don", "Ngày", "Tên hàng"]
    assert table.data == [["A1", "2026-01-01", "Bếp"]]


def test_quoted_cells_may_hold_separators_quotes_and_line_breaks():
    content = 'Mã đơn;Ngày;Sản phẩm\nA1;2026-01-01;"Ốp ""xịn""; đỏ\nsize M"'.encode()
    assert read_table("a.csv", content).data == [["A1", "2026-01-01", 'Ốp "xịn"; đỏ\nsize M']]


def test_skips_the_lines_above_the_header_and_blank_rows():
    rows = [["BÁO CÁO THÁNG 1"], ["", ""], HEADER, sale(), [""] * 8, sale(order_id="A2")]
    table = read_table("a.csv", csv_bytes(*rows))
    assert (table.junk_rows, table.header, len(table.data)) == (1, HEADER, 2)


def test_excel_cells_become_text():
    row = ["A1", datetime.datetime(2026, 3, 15, 8, 30), "Ốp lưng", 2, 1234.567, 21990000, True, None]
    table = read_table("a.xlsx", workbook([HEADER, row]))
    assert (table.kind, table.format) == ("xls", "Excel · 1 sheet")
    assert table.data == [["A1", "2026-03-15", "Ốp lưng", "2", "1234.57", "21990000", "TRUE"]]


def test_joins_sheets_whose_columns_are_in_another_order():
    first = [["Mã đơn", "Ngày", "Sản phẩm"], ["A1", "2026-01-01", "Sạc"]]
    second = [["Quý 2"], ["Sản phẩm", "Mã đơn", "Ngày"], ["Cáp", "A2", "2026-04-01"]]
    table = read_table("a.xlsx", workbook(first, [], second))
    assert table.format == "Excel · 2 sheet"
    assert table.data == [["A1", "2026-01-01", "Sạc"], ["A2", "2026-04-01", "Cáp"]]


def test_reads_the_old_excel_format():
    table = read_table("a.xls", (Path(__file__).parent / "data" / "hai_sheet.xls").read_bytes())
    assert table.format == "Excel · 2 sheet"
    assert table.data == [
        ["A1", "2026-03-15", "Ốp lưng", "2", "150000.5"],
        ["A2", "2026-03-16", "Sạc", "1", "99000"],
    ]


def test_maps_columns_whatever_their_accents_and_case():
    assert map_columns(["ORDER_ID", "ghi chú", "Ngày  Bán", "sl", "Số lượng"]) == {
        "order_id": 0,
        "date": 2,
        "quantity": 3,
    }


@pytest.mark.parametrize(
    ("name", "branch"),
    [
        ("ban_hang_HaNoi_2026.csv", "Hà Nội"),
        ("Sales_HCM_2026.xlsx", "TP.HCM"),
        ("sài gòn t1.xls", "TP.HCM"),
        ("DaNang_sales.xlsx", "Đà Nẵng"),
        ("can_tho-01.csv", "can tho 01"),
    ],
)
def test_guesses_the_branch(name, branch):
    assert guess_branch(name) == branch


@pytest.mark.parametrize(
    ("name", "content"),
    [
        ("a.csv", b"MZ\x90\x00\x03\x00"),
        ("a.xlsx", b"ma_don;ngay"),
        ("a.xls", b"ma_don;ngay"),
        ("a.xls", XLS_HEADER + bytes(5000)),
    ],
)
def test_refuses_content_that_does_not_match_the_name(name, content):
    extension = name.partition(".")[2]
    assert refused(name, content) == (415, f"Nội dung file không đúng định dạng .{extension}.")


def test_refuses_other_file_types():
    for name in ("a.xlsm", "a.exe", "a"):
        message = "Chỉ nhận file .csv, .txt, .xlsx, .xls."
        assert refused(name, workbook([HEADER])) == (415, message)


@pytest.mark.parametrize(
    ("name", "content"),
    [
        ("a.xlsx", add_to_zip(workbook([HEADER]), "xl/vbaProject.bin", b"x")),
        ("a.xlsx", add_to_zip(workbook([HEADER]), "XL/MacroSheets/sheet1.xml", b"x")),
        ("a.xls", XLS_HEADER + "_VBA_PROJECT".encode("utf-16-le")),
    ],
)
def test_refuses_macros(name, content):
    assert refused(name, content) == (415, "File có macro. Hãy lưu lại dạng .xlsx rồi tải lên.")


def test_refuses_a_zip_bomb_and_too_many_rows(monkeypatch):
    monkeypatch.setattr(reading, "MAX_UNZIPPED", 100_000)
    bomb = add_to_zip(workbook([HEADER]), "xl/media/image1.png", bytes(100_000))
    assert refused("a.xlsx", bomb) == (413, "File quá lớn sau khi giải nén.")

    monkeypatch.setattr(reading, "MAX_ROWS", 10)
    message = "File có quá nhiều dòng. Tối đa 10 dòng."
    assert refused("a.csv", csv_bytes(HEADER, *[sale()] * 60)) == (413, message)


def test_an_xml_entity_attack_is_refused():
    entities = '<!DOCTYPE x [<!ENTITY a "aaaa"><!ENTITY b "&a;&a;">]>'
    buffer = io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(workbook([HEADER]))) as old, zipfile.ZipFile(buffer, "w") as new:
        for entry in old.namelist():
            data = old.read(entry)
            if entry == "xl/workbook.xml":
                data = entities.encode() + data.partition(b"?>")[2]
            new.writestr(entry, data)
    assert refused("a.xlsx", buffer.getvalue())[0] == 415


def test_refuses_an_empty_file():
    assert refused("a.csv", b"\n ; \n") == (400, "File không có dữ liệu.")
    assert refused("a.xlsx", workbook([])) == (400, "File không có dữ liệu.")


def test_reads_the_sample_files():
    table = read_table(
        "ban_hang_HaNoi_2026.csv", (SAMPLES / "ban_hang_HaNoi_2026.csv").read_bytes()
    )
    assert table.format == "UTF-8 BOM · dấu ;"
    assert len(map_columns(table.header)) == 8
