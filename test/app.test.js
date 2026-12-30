// 화면 테스트: 브라우저 없이 app.js를 돌려, 버튼을 눌렀을 때 그려지는 HTML을 검사한다.
// document·fetch·matchMedia 등을 최소한으로 흉내 낸 가짜 DOM (설치 필요 없음). 시각은 2026-12-01(화) 13:10 고정.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const root = new URL("..", import.meta.url);
// view는 항상 '구조가 다름' 경로(통째로 교체)를 타도록: children은 비어 있고, 교체 시 innerHTML에 기록
const els = {
  view: {
    innerHTML: "",
    children: [],
    replaceChildren: (...n) => (els.view.innerHTML = n.map((x) => x.html).join("")),
  },
  tabs: { innerHTML: "" },
};
let click;
let onResize;
let wide = false; // false = 모바일 폭

globalThis.document = {
  addEventListener: (ev, fn) => ev === "click" && (click = fn),
  getElementById: (id) => els[id] ?? null,
  createElement: () => {
    const tpl = { content: { children: [] } };
    Object.defineProperty(tpl, "innerHTML", { set: (h) => (tpl.content.children = [{ html: h, dataset: {} }]) });
    return tpl;
  },
};
globalThis.window = { scrollTo() {} };
globalThis.matchMedia = () => ({
  get matches() {
    return !wide;
  },
  addEventListener: (_, fn) => (onResize = fn),
});
globalThis.setInterval = () => 0;
globalThis.fetch = async (path) => {
  try {
    const text = await readFile(new URL(path, root), "utf8");
    return { ok: true, json: async () => JSON.parse(text) };
  } catch {
    return { ok: false };
  }
};
const RealDate = Date;
globalThis.Date = class extends RealDate {
  constructor(...a) {
    super(...(a.length ? a : ["2026-12-01T13:10:00"]));
  }
};

const tick = () => new Promise((r) => setTimeout(r, 30));
const text = () => els.view.innerHTML.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const press = async (dataset) => {
  click({ target: { closest: () => ({ dataset }) } });
  await tick();
};

await import(new URL("site/app.js", root));
await tick();

test("일간: 화요일 13:10 → 점심, 식당별 상태", () => {
  const t = text();
  assert.match(t, /12월 1일 \(화\)/);
  assert.match(t, /학생식당 운영 중 · 20분 남음 11:00–13:30 · 5,500원/);
  assert.match(t, /교직원식당 운영 종료/);
  assert.match(t, /기숙사식당 운영 중/);
  assert.match(els.view.innerHTML, /data-act="today" disabled/); // 이미 오늘이라 비활성
});

test("일간: 다음 날 → 오늘 버튼 활성", async () => {
  await press({ act: "next" });
  assert.match(text(), /12월 2일 \(수\)/);
  assert.doesNotMatch(els.view.innerHTML, /data-act="today" disabled/);
  await press({ act: "today" });
  assert.match(text(), /12월 1일 \(화\)/);
});

test("모바일 주간: 요일 칩으로 이동, 주 단위 화살표", async () => {
  await press({ tab: "dorm" });
  assert.match(text(), /11월 30일 – 12월 6일/);
  assert.equal(els.view.innerHTML.match(/data-day=/g).length, 7);
  assert.match(els.view.innerHTML, /class="daychip on today" data-day="2026-12-01"/);
  await press({ day: "2026-12-06" });
  assert.match(text(), /12월 6일 \(일\)/);
  await press({ act: "prev-week" });
  assert.match(text(), /11월 23일 – 11월 29일/);
  assert.match(text(), /이 주의 식단 정보가 없습니다/);
  await press({ act: "today" });
  assert.match(text(), /12월 1일 \(화\)/);
});

test("주말만 운영 안 하는 식당: 일요일 → 다음 월요일", async () => {
  await press({ day: "2026-12-06" });
  await press({ tab: "student" });
  assert.match(text(), /12월 7일 – 12월 13일/);
  assert.equal(els.view.innerHTML.match(/data-day=/g).length, 5);
  assert.match(els.view.innerHTML, /class="daychip on" data-day="2026-12-07"/);
});

test("데스크톱 주간: 요일 열 표로 전환", async () => {
  wide = true;
  onResize();
  await tick();
  assert.match(els.view.innerHTML, /class="week"/);
  assert.equal(els.view.innerHTML.match(/class="day glass/g).length, 5);
  assert.doesNotMatch(els.view.innerHTML, /daychip/);
});

test("주간 '지금' 표시는 그 식당 기준: 교직원 점심(13:00 종료) 대신 저녁", async () => {
  await press({ tab: "faculty" });
  await press({ act: "today" });
  const nows = els.view.innerHTML.match(/class="meal now"><div class="meal-head"><b>(.+?)<\/b>/g);
  assert.equal(nows.length, 1);
  assert.match(nows[0], /저녁/);
});

test("휴무 기간: 일간은 배지·기간, 주간은 안내만", async () => {
  wide = false;
  await press({ tab: "day" });
  await press({ day: "2026-12-30" });
  assert.match(text(), /학생식당 휴무 12월 21일 – 2월 21일/);
  await press({ tab: "student" });
  assert.match(text(), /휴무 12월 21일 – 2월 21일/);
  assert.doesNotMatch(els.view.innerHTML, /class="info"|class="day glass|식단 정보가 없습니다/);
  wide = true;
  onResize();
  await tick();
  assert.match(text(), /휴무 12월 21일 – 2월 21일/);
  assert.doesNotMatch(els.view.innerHTML, /class="week"/);
});
