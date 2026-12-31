import pytest
from conftest import ALL_RULES, NO_RULES, sale, source

from app.cleaning import WALK_IN, clean, is_month_first, parse_date, parse_money, parse_quantity


@pytest.mark.parametrize(
    ("text", "value"),
    [
        ("21.990.000 đ", 21990000),
        ("21,990,000", 21990000),
        ("342.000đ", 342000),
        ("12.5", 12.5),
        ("12,50", 12.5),
        ("miễn phí", None),
        ("", None),
        ("9" * 30, None),
    ],
)
def test_parse_money(text, value):
    assert parse_money(text) == value


@pytest.mark.parametrize(
    ("text", "value"),
    [
        ("2", 2), ("2.0", 2), ("1,0", 1), ("-3", -3), ("1.200", 1200), ("1,200,000", 1200000),
        ("3.6", 4), ("2 cái", 2), ("hai", None), ("", None),
    ],
)  # fmt: skip
def test_parse_quantity(text, value):
    assert parse_quantity(text) == value


@pytest.mark.parametrize(
    ("text", "month_first", "value"),
    [
        ("2026-03-05", False, "2026-03-05"),
        ("2026-03-05T08:30:00", True, "2026-03-05"),
        ("5/3/26", False, "2026-03-05"),
        ("03/14/2026", True, "2026-03-14"),
        ("14.03.2026", False, "2026-03-14"),
        ("30/02/2026", False, None),
        ("03/14/2026", False, None),
        ("hôm qua", False, None),
    ],
)
def test_parse_date(text, month_first, value):
    assert parse_date(text, month_first) == value


def test_tells_american_dates_from_vietnamese_ones():
    assert is_month_first(["01/02/2026", "03/14/2026"])
    assert not is_month_first(["01/02/2026", "14/03/2026"])
    assert not is_month_first(["2026-03-14", "01/02/2026", ""])


def test_date_order_is_decided_per_file():
    american = source(sale(date="03/14/2026"), sale(order_id="A2", date="02/01/2026"), name="us.csv")
    vietnamese = source(sale(order_id="B1", date="02/01/2026"), name="vn.csv")
    rows, _ = clean([american, vietnamese], ALL_RULES)
    dates = {row["order_id"]: row["date"] for row in rows}
    assert dates == {"A1": "2026-03-14", "A2": "2026-02-01", "B1": "2026-01-02"}


def test_rules_change_values_and_are_counted():
    rows, summary = clean(
        [source(sale(product="  Ốp   lưng ", category="PHU_KIEN", channel="store", customer_id=" "))],
        ALL_RULES,
    )
    assert rows[0] == {
        "order_id": "A1", "date": "2026-01-15", "product": "Ốp lưng", "category": "Phụ kiện",
        "quantity": 1, "unit_price": 1000, "customer_id": WALK_IN, "channel": "Tại cửa hàng",
        "branch": "Hà Nội", "source": "test.csv", "revenue": 1000, "outlier": False,
    }  # fmt: skip
    assert summary["ruleCounts"] == {
        "trim": 2, "vmap": 2, "missing": 0, "fill": 1, "nonpos": 0, "dedupe": 0, "outlier": 0,
        "baddate": 0,
    }  # fmt: skip


def test_rules_drop_rows_and_are_counted():
    rows, summary = clean(
        [
            source(
                sale(),
                sale(product="IPHONE 15"),
                sale(product="Sạc"),
                sale(order_id="A2", quantity=""),
                sale(order_id="A3", unit_price="?"),
                sale(order_id="A4", quantity="0"),
                sale(order_id="A5", quantity="-2"),
                sale(order_id="A6", date="không rõ"),
            )
        ],
        ALL_RULES,
    )
    assert [(row["order_id"], row["product"]) for row in rows] == [
        ("A1", "iPhone 15"),
        ("A1", "Sạc"),
    ]
    assert (summary["rawRows"], summary["cleanRows"]) == (8, 2)
    counts = summary["ruleCounts"]
    assert [counts[key] for key in ("dedupe", "missing", "nonpos", "baddate")] == [1, 2, 2, 1]


def test_rules_that_are_off_leave_the_rows_alone():
    rows, summary = clean(
        [
            source(
                sale(channel="ONLINE", customer_id="", category=""),
                sale(quantity="-1", channel=""),
                sale(quantity="", unit_price=""),
            )
        ],
        NO_RULES,
    )
    assert [row["quantity"] for row in rows] == [1, -1, None]
    assert [row["revenue"] for row in rows] == [1000, -1000, 0]
    assert (rows[0]["channel"], rows[0]["customer_id"], rows[0]["category"]) == ("ONLINE", "", "Khác")
    assert rows[1]["channel"] == "Không rõ"
    assert not any(summary["ruleCounts"].values())


def test_marks_outliers_but_keeps_them():
    # Q1 = Q3 = 2, so anything above 2 + 3 * 1 is out.
    quantities = ["2"] * 8 + ["5", "6"]
    sales = [sale(order_id=str(i), quantity=q) for i, q in enumerate(quantities)]
    rows, summary = clean([source(*sales)], ALL_RULES)
    assert [row["quantity"] for row in rows if row["outlier"]] == [6]
    assert (summary["cleanRows"], summary["ruleCounts"]["outlier"]) == (10, 1)
    rows, _ = clean([source(*sales)], {**ALL_RULES, "outlier": False})
    assert not any(row["outlier"] for row in rows)


def test_examples_show_at_most_two_different_values_per_column():
    prices = ["1.000đ", "1.000đ", "2.000đ", "3.000đ", "4000"]
    _, summary = clean(
        [source(*(sale(order_id=str(i), unit_price=p) for i, p in enumerate(prices)))], ALL_RULES
    )
    assert summary["diffs"] == [
        {"column": "unit_price", "before": "1.000đ", "after": "1.000", "file": "test.csv"},
        {"column": "unit_price", "before": "2.000đ", "after": "2.000", "file": "test.csv"},
    ]


def test_short_rows_and_no_rows_at_all():
    rows, summary = clean([source(["A1", "2026-01-15"]), source()], ALL_RULES)
    assert (rows, summary["rawRows"], summary["ruleCounts"]["missing"]) == ([], 1, 1)


# The figures below were read off the approved HTML demo, given the same files.
def test_samples_match_the_approved_demo(samples):
    rows, summary = clean(samples, ALL_RULES)
    assert (summary["rawRows"], summary["cleanRows"]) == (2872, 2717)
    assert summary["ruleCounts"] == {
        "trim": 3044, "vmap": 2359, "missing": 45, "fill": 88, "nonpos": 39, "dedupe": 71,
        "outlier": 1, "baddate": 0,
    }  # fmt: skip
    assert [row["date"] for row in rows] == sorted(row["date"] for row in rows)


def test_samples_match_the_approved_demo_with_every_rule_off(samples):
    rows, summary = clean(samples, NO_RULES)
    assert summary["cleanRows"] == 2872
    assert sum(row["revenue"] for row in rows) == 38067370000
