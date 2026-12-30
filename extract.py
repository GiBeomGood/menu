"""1단계: 주간식단표 xlsx → 원시 메뉴 블록.

행/열 인덱스를 하드코딩하지 않고, 텍스트 앵커로 구역을 찾는다.
  - 시트: 제목이 "OOO동 XX식당 (주간)식단표"로 끝나는 시트 (영문/알레르기 시트 제외)
  - 열:   'MON'..'SUN' 헤더 열 = 요일 열, 바로 아래 칸 = 날짜
  - 행:   'Breakfast'/'Lunch'/'Dinner' 라벨의 병합 범위 = 끼니 구역
          그 바로 오른쪽 열의 라벨(병합 범위) = 코너 구역 (일품/샐러드바/할랄 제외)
  - 칸:   (코너 행) ∩ (요일 열) = 메뉴 구역,  그 안의 '숫자만 있는 칸' = kcal
"""
from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from pathlib import Path

import openpyxl
from openpyxl.worksheet.worksheet import Worksheet

DAYS = ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"]
MEALS = ("breakfast", "lunch", "dinner")
RESTAURANTS = {"학생식당": "student", "교직원식당": "faculty", "기숙사식당": "dorm"}
TITLE_RE = re.compile(rf"(\d+동)\s*({'|'.join(RESTAURANTS)})\s*(?:주간)?식단표\s*$")
SKIP_CORNER_RE = re.compile(r"일품|샐러드|할랄")
KCAL_RE = re.compile(r"^\d{3,4}$")
PRICE_RE = re.compile(r"([\d,]+)\s*원")


@dataclass
class Block:
    date: date
    meal: str
    lines: list[str]  # kcal 위 메뉴 칸들 (위→아래)
    kcal: int | None
    price: int | None  # 코너 라벨의 '(5,500원)'
    after_kcal: list[str]  # kcal 아래 칸들 (기숙사 평일 아침 간편식)
    where: str  # 에러 메시지용 위치


@dataclass
class Week:
    source: str
    restaurant: str
    blocks: list[Block]
    warnings: list[str]

    @property
    def week_start(self) -> date:
        # 월요일이 휴무(빈 칸)여도 파일 이름은 그 주 월요일 (사이트가 월요일 이름으로 찾음)
        d = min(b.date for b in self.blocks)
        return d - timedelta(days=d.weekday())


def _cells(ws: Worksheet) -> dict[tuple[int, int], object]:
    """비어있지 않은 칸만. 문자열은 strip."""
    out = {}
    for row in ws.iter_rows():
        for c in row:
            v = c.value.strip() if isinstance(c.value, str) else c.value
            if v not in (None, ""):
                out[(c.row, c.column)] = v
    return out


def _merge_rows(ws: Worksheet, r: int, c: int) -> tuple[int, int, int]:
    """(r, c)가 속한 병합 범위의 (첫 행, 끝 행, 끝 열). 병합 아니면 자기 자신."""
    for m in ws.merged_cells.ranges:
        if m.min_row <= r <= m.max_row and m.min_col <= c <= m.max_col:
            return m.min_row, m.max_row, m.max_col
    return r, r, c


def _to_date(v: object, where: str) -> date:
    if isinstance(v, datetime):
        return v.date()
    if isinstance(v, (int, float)) or (isinstance(v, str) and v.isdigit()):
        return date(1899, 12, 30) + timedelta(days=int(v))
    raise ValueError(f"{where}: 날짜가 아님 {v!r}")


def _is_kcal(v: object) -> bool:
    if isinstance(v, (int, float)):
        return float(v).is_integer() and 100 <= v < 10000
    return bool(KCAL_RE.match(str(v)))


