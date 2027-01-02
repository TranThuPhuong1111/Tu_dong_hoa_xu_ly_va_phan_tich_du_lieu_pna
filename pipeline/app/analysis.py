"""The figures behind the "Phân tích" screen and the reports (task 2.6)."""

from collections import defaultdict

from .cleaning import WALK_IN
from .text import money, month_label, number, percent, round_half_up, sort_key, whole

TOP_PRODUCTS = 8
FILTERS = ("branch", "category", "channel")


def select(rows: list[dict], filters: dict[str, str]) -> list[dict]:
    """The rows a filter leaves over. Outliers never count towards the figures."""
    wanted = [(key, filters[key]) for key in FILTERS if filters.get(key)]
    first_month = filters.get("from") or ""
    return [
        row
        for row in rows
        if not row["outlier"]
        and row["date"][:7] >= first_month
        and all(row[key] == value for key, value in wanted)
    ]


def _revenue_by(rows: list[dict], key: str) -> list[tuple[str, float]]:
    totals: dict[str, float] = defaultdict(float)
    for row in rows:
        totals[row[key]] += row["revenue"]
    return sorted(totals.items(), key=lambda item: -item[1])


def analyze(rows: list[dict], filters: dict[str, str], file_count: int) -> dict:
    """`rows` are all the clean rows of a job."""
    chosen = select(rows, filters)
    revenue = sum(row["revenue"] for row in chosen)
    orders = len({row["order_id"] for row in chosen})
    units = sum(row["quantity"] or 0 for row in chosen)
    months = sorted({row["date"][:7] for row in chosen})
    branches = sorted({row["branch"] for row in chosen}, key=sort_key)

    by_month: dict[tuple, float] = defaultdict(float)
    by_channel: dict[str, dict[str, float]] = {branch: defaultdict(float) for branch in branches}
    for row in chosen:
        by_month[row["branch"], row["date"][:7]] += row["revenue"]
        by_channel[row["branch"]][row["channel"]] += row["revenue"]

    named = [row for row in chosen if row["customer_id"] and row["customer_id"] != WALK_IN]
    customers = _revenue_by(named, "customer_id")
    best = customers[: max(1, len(customers) // 5)]
    top_share = sum(v for _, v in best) / (sum(v for _, v in customers) or 1) * 100
    categories = _revenue_by(chosen, "category")

    def options(key: str) -> list[str]:
        return sorted({row[key] for row in rows}, key=sort_key)

    def named_revenue(items: list[tuple[str, float]]) -> list[dict]:
        return [{"name": name, "revenue": whole(value)} for name, value in items]

    return {
        "rows": len(chosen),
        "fileCount": file_count,
        "outliersExcluded": any(row["outlier"] for row in rows),
        "filterOptions": {
            "months": sorted({row["date"][:7] for row in rows}),
            "branches": options("branch"),
            "categories": options("category"),
            "channels": options("channel"),
        },
        "kpi": {
            "revenue": whole(revenue),
            "orders": orders,
            "units": units,
            "averageOrder": round_half_up(revenue / (orders or 1)),
            "customers": len(customers),
            "top20Share": top_share,
        },
        "months": months,
        "revenueByMonth": [
            {"branch": branch, "values": [whole(by_month[branch, month]) for month in months]}
            for branch in branches
        ],
        "revenueByCategory": named_revenue(categories),
        "topProducts": named_revenue(_revenue_by(chosen, "product")[:TOP_PRODUCTS]),
        "channelsByBranch": [
            {"branch": b, "values": {channel: whole(v) for channel, v in by_channel[b].items()}}
            for b in branches
        ],
        "insights": _insights(chosen, months, categories, len(customers), top_share),
    }


def _insights(
    rows: list[dict],
    months: list[str],
    categories: list[tuple[str, float]],
    customers: int,
    top_share: float,
) -> list[str]:
    """Plain text where **...** means bold."""
    if not rows:
        return []
    branches = _revenue_by(rows, "branch")
    totals = dict(_revenue_by([{**row, "month": row["date"][:7]} for row in rows], "month"))
    units: dict[str, int] = defaultdict(int)
    for row in rows:
        units[row["category"]] += row["quantity"] or 0
    most_sold = max(units, key=units.__getitem__)

    leader, leader_revenue = branches[0]
    lines = []
    if len(branches) > 1:
        share = leader_revenue / (sum(v for _, v in branches) or 1) * 100
        lines.append(f"**{leader}** dẫn đầu với {percent(share)}% doanh thu.")
    else:
        lines.append(f"Chi nhánh: **{leader}**.")
    if len(months) > 1:
        high = max(months, key=totals.__getitem__)
        low = min(months, key=totals.__getitem__)
        lines.append(
            f"Tháng cao nhất **{month_label(high)}** ({money(totals[high])}), "
            f"thấp nhất {month_label(low)} ({money(totals[low])})."
        )
    category, category_revenue = categories[0]
    line = f"**{category}** mang về nhiều doanh thu nhất ({money(category_revenue)})"
    if most_sold != category:
        line += f"; **{most_sold}** bán nhiều sản phẩm nhất ({number(units[most_sold])})"
    lines.append(line + ".")
    if len(months) >= 4:
        half = len(months) // 2
        before = sum(totals[month] for month in months[:half])
        after = sum(totals[month] for month in months[half:])
        change = (after - before) / before * 100 if before else 0
        word = "tăng" if change >= 0 else "giảm"
        lines.append(f"Nửa sau kỳ {word} **{percent(abs(change))}%** so với nửa đầu.")
    if customers:
        lines.append(f"Top 20% khách hàng tạo **{round_half_up(top_share)}%** doanh thu.")
    return lines
