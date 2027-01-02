import pytest
from conftest import ALL_RULES, NO_RULES, sale, source

from app.analysis import analyze
from app.cleaning import clean
from app.text import money, number, percent, sort_key


def analysis_of(*rows, rules=ALL_RULES, **filters):
    return analyze(clean([source(*rows)], rules)[0], filters, 1)


# The figures below were read off the approved HTML demo, given the same files.
def test_samples_match_the_approved_demo(samples):
    result = analyze(clean(samples, ALL_RULES)[0], {}, 3)
    kpi = result["kpi"]
    assert (kpi["revenue"], kpi["orders"], kpi["customers"]) == (36340216000, 2716, 180)
    assert (kpi["units"], kpi["averageOrder"]) == (5099, 13380050)
    assert result["rows"] == 2716
    assert result["outliersExcluded"]
    assert [row["branch"] for row in result["revenueByMonth"]] == ["Đà Nẵng", "Hà Nội", "TP.HCM"]
    assert result["insights"] == [
        "**TP.HCM** dẫn đầu với 44,1% doanh thu.",
        "Tháng cao nhất **03/2026** (3,69 tỷ), thấp nhất 05/2026 (2,59 tỷ).",
        "**Điện thoại** mang về nhiều doanh thu nhất (17,21 tỷ); "
        "**Phụ kiện** bán nhiều sản phẩm nhất (2.224).",
        "Nửa sau kỳ tăng **3,9%** so với nửa đầu.",
        "Top 20% khách hàng tạo **35%** doanh thu.",
    ]


def test_every_breakdown_adds_up_to_the_total(samples):
    result = analyze(clean(samples, ALL_RULES)[0], {}, 3)
    total = result["kpi"]["revenue"]
    assert sum(sum(row["values"]) for row in result["revenueByMonth"]) == total
    assert sum(item["revenue"] for item in result["revenueByCategory"]) == total
    assert sum(sum(row["values"].values()) for row in result["channelsByBranch"]) == total


def test_filters_narrow_the_figures_but_not_the_choices(samples):
    result = analyze(clean(samples, ALL_RULES)[0], {"branch": "Hà Nội", "from": "2026-09"}, 3)
    assert result["months"] == ["2026-09", "2026-10", "2026-11", "2026-12"]
    assert [row["branch"] for row in result["channelsByBranch"]] == ["Hà Nội"]
    assert result["filterOptions"]["branches"] == ["Đà Nẵng", "Hà Nội", "TP.HCM"]
    assert len(result["filterOptions"]["months"]) == 12
    assert result["insights"][0] == "Chi nhánh: **Hà Nội**."


def test_a_filter_with_no_match_gives_zeros():
    result = analysis_of(sale(), branch="Huế")
    assert (result["rows"], result["months"], result["insights"]) == (0, [], [])
    assert result["kpi"] == {
        "revenue": 0, "orders": 0, "units": 0, "averageOrder": 0, "customers": 0, "top20Share": 0,
    }  # fmt: skip


def test_outliers_and_walk_in_customers_are_left_out():
    sales = [sale(order_id=str(i), customer_id="" if i else "KH1") for i in range(8)]
    result = analysis_of(*sales, sale(order_id="big", quantity="500"))
    assert (result["kpi"]["revenue"], result["kpi"]["customers"]) == (8000, 1)
    assert result["outliersExcluded"]


def test_rows_without_figures_do_not_break_the_analysis():
    result = analysis_of(sale(), sale(quantity="", customer_id=""), rules=NO_RULES)
    assert (result["kpi"]["units"], result["kpi"]["customers"]) == (1, 1)


def test_keeps_the_eight_best_products():
    sales = [sale(order_id=str(i), product=f"SP{i}", unit_price=str(1000 + i)) for i in range(10)]
    names = [item["name"] for item in analysis_of(*sales)["topProducts"]]
    assert names == [f"SP{i}" for i in range(9, 1, -1)]


@pytest.mark.parametrize(
    ("value", "text"),
    [(27_876_543_210, "27,88 tỷ"), (3e9, "3 tỷ"), (13_380_050, "13,4 tr"), (950, "950"), (0, "0")],
)
def test_money(value, text):
    assert money(value) == text


def test_numbers_use_vietnamese_separators():
    assert (number(1234567.5), number(-1200)) == ("1.234.568", "-1.200")
    assert (percent(44.05), percent(100)) == ("44,0", "100,0")


def test_vietnamese_names_sort_like_a_dictionary():
    names = ["TP.HCM", "Đà Nẵng", "Hà Nội", "An Giang", "Ăn", "Dầu Giây", "hà nội"]
    expected = ["An Giang", "Ăn", "Dầu Giây", "Đà Nẵng", "hà nội", "Hà Nội", "TP.HCM"]
    assert sorted(names, key=sort_key) == expected