def extract(path: Path) -> Week:
    wb = openpyxl.load_workbook(path, data_only=True)
    sheets = [(ws, _cells(ws)) for ws in wb.worksheets]
    hits = [
        (ws, cells, m) for ws, cells in sheets
        for v in cells.values() if isinstance(v, str) and (m := TITLE_RE.search(v))
    ]
    if len(hits) != 1:
        raise ValueError(f"{path.name}: 메인 시트를 하나로 특정 못함 {[ws.title for ws, *_ in hits]}")
    ws, cells, title = hits[0]
    warnings: list[str] = []

    # --- 요일 열
    heads = sorted((c, str(v).upper(), r) for (r, c), v in cells.items() if str(v).upper() in DAYS)
    if len({r for *_, r in heads}) != 1:
        raise ValueError(f"요일 헤더가 한 행에 있지 않음: {heads}")
    head_row = heads[0][2]
    cols = [c for c, _, _ in heads]
    step = min(b - a for a, b in zip(cols, cols[1:]))
    day_cols, dates = {}, {}
    for i, (c, day, _) in enumerate(heads):
        day_cols[day] = (c, cols[i + 1] - 1 if i + 1 < len(cols) else c + step - 1)
        dates[day] = _to_date(cells.get((head_row + 1, c)), f"{day} 날짜칸")
        if DAYS[dates[day].weekday()] != day:
            raise ValueError(f"요일 불일치: {day} 헤더 아래 날짜 {dates[day]}")

    # --- 끼니 / 코너 구역
    corners = []  # (meal, r1, r2, price)
    label_cols = set()
    for (r, c), v in sorted(cells.items()):
        if not (isinstance(v, str) and v.lower() in MEALS):
            continue
        r1, r2, c_end = _merge_rows(ws, r, c)
        corner_col = c_end + 1
        label_cols |= {c, corner_col}
        labels = sorted((rr, v2) for (rr, cc), v2 in cells.items() if cc == corner_col and r1 <= rr <= r2)
        if not labels:
            raise ValueError(f"{v}: 코너 라벨 없음")
        for i, (rr, lab) in enumerate(labels):
            s1, s2, _ = _merge_rows(ws, rr, corner_col)
            if s1 == s2:  # 병합 안 된 라벨 → 다음 라벨 직전까지
                s2 = labels[i + 1][0] - 1 if i + 1 < len(labels) else r2
            if not SKIP_CORNER_RE.search(str(lab)):
                prices = PRICE_RE.findall(str(lab))
                if len(prices) > 1:
                    raise ValueError(f"{v}: 코너 라벨에 가격이 여러 개 {lab!r}")
                price = int(prices[0].replace(",", "")) if prices else None
                corners.append((v.lower(), s1, s2, price))

    # --- 끼니 구역 안, 라벨 열도 요일 열도 아닌 칸 → 무시하되 경고
    first, last = min(cols), max(e for _, e in day_cols.values())
    r_lo, r_hi = min(c[1] for c in corners), max(c[2] for c in corners)
    for (r, c), v in sorted(cells.items()):
        if r_lo <= r <= r_hi and c not in label_cols and not first <= c <= last:
            warnings.append(f"요일 열 밖의 칸 무시: R{r}C{c} {v!r}")

    # --- 메뉴 구역
    restaurant = RESTAURANTS[title.group(2)]
    blocks = []
    for meal, r1, r2, price in corners:
        for day, (c1, c2) in day_cols.items():
            where = f"{path.name} {dates[day]}({day}) {meal}"
            found = sorted((r, c, v) for (r, c), v in cells.items() if r1 <= r <= r2 and c1 <= c <= c2)
            if not found:
                warnings.append(f"{where}: 빈 칸 (휴무?)")
                continue
            k = [i for i, (*_, v) in enumerate(found) if _is_kcal(v)]
            if not k and len(found) == 1:  # 메뉴 없이 문구 하나뿐 (공휴일 표기 등) → 휴무
                warnings.append(f"{where}: 문구 {found[0][2]!r}만 있음 (휴무?)")
                continue
            if len(k) != 1:
                raise ValueError(f"{where}: kcal 칸이 {len(k)}개")
            texts = [str(v) for *_, v in found]
            blocks.append(Block(dates[day], meal, texts[: k[0]], int(found[k[0]][2]), price, texts[k[0] + 1:], where))

    if not blocks:
        raise ValueError(f"{path.name}: 메뉴 칸이 하나도 없음")
    keys = [(b.date, b.meal) for b in blocks]
    if len(set(keys)) != len(keys):
        raise ValueError(f"{path.name}: (날짜, 끼니) 중복 블록")
    return Week(path.name, restaurant, blocks, warnings)
