"""Vietnamese text helpers. They give the same results as the approved HTML demo."""

import math
import re
import unicodedata
from decimal import ROUND_HALF_UP, Decimal


class PipelineError(Exception):
    """`message` is Vietnamese and is shown to the user as is."""

    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status
        self.message = message


def fold(value: str) -> str:
    """'Đơn_giá ' -> 'don gia', so that names match whatever their accents and case."""
    plain = "".join(c for c in unicodedata.normalize("NFD", value) if not "\u0300" <= c <= "\u036f")
    plain = plain.replace("đ", "d").replace("Đ", "D").lower().replace("_", " ")
    return " ".join(plain.split())


_LETTERS = "aăâbcdđeêfghijklmnoôơpqrstuưvwxyz"
_TONES = "\u0300\u0309\u0303\u0301\u0323"


def sort_key(value: str) -> tuple:
    """Vietnamese dictionary order: letters first, then tones, then upper and lower case."""
    letters, tones = [], []
    for char in unicodedata.normalize("NFC", value.lower()):
        marks = unicodedata.normalize("NFD", char)
        tone = next((_TONES.index(m) + 1 for m in marks if m in _TONES), 0)
        base = unicodedata.normalize("NFC", "".join(m for m in marks if m not in _TONES))
        position = _LETTERS.find(base)
        letters.append((1, position, "") if position >= 0 else (0, 0, base))
        tones.append(tone)
    return letters, tones, value.swapcase()


def round_half_up(value: float) -> int:
    return math.floor(value + 0.5)


def whole(value: float | None) -> float | int | None:
    """21990000.0 -> 21990000. Prices are whole numbers unless the file says otherwise."""
    return int(value) if isinstance(value, float) and value.is_integer() else value


def number(value: float | None, decimals: int = 0) -> str:
    """1234567.8 -> '1.234.568'"""
    rounded = Decimal(repr(value or 0)).quantize(Decimal(1).scaleb(-decimals), ROUND_HALF_UP)
    text = f"{rounded:,f}".translate(str.maketrans(",.", ".,"))
    return re.sub(r",?0+$", "", text) if decimals else text


def money(value: float) -> str:
    if value >= 1e9:
        return f"{number(value / 1e9, 2)} tỷ"
    if value >= 1e6:
        return f"{number(value / 1e6, 1)} tr"
    return number(value)


def percent(value: float) -> str:
    return str(Decimal(value).quantize(Decimal("0.1"), ROUND_HALF_UP)).replace(".", ",")


def month_label(month: str) -> str:
    return f"{month[5:]}/{month[:4]}"
