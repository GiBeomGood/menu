set windows-shell := ["powershell.exe", "-NoLogo", "-NoProfile", "-Command"]

export PYTHONUTF8 := "1"

# 목록 보기
default:
    @just --list

# raw/*.xlsx → data/ 생성 + 포맷·로직 검사
build:
    uv run build.py
    npx prettier --check .
    node --test

# 전체 포맷 적용
fmt:
    npx prettier --write .

# 빌드 → data/ 커밋 → push (매주 엑셀 넣고 이것만 실행. 바뀐 게 없어 커밋이 실패해도 push는 진행)
update: build
    git add data
    -git commit -m "data: 식단 갱신"
    git push
