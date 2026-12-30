import { test } from "node:test";
import assert from "node:assert/strict";
import {
  RESTAURANTS,
  defaultView,
  hoursFor,
  openDay,
  parseItem,
  priceLabel,
  status,
  weekStart,
} from "../site/logic.js";

const [student, faculty, dorm] = RESTAURANTS;
const at = (date, hm) => new Date(`${date}T${hm}:00`); // 로컬 시간
// 2026-12-01 화요일, 2026-12-05 토요일

test("weekStart: 그 주 월요일", () => {
  assert.equal(weekStart("2026-11-30"), "2026-11-30");
  assert.equal(weekStart("2026-12-01"), "2026-11-30");
  assert.equal(weekStart("2026-12-06"), "2026-11-30"); // 일요일
  assert.equal(weekStart("2026-12-07"), "2026-12-07");
});

test("hoursFor: 주말·끼니별", () => {
  assert.equal(hoursFor(student, "2026-12-01", "breakfast"), null);
  assert.deepEqual(hoursFor(student, "2026-12-01", "lunch"), ["11:00", "13:30"]);
  assert.equal(hoursFor(student, "2026-12-05", "lunch"), null);
  assert.deepEqual(hoursFor(dorm, "2026-12-01", "dinner"), ["17:30", "19:20"]);
  assert.deepEqual(hoursFor(dorm, "2026-12-05", "dinner"), ["17:30", "19:00"]);
  assert.deepEqual(hoursFor(dorm, "2026-12-05", "lunch"), ["11:30", "13:30"]);
});

test("openDay: 주말 건너뛰기", () => {
  assert.equal(openDay(student, "2026-12-05"), "2026-12-07"); // 토 → 다음 월
  assert.equal(openDay(student, "2026-12-06", -1), "2026-12-04"); // 일 → 이전 금
  assert.equal(openDay(student, "2026-12-01"), "2026-12-01");
  assert.equal(openDay(dorm, "2026-12-05"), "2026-12-05");
});

test("defaultView: 가장 늦게 끝나는 식당 기준", () => {
  const v = (d, hm) => defaultView(at(d, hm));
  assert.deepEqual(v("2026-12-01", "07:00"), { date: "2026-12-01", meal: "breakfast" });
  assert.deepEqual(v("2026-12-01", "09:20"), { date: "2026-12-01", meal: "lunch" });
  assert.deepEqual(v("2026-12-01", "13:29"), { date: "2026-12-01", meal: "lunch" });
  assert.deepEqual(v("2026-12-01", "13:30"), { date: "2026-12-01", meal: "dinner" });
  assert.deepEqual(v("2026-12-01", "19:29"), { date: "2026-12-01", meal: "dinner" });
  assert.deepEqual(v("2026-12-01", "19:30"), { date: "2026-12-02", meal: "breakfast" });
  assert.deepEqual(v("2026-12-05", "18:59"), { date: "2026-12-05", meal: "dinner" });
  assert.deepEqual(v("2026-12-05", "19:00"), { date: "2026-12-06", meal: "breakfast" });
});

test("status", () => {
  const now = at("2026-12-01", "13:10");
  assert.equal(status(student, "2026-12-01", "lunch", now).kind, "open");
  assert.equal(status(faculty, "2026-12-01", "lunch", now).kind, "done");
  assert.equal(status(dorm, "2026-12-01", "dinner", now).kind, "soon");
  assert.equal(status(student, "2026-12-01", "breakfast", now).kind, "closed");
  assert.equal(status(student, "2026-12-02", "lunch", now).kind, "other");
  assert.equal(status(dorm, "2026-12-01", "dinner", now).label, "17:30 시작");
  assert.equal(status(dorm, "2026-12-01", "dinner", at("2026-12-01", "16:43")).label, "47분 후 시작");
  assert.equal(status(dorm, "2026-12-01", "dinner", at("2026-12-01", "17:00")).label, "30분 후 시작");
  assert.equal(status(student, "2026-12-01", "lunch", at("2026-12-01", "12:00")).label, "운영 중");
  assert.equal(status(student, "2026-12-01", "lunch", at("2026-12-01", "13:15")).label, "운영 중 · 15분 남음");
});

test("priceLabel", () => {
  assert.equal(priceLabel(5000, ["천원의아침밥"]), "5,000원 (학생 1,000원)");
  assert.equal(priceLabel(5500), "5,500원");
  assert.equal(priceLabel(null), "");
});

test("parseItem: 문자열·묶음·객체", () => {
  assert.deepEqual(parseItem("쌀밥"), { names: ["쌀밥"] });
  assert.deepEqual(parseItem(["생선까스", "칠리소스"]), { names: ["생선까스", "칠리소스"] });
  assert.deepEqual(parseItem({ name: "닭곰탕", tag: "큰그릇" }), { names: ["닭곰탕"], tag: "큰그릇", sub: undefined });
});

test("defaultView: 식당 하나 기준", () => {
  assert.deepEqual(defaultView(at("2026-12-01", "13:10"), [faculty]), { date: "2026-12-01", meal: "dinner" });
  assert.equal(defaultView(at("2026-12-04", "19:30"), [student]), undefined); // 금 저녁 이후 → 주말 휴무
});

test("휴무 기간: 양끝 포함, 다음 날부터 정상 운영", () => {
  const now = at("2026-12-30", "12:00");
  assert.equal(hoursFor(student, "2026-12-18", "lunch")?.[0], "11:00");
  assert.equal(hoursFor(student, "2026-12-21", "lunch"), null);
  assert.equal(hoursFor(student, "2027-02-19", "dinner"), null);
  assert.equal(hoursFor(student, "2027-02-22", "lunch")?.[0], "11:00");
  assert.deepEqual(status(student, "2026-12-30", "lunch", now), { kind: "holiday", label: "휴무" });
  assert.equal(status(student, "2027-02-21", "lunch", now).kind, "holiday");
  assert.equal(status(faculty, "2026-12-30", "lunch", now).kind, "open");
});
