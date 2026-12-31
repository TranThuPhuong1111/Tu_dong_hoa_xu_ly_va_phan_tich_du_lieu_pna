"""The four charts of the "Phân tích" screen as PNG images, for the reports."""

import io

import matplotlib
from matplotlib.figure import Figure

from .text import month_label, money

# Names come from users' files, where "$" is not the start of a formula.
matplotlib.rcParams.update({"text.parse_math": False, "font.size": 9, "axes.edgecolor": "#eef0f3"})
PALETTE = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"]
MUTED = "#5f6672"
MAX_LABEL = 18


def draw_charts(analysis: dict) -> list[tuple[str, str, bytes]]:
    """(file name, title, PNG) for each chart. Empty when a filter leaves no data."""
    if not analysis["rows"]:
        return []
    return [
        ("doanh_thu_theo_thang", "Doanh thu theo tháng", _lines(analysis)),
        ("danh_muc", "Doanh thu theo danh mục", _bars(analysis["revenueByCategory"])),
        ("top_san_pham", "Top sản phẩm", _bars(analysis["topProducts"])),
        ("kenh_ban", "Cơ cấu kênh bán", _stacks(analysis)),
    ]


def _axes(width: float, height: float):
    axes = Figure(figsize=(width, height), dpi=200, layout="constrained").add_subplot()
    axes.spines[["top", "right"]].set_visible(False)
    axes.tick_params(length=0, labelcolor=MUTED)
    return axes


def _png(axes) -> bytes:
    buffer = io.BytesIO()
    axes.figure.savefig(buffer, format="png")
    return buffer.getvalue()


def _short(name: str) -> str:
    return name if len(name) <= MAX_LABEL else name[: MAX_LABEL - 1] + "…"


def _lines(analysis: dict) -> bytes:
    axes = _axes(7.2, 2.8)
    branches = analysis["filterOptions"]["branches"]
    months = [month_label(month) for month in analysis["months"]]
    for series in analysis["revenueByMonth"]:
        # A branch keeps its color whatever the filter.
        color = PALETTE[branches.index(series["branch"]) % len(PALETTE)]
        axes.plot(months, series["values"], color=color, marker="o", label=_short(series["branch"]))
    axes.set_ylim(bottom=0)
    axes.yaxis.set_major_formatter(lambda value, _: money(float(value)))
    axes.grid(axis="y", color="#eef0f3")
    axes.set_xticks(axes.get_xticks()[:: -(-len(months) // 12)])
    axes.tick_params(axis="x", labelsize=7)
    if len(analysis["revenueByMonth"]) > 1:
        axes.legend(loc="center left", bbox_to_anchor=(1, 0.5), frameon=False)
    return _png(axes)


def _bars(items: list[dict]) -> bytes:
    axes = _axes(5.2, 0.5 + 0.34 * len(items))
    bars = axes.barh(range(len(items)), [item["revenue"] for item in items], color=PALETTE[0])
    axes.bar_label(bars, [money(item["revenue"]) for item in items], padding=4, color=MUTED)
    axes.set_yticks(range(len(items)), [_short(item["name"]) for item in items])
    axes.invert_yaxis()
    axes.margins(x=0.18)
    axes.set_xticks([])
    axes.spines["bottom"].set_visible(False)
    return _png(axes)


def _stacks(analysis: dict) -> bytes:
    rows = analysis["channelsByBranch"]
    axes = _axes(7.2, 0.9 + 0.34 * len(rows))
    used = {channel for row in rows for channel in row["values"]}
    channels = [name for name in analysis["filterOptions"]["channels"] if name in used]
    left = [0.0] * len(rows)
    for index, channel in enumerate(channels):
        shares = [
            row["values"].get(channel, 0) / (sum(row["values"].values()) or 1) * 100 for row in rows
        ]
        bars = axes.barh(
            range(len(rows)), shares, left=left, color=PALETTE[3 + index % 5], label=_short(channel)
        )
        labels = [f"{share:.0f}%" if share > 5 else "" for share in shares]
        axes.bar_label(bars, labels, label_type="center")
        left = [start + share for start, share in zip(left, shares)]
    axes.set_yticks(range(len(rows)), [_short(row["branch"]) for row in rows])
    axes.invert_yaxis()
    axes.set_xticks([])
    axes.spines[["left", "bottom"]].set_visible(False)
    axes.legend(loc="lower left", bbox_to_anchor=(0, 1), ncols=4, frameon=False)
    return _png(axes)
