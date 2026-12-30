// 화면과 무관한 순수 로직 (node --test로 검사)

export const MEALS = ["breakfast", "lunch", "dinner"];
export const MEAL_NAME = { breakfast: "아침", lunch: "점심", dinner: "저녁" };
const WEEKDAY = "일월화수목금토";

// 운영시간 (하드코딩). weekend: 주말 운영 여부, weekendHours: 주말에만 다른 시간
// closed: 휴무 기간 [시작일, 종료일] (양끝 포함). 지난 기간은 지우지 말고 아래에 추가
export const RESTAURANTS = [
  {
    id: "student",
    name: "학생식당",
    short: "학생",
    weekend: false,
    hours: { lunch: ["11:00", "13:30"], dinner: ["17:00", "19:00"] },
    closed: [
      ["2026-12-21", "2027-02-21"], // 동계
    ],
  },
  {
    id: "faculty",
    name: "교직원식당",
    short: "교직원",
    weekend: false,
    hours: { lunch: ["11:00", "13:00"], dinner: ["17:30", "19:30"] },
  },
  {
    id: "dorm",
    name: "기숙사식당",
    short: "기숙사",
    weekend: true,
    hours: { breakfast: ["08:00", "09:20"], lunch: ["11:30", "13:30"], dinner: ["17:30", "19:20"] },
    weekendHours: { dinner: ["17:30", "19:00"] },
  },
];

// ---------------------------------------------------------------- 날짜 (로컬 시간, "YYYY-MM-DD")
const pad = (n) => String(n).padStart(2, "0");
export const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parseISO = (s) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
};
export const addDays = (s, n) => {
  const d = parseISO(s);
  d.setDate(d.getDate() + n);
  return iso(d);
};
export const weekStart = (s) => addDays(s, -((parseISO(s).getDay() + 6) % 7));
export const isWeekend = (s) => [0, 6].includes(parseISO(s).getDay());
export const weekday = (s) => WEEKDAY[parseISO(s).getDay()];
export const monthDay = (s) => {
  const d = parseISO(s);
  return `${d.getMonth() + 1}월 ${d.getDate()}일`;
};
const toMin = (hm) => {
  const [h, m] = hm.split(":").map(Number);
  return h * 60 + m;
};
const nowMin = (now) => now.getHours() * 60 + now.getMinutes();
export const range = (h) => `${h[0]}–${h[1]}`; // en dash

// ---------------------------------------------------------------- 운영시간
/** 그 날짜가 속한 휴무 기간 [시작일, 종료일], 없으면 undefined */
export const closureOn = (r, date) => r.closed?.find(([from, to]) => from <= date && date <= to);
export const period = ([from, to]) => `${monthDay(from)} – ${monthDay(to)}`;

/** 해당 날짜·끼니의 [시작, 끝] 또는 운영 안 하면 null */
export function hoursFor(r, date, meal) {
  const weekend = isWeekend(date);
  if (closureOn(r, date) || (weekend && !r.weekend)) return null;
  return (weekend && r.weekendHours?.[meal]) || r.hours[meal] || null;
}

/** 식당이 운영하는 날로 맞춤: 운영 안 하는 날(주말)이면 dir 방향으로 넘김 */
export function openDay(r, date, dir = 1) {
  while (isWeekend(date) && !r.weekend) date = addDays(date, dir);
  return date;
}

/** 처음 열 화면: 오늘 끼니 중 (가장 늦게 끝나는 식당 기준) 아직 안 끝난 첫 끼니, 없으면 다음 날 첫 끼니.
 *  rs = [식당 하나]면 그 식당 기준 (주간 화면의 '지금' 끼니) */
export function defaultView(now, rs = RESTAURANTS) {
  const today = iso(now);
  for (const [date, t] of [
    [today, nowMin(now)],
    [addDays(today, 1), -1],
  ]) {
    for (const meal of MEALS) {
      const ends = rs
        .map((r) => hoursFor(r, date, meal))
        .filter(Boolean)
        .map((h) => toMin(h[1]));
      if (ends.length && t < Math.max(...ends)) return { date, meal };
    }
  }
}

/** 카드 상태: holiday(휴무 기간) | closed(운영 안 함) | soon | open | done | other(오늘이 아님) */
export function status(r, date, meal, now) {
  if (closureOn(r, date)) return { kind: "holiday", label: "휴무" };
  const h = hoursFor(r, date, meal);
  if (!h) return { kind: "closed", label: "운영 안 함" };
  if (date !== iso(now)) return { kind: "other", label: "" };
  // 시작 1시간 전부터는 남은 분(매분 갱신), 그 전엔 시작 시각
  const t = nowMin(now);
  const [start, end] = h.map(toMin);
  if (t < start) return { kind: "soon", label: start - t <= 60 ? `${start - t}분 후 시작` : `${h[0]} 시작` };
  if (t < end) return { kind: "open", label: end - t <= 30 ? `운영 중 · ${end - t}분 남음` : "운영 중" };
  return { kind: "done", label: "운영 종료" };
}

// ---------------------------------------------------------------- 데이터
export const dataPath = (id, date) => `data/menu/${id}/${weekStart(date)}.json`;

export function priceLabel(price, tags) {
  if (price == null) return "";
  const won = `${price.toLocaleString("ko-KR")}원`;
  return tags?.includes("천원의아침밥") ? `${won} (학생 1,000원)` : won;
}

/** 메뉴 항목 3가지 모양 → { names, tag?, sub? } */
export function parseItem(it) {
  if (typeof it === "string") return { names: [it] };
  if (Array.isArray(it)) return { names: it };
  return { names: [].concat(it.name), tag: it.tag, sub: it.sub };
}
