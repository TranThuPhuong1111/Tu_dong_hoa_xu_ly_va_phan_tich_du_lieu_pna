"""The cleaning rules of the approved HTML demo (task 2.5)."""

import datetime
import re
from collections import Counter
from dataclasses import dataclass

from .reading import Rows
from .text import PipelineError, fold, number, round_half_up

WALK_IN = "KHÁCH LẺ"
UNKNOWN_CHANNEL = "Không rõ"
OTHER_CATEGORY = "Khác"
COLUMNS = (
    "order_id", "date", "product", "category", "quantity", "unit_price", "customer_id", "channel",
)  # fmt: skip
RULES = ("vmap", "missing", "fill", "nonpos", "dedupe", "outlier")
STANDARD_VALUES = {
    "channel": {
        "online": "Online",
        "tai cua hang": "Tại cửa hàng",
        "offline": "Tại cửa hàng",
        "store": "Tại cửa hàng",
        "cua hang": "Tại cửa hàng",
    },
    "category": {
        "dien thoai": "Điện thoại",
        "laptop": "Laptop",
        "phu kien": "Phụ kiện",
        "dong ho": "Đồng hồ",
    },
}
DIFF_COLUMNS = ("date", "unit_price", "channel", "category", "customer_id")
DIFFS_PER_COLUMN = 2
# Far beyond any real sale. Larger numbers are typing mistakes and do not fit the result file.
MAX_NUMBER = 10**15


@dataclass
class Source:
    name: str
    branch: str
    column_map: dict[str, int]
    rows: Rows


def parse_money(value: str) -> float | None:
    if re.fullmatch(r"[0-9]+[.,][0-9]{1,2}", value):
        return _in_range(float(value.replace(",", ".")))
    digits = re.sub(r"[^0-9]", "", value)
    return _in_range(float(digits)) if digits else None


def parse_quantity(value: str) -> int | None:
    """'2', '2.0' and '1,0' are plain numbers, '1.200' is one thousand two hundred."""
    value = re.sub(r"\s", "", value)
    if re.fullmatch(r"-?[0-9]+([.,]0+)?", value):
        return _in_range(int(re.split("[.,]", value)[0]))
    if re.fullmatch(r"-?[0-9]{1,3}([.,][0-9]{3})+", value):
        return _in_range(int(re.sub("[.,]", "", value)))
    match = re.match(r"[+-]?([0-9]+\.?[0-9]*|\.[0-9]+)", value.replace(",", ".", 1))
    return _in_range(round_half_up(float(match[0]))) if match else None


def _in_range(value):
    return value if abs(value) <= MAX_NUMBER else None


def is_month_first(values: list[str]) -> bool:
    """Tells 03/14/2026 from 14/03/2026 by looking for a day above 12."""
    day_first = month_first = 0
    for value in values[:400]:
        parts = re.split(r"[/\-.\s]", value.strip())
        if len(parts) < 3 or len(parts[0]) == 4:
            continue
        day_first += parts[0].isdecimal() and int(parts[0]) > 12
        month_first += parts[1].isdecimal() and int(parts[1]) > 12
    return month_first > day_first


def parse_date(value: str, month_first: bool) -> str | None:
    parts = [part for part in re.split(r"[/\-.\sT]", value) if part][:3]
    if len(parts) < 3:
        return None
    if len(parts[0]) == 4:
        year, month, day = parts
    elif month_first:
        month, day, year = parts
    else:
        day, month, year = parts
    try:
        full_year = int(year) + (2000 if int(year) < 100 else 0)
        date = datetime.date(full_year, int(month), int(day))
    except (ValueError, OverflowError):
        return None
    return date.isoformat() if date.year > 1900 else None


def _display_date(iso: str) -> str:
    return "/".join(reversed(iso.split("-")))


def clean(sources: list[Source], rules: dict[str, bool]) -> tuple[list[dict], dict]:
    """Returns the clean rows, oldest first, and the figures for the "Làm sạch" screen."""
    counts: Counter = Counter()
    diffs: dict[str, dict[str, dict]] = {column: {} for column in DIFF_COLUMNS}
    result: list[dict] = []

    def note(column: str, before: str, after: str, file: str) -> None:
        examples = diffs[column]
        if len(examples) < DIFFS_PER_COLUMN and before != after and before not in examples:
            examples[before] = {"column": column, "before": before, "after": after, "file": file}

    for source in sources:
        positions = source.column_map
        month_first = is_month_first([_cell(row, positions["date"]) for row in source.rows])
        for cells in source.rows:
            row = {}
            for column in COLUMNS:
                raw = _cell(cells, positions.get(column))
                row[column] = " ".join(raw.split())
                counts["trim"] += row[column] != raw

            raw_date = row["date"]
            row["date"] = parse_date(raw_date, month_first)
            if not row["date"]:
                counts["baddate"] += 1
                continue
            if not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", raw_date):
                note("date", raw_date, _display_date(row["date"]), source.name)

            raw_price = row["unit_price"]
            row["unit_price"] = parse_money(raw_price)
            if row["unit_price"] is not None and re.search(r"[^0-9]", raw_price):
                note("unit_price", raw_price, number(row["unit_price"]), source.name)
            row["quantity"] = parse_quantity(row["quantity"])

            if rules["vmap"]:
                for column, values in STANDARD_VALUES.items():
                    standard = values.get(fold(row[column]))
                    if standard and standard != row[column]:
                        note(column, _cell(cells, positions[column]), standard, source.name)
                        counts["vmap"] += 1
                        row[column] = standard
            if rules["missing"] and (row["quantity"] is None or row["unit_price"] is None):
                counts["missing"] += 1
                continue
            if rules["fill"] and not row["customer_id"]:
                counts["fill"] += 1
                row["customer_id"] = WALK_IN
                note("customer_id", "(trống)", WALK_IN, source.name)
            row["channel"] = row["channel"] or UNKNOWN_CHANNEL
            row["category"] = row["category"] or OTHER_CATEGORY
            if rules["nonpos"] and not (row["quantity"] or 0) > 0:
                counts["nonpos"] += 1
                continue

            row["branch"] = source.branch
            row["source"] = source.name
            row["revenue"] = (row["quantity"] or 0) * (row["unit_price"] or 0)
            result.append(row)

    if rules["dedupe"]:
        unique: dict[tuple, dict] = {}
        for row in result:
            unique.setdefault((row["order_id"], fold(row["product"])), row)
        counts["dedupe"] = len(result) - len(unique)
        result = list(unique.values())

    limit = _outlier_limit([row["quantity"] or 0 for row in result])
    for row in result:
        row["outlier"] = rules["outlier"] and (row["quantity"] or 0) > limit
        counts["outlier"] += row["outlier"]
    result.sort(key=lambda row: row["date"])

    return result, {
        "rawRows": sum(len(source.rows) for source in sources),
        "cleanRows": len(result),
        "ruleCounts": {key: counts[key] for key in ("trim", *RULES, "baddate")},
        "diffs": [diff for column in DIFF_COLUMNS for diff in diffs[column].values()],
    }


def _cell(row: list[str], index: int | None) -> str:
    return row[index] if index is not None and index < len(row) else ""


def _outlier_limit(quantities: list[int]) -> float:
    if not quantities:
        return 0
    quantities.sort()
    q1, q3 = (quantities[int(p * (len(quantities) - 1))] for p in (0.25, 0.75))
    return q3 + 3 * max(q3 - q1, 1)
