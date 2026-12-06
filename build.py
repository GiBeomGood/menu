"""raw/*.xlsx → data/menu/<restaurant>/<week_start>.json

사용법: uv run build.py [파일...]   (생략하면 raw/*.xlsx)
"""
from __future__ import annotations

import json
import sys
import unicodedata
from pathlib import Path

import jsonschema

from extract import Week, extract
from normalize import NormalizeError, normalize_block

OUT = Path("data/menu")
SCHEMA = json.loads(Path("schema/week.schema.json").read_text(encoding="utf-8"))
WIDTH = 120  # .prettierrc printWidth와 같아야 함
ORDER = ("breakfast", "lunch", "dinner")


def _width(s: str) -> int:
    """터미널/에디터 표시 폭 (한글 = 2칸)."""
    return sum(2 if unicodedata.east_asian_width(ch) in "WF" else 1 for ch in s)


def _concise(x: list) -> bool:
    """prettier 규칙: 원소가 2개 이상이고 모두 (키 2개 이상 객체 | 원소 2개 이상 배열)이면 항상 펼침."""
    kind = type(x[0]) if x else None
    return len(x) > 1 and kind in (dict, list) and all(type(v) is kind and len(v) > 1 for v in x)


def dumps(x, indent: int = 0, lead: int = 0, tail: int = 0) -> str:
    """prettier(printWidth=WIDTH)와 같은 결과. 줄 전체(들여쓰기·키·쉼표 포함)가 들어가면 한 줄, 아니면 펼침.
    lead/tail: 같은 줄에서 값 앞(키)·뒤(쉼표)에 붙는 글자 폭."""
    if not isinstance(x, (dict, list)):
        return json.dumps(x, ensure_ascii=False)
    flat = _flat(x)
    if not (isinstance(x, list) and _concise(x)) and indent + lead + _width(flat) + tail <= WIDTH:
        return flat
    pad, n = " " * (indent + 2), len(x)
    if isinstance(x, list):
        body = [pad + dumps(v, indent + 2, 0, int(i < n - 1)) for i, v in enumerate(x)]
        return "[\n" + ",\n".join(body) + "\n" + " " * indent + "]"
    body = []
    for i, (k, v) in enumerate(x.items()):
        key = json.dumps(k, ensure_ascii=False) + ": "
        body.append(pad + key + dumps(v, indent + 2, _width(key), int(i < n - 1)))
    return "{\n" + ",\n".join(body) + "\n" + " " * indent + "}"


def _flat(x) -> str:
    if isinstance(x, dict):
        return "{ " + ", ".join(f"{json.dumps(k, ensure_ascii=False)}: {_flat(v)}" for k, v in x.items()) + " }"
    if isinstance(x, list):
        return "[" + ", ".join(_flat(v) for v in x) + "]"
    return json.dumps(x, ensure_ascii=False)


def render(week: Week) -> dict:
    price: dict[str, int | None] = {}
    days: dict[str, dict] = {}
    for b in sorted(week.blocks, key=lambda b: (b.date, ORDER.index(b.meal))):
        # 가격은 코너 라벨 = 주 단위 상수 → 끼니마다 반복하지 않고 맨 위에 한 번
        if price.setdefault(b.meal, b.price) != b.price:
            raise ValueError(f"{b.where}: 같은 주 {b.meal} 가격이 다름")
        meal = normalize_block(b.lines, b.after_kcal, b.where)
        meal = {**({"tags": meal.pop("tags")} if "tags" in meal else {}), "kcal": b.kcal, **meal}
        days.setdefault(b.date.isoformat(), {})[b.meal] = meal
    return {"price": price, "days": days}


def main(argv: list[str]) -> int:
    weeks: list[Week] = []
    failed = 0
    paths = [Path(a) for a in argv] or sorted(p for p in Path("raw").glob("*.xlsx") if not p.name.startswith("~$"))
    for p in paths:
        try:
            weeks.append(extract(p))
        except ValueError as e:
            failed += 1
            print(f"FAIL {p.name}: {e}")
            continue
        for w in weeks[-1].warnings:
            print(f"  ! {p.name}: {w}")

    for week in weeks:
        out = OUT / week.restaurant / f"{week.week_start.isoformat()}.json"
        try:
            data = render(week)
            jsonschema.validate(data, SCHEMA)
        except jsonschema.ValidationError as e:
            failed += 1
            print(f"FAIL {week.source}: 스키마 위반 {e.json_path}: {e.message}")
            continue
        except (ValueError, NormalizeError) as e:
            failed += 1
            print(f"FAIL {week.source}: {e}")
            continue
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(dumps(data) + "\n", encoding="utf-8", newline="\n")
        print(f"{week.source} -> {out}")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
