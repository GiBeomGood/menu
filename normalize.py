"""2단계: 원시 메뉴 줄 → 정형 메뉴. 판단 없이 원본의 구조만 옮긴다.

줄(=엑셀 칸 하나)의 종류는 4가지. 어디에도 안 맞으면 추측하지 않고 에러.
  배너   <천원의아침밥> / ♡ BNK DAY ♡   → 끼니 태그
  괄호줄 (소불고기,계란,쯔유)            → 직전 메뉴의 구성(sub)
  &줄    &계란후라이,김가루 / &라면사리/쌀밥  → '/' 앞은 직전 메뉴의 묶음에 이어 붙임
  일반줄 쌀밥/미역국, 한그릇)닭곰탕       → '/'로 나눠 메뉴, 'XX)' 접두어는 메뉴 태그

'&' '*' '+' (&줄 안에서는 ','도)로 이어진 이름은 한 메뉴의 묶음으로 둔다.
어느 쪽이 주메뉴·곁들임인지는 원본에 없는 정보라 판단하지 않는다.
"""
from __future__ import annotations

import re
from collections import Counter

DECOR = "<>♡♥☆★◆◇■□!"
BANNER_RE = re.compile(rf"^[{DECOR}]+\s*(.+?)\s*[{DECOR}]+$")
PAREN_LINE_RE = re.compile(r"^\((.+)\)$")
PREFIX_RE = re.compile(r"^([가-힣]{1,3})\)\s*(.+)$")  # 한그릇) 큰) 큰그릇) 뚝배기)
SIMPLE_TAG_RE = re.compile(r"간편식")


class NormalizeError(ValueError):
    pass


def _split_top(s: str, seps: str, lead: str = "") -> list[tuple[str, str]] | None:
    """괄호 밖의 구분자로만 자른다 → [(앞 구분자, 조각)]. 괄호짝이 안 맞으면 None."""
    parts, buf, sep, depth = [], "", lead, 0
    for ch in s:
        depth += {"(": 1, ")": -1}.get(ch, 0)
        if depth < 0:
            return None
        if depth == 0 and ch in seps:
            parts.append((sep, buf.strip()))
            buf, sep = "", ch
        else:
            buf += ch
    parts.append((sep, buf.strip()))
    return parts if depth == 0 else None


def _split_slash(line: str) -> list[str]:
    """괄호 밖의 '/'로 자른다. '1/2'처럼 숫자 사이 '/'는 안 자름."""
    parts, buf, depth = [], "", 0
    for i, ch in enumerate(line):
        depth += {"(": 1, ")": -1}.get(ch, 0)
        between_digits = 0 < i < len(line) - 1 and line[i - 1].isdigit() and line[i + 1].isdigit()
        if ch == "/" and depth == 0 and not between_digits:
            parts.append(buf.strip())
            buf = ""
        else:
            buf += ch
    return [*parts, buf.strip()]


def _check_name(name: str, where: str) -> str:
    if not name or any(ch in name for ch in DECOR) or _split_top(name, "") is None:
        raise NormalizeError(f"{where}: 알 수 없는 메뉴 형태 {name!r}")
    return name


def _group(seg: str, seps: str, where: str) -> list[str]:
    parts = _split_top(seg, seps)
    if parts is None:
        raise NormalizeError(f"{where}: 괄호짝이 안 맞음 {seg!r}")
    return [_check_name(p, where) for _, p in parts]


def _item(seg: str, where: str) -> dict:
    item: dict = {}
    if m := PREFIX_RE.match(seg):
        item["tag"], seg = m.groups()
    item["names"] = _group(seg, "&*+", where)
    return item


def parse_lines(lines: list[str], where: str) -> tuple[list[str], list[dict]]:
    tags: list[str] = []
    items: list[dict] = []
    for raw in lines:
        line = " ".join(raw.split())
        here = f"{where} {line!r}"
        if m := BANNER_RE.match(line):
            tags.append(m.group(1).rstrip("!").strip())
        elif m := PAREN_LINE_RE.match(line):
            if not items or "sub" in items[-1]:
                raise NormalizeError(f"{here}: 괄호줄이 붙을 메뉴가 없음")
            items[-1]["sub"] = _group(m.group(1), ",", here)
        elif line.startswith("&"):
            if not items:
                raise NormalizeError(f"{here}: &줄이 붙을 메뉴가 없음")
            head, *rest = _split_slash(line[1:].strip())
            items[-1]["names"] += _group(head, "&*+,", here)
            items += [_item(seg, here) for seg in rest]
        else:
            items += [_item(seg, here) for seg in _split_slash(line)]
    return tags, items


def compact(item: dict) -> str | list | dict:
    """이름 하나면 문자열, 묶음이면 리스트. 태그/구성이 있으면 객체. 키 순서 고정."""
    names = item["names"]
    name = names[0] if len(names) == 1 else names
    if item.keys() == {"names"}:
        return name
    return {"name": name, **{k: item[k] for k in ("tag", "sub") if k in item}}


def normalize_block(lines: list[str], after: list[str], where: str) -> dict:
    tags, items = parse_lines(lines, where)
    if not items:
        raise NormalizeError(f"{where}: 메뉴 없음")
    meal: dict = {"tags": tags} if tags else {}
    meal["menu"] = [compact(i) for i in items]
    if after:
        s_tags, s_items = parse_lines(after, where + " (kcal 아래)")
        if not s_tags or not SIMPLE_TAG_RE.search(s_tags[0]) or not s_items:
            raise NormalizeError(f"{where}: kcal 아래에 간편식이 아닌 내용 {after!r}")
        meal["simple"] = {"tags": s_tags, "menu": [compact(i) for i in s_items]}
    _check_conservation(lines + after, meal, where)
    return meal


# ---------------------------------------------------------------- 보존 검사
_SEP = re.compile(rf"[\s/,&*+()\[\]{re.escape(DECOR)}]")


def _strings(x) -> list[str]:
    if isinstance(x, str):
        return [x]
    if isinstance(x, list):
        return [s for v in x for s in _strings(v)]
    if isinstance(x, dict):
        return [s for v in x.values() for s in _strings(v)]
    return []


def _check_conservation(src: list[str], meal: dict, where: str) -> None:
    """구분자를 뺀 글자 multiset이 원본과 결과에서 같아야 함 (글자 누락·추가·변형 금지)."""
    a = Counter(_SEP.sub("", "".join(src)))
    b = Counter(_SEP.sub("", "".join(_strings(meal))))
    if a != b:
        raise NormalizeError(f"{where}: 글자 보존 실패 누락={dict(a - b)} 추가={dict(b - a)}")
