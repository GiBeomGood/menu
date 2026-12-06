import {
  MEALS,
  MEAL_NAME,
  RESTAURANTS,
  addDays,
  dataPath,
  defaultView,
  hoursFor,
  iso,
  monthDay,
  openDay,
  parseISO,
  parseItem,
  range,
  priceLabel,
  status,
  weekStart,
  weekday,
} from "./logic.js";

// ---------------------------------------------------------------- 확대/축소 막기
for (const ev of ["gesturestart", "gesturechange", "gestureend"]) {
  document.addEventListener(ev, (e) => e.preventDefault(), { passive: false });
}
document.addEventListener("touchmove", (e) => e.touches.length > 1 && e.preventDefault(), { passive: false });

// ---------------------------------------------------------------- 데이터 (주 단위 파일, 받은 건 다시 안 받음)
const cache = new Map();
function load(id, date) {
  const path = dataPath(id, date);
  if (!cache.has(path)) {
    const req = fetch(path)
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)
      .then((data) => {
        if (!data) cache.delete(path); // 실패(오프라인·아직 없는 주)는 다음 갱신 때 다시 시도
        return data;
      });
    cache.set(path, req);
  }
  return cache.get(path);
}

// ---------------------------------------------------------------- 상태 (주소에 남기지 않음)
let home = defaultView(new Date()); // '지금' 화면. 자정·끼니가 바뀌면 갱신
const state = { tab: "day", ...home }; // 주간 화면도 date가 속한 주를 보여줌
const narrow = matchMedia("(max-width: 899px)");

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const byId = Object.fromEntries(RESTAURANTS.map((r) => [r.id, r]));

// ---------------------------------------------------------------- 조각
/** 이름들을 '·'로 잇되, 줄바꿈은 '·' 앞에서만: [이름][<wbr>·이름][<wbr>·이름] 덩어리 단위로 끊긴다 */
const dotted = (names) =>
  names
    .map(
      (n, i) => `${i ? '<wbr><span class="unit"><span class="sep">·</span>' : '<span class="unit">'}${esc(n)}</span>`,
    )
    .join("");

function menuList(menu) {
  const li = menu.map((it) => {
    const { names, tag, sub } = parseItem(it);
    const head = tag ? `<span class="tag">${esc(tag)}</span>` : "";
    const name = dotted(names);
    const subLine = sub ? `<div class="sub">${dotted(sub)}</div>` : "";
    return `<li>${head}<span class="name">${name}</span>${subLine}</li>`;
  });
  return `<ul class="menu">${li.join("")}</ul>`;
}

function chips(tags, cls = "chip") {
  return tags?.length
    ? `<div class="chips">${tags.map((t) => `<span class="${cls}">${esc(t)}</span>`).join("")}</div>`
    : "";
}

/** withTags=false: 태그는 호출한 쪽이 따로 그림 (주간: 끼니 이름 옆) */
function mealBody(meal, withTags = true) {
  const simple = meal.simple
    ? `<div class="simple">${chips(meal.simple.tags, "chip chip-dim")}${menuList(meal.simple.menu)}</div>`
    : "";
  return (withTags ? chips(meal.tags) : "") + menuList(meal.menu) + simple;
}

/** 지금 화면이 아닐 때만 누를 수 있는 '이동' 버튼. 항상 같은 자리에 있어 화면이 밀리지 않음 */
const jump = (act, label, here) =>
  `<div class="jump"><button class="jump-btn" data-act="${act}"${here ? " disabled" : ""}>${label}</button></div>`;

// ---------------------------------------------------------------- 일간: 한 끼니에 세 식당
async function renderDay(now) {
  const { date, meal } = state;
  const home = defaultView(now);
  const weeks = await Promise.all(RESTAURANTS.map((r) => load(r.id, date)));

  const cards = RESTAURANTS.map((r, i) => {
    const h = hoursFor(r, date, meal);
    const st = status(r, date, meal, now);
    const data = weeks[i];
    const m = data?.days?.[date]?.[meal];
    const meta = [h && range(h), m && priceLabel(data.price[meal], m.tags), m?.kcal && `${m.kcal} kcal`]
      .filter(Boolean)
      .join(" · ");
    const body = !h ? "" : m ? mealBody(m) : `<div class="empty">식단 정보 없음</div>`;
    const badge = st.label ? `<span class="badge b-${st.kind}">${st.label}</span>` : "";
    return `
      <section class="card glass" data-kind="${st.kind}">
        <div class="card-head"><span class="card-name">${r.name}</span>${badge}</div>
        ${meta ? `<div class="meta">${meta}</div>` : ""}
        ${body}
      </section>`;
  });

  const segs = MEALS.map(
    (k) => `<button class="seg-btn${k === meal ? " on" : ""}" data-meal="${k}">${MEAL_NAME[k]}</button>`,
  ).join("");

  return `
    <div class="bar glass">
      <button class="icon-btn" data-act="prev" aria-label="이전 날">‹</button>
      <div class="bar-title">${monthDay(date)} <span class="dim">(${weekday(date)})</span></div>
      <button class="icon-btn" data-act="next" aria-label="다음 날">›</button>
    </div>
    ${jump("today", "오늘 메뉴로 이동", date === home.date && meal === home.meal)}
    <div class="seg glass" data-seg="meal" style="--n: 3; --i: ${MEALS.indexOf(meal)}"><span class="thumb"></span>${segs}</div>
    <div class="cards">${cards.join("")}</div>`;
}

// ---------------------------------------------------------------- 주간: 한 식당의 한 주
// 데스크톱: 요일을 열로 둔 표, ‹ › 는 주 단위
// 모바일:   ‹ › 는 주 단위(데스크톱과 같음), 요일 칩을 눌러 그날 하나만 보기
async function renderWeek(now) {
  const r = byId[state.tab];
  const mon = weekStart(state.date);
  const today = iso(now);
  const home = openDay(r, defaultView(now).date);
  const data = await load(r.id, mon);
  const days = [...Array(r.weekend ? 7 : 5)].map((_, i) => addDays(mon, i));
  const meals = MEALS.filter((k) => r.hours[k]);
  // 이 식당 기준 지금 끼니: 오늘 중 아직 안 끝난 첫 끼니
  const cur = meals.find((k) => ["soon", "open"].includes(status(r, today, k, now).kind));

  const blocks = (d) =>
    meals.map((k) => {
      const m = data?.days?.[d]?.[k];
      const h = hoursFor(r, d, k);
      const now_ = d === today && k === cur ? " now" : "";
      const tags = (m?.tags ?? []).map((t) => `<span class="chip">${esc(t)}</span>`).join("");
      const side = m?.kcal ? `${m.kcal} kcal` : h ? range(h) : "";
      const head = `<div class="meal-head"><b>${MEAL_NAME[k]}</b>${tags}<span class="dim">${side}</span></div>`;
      return `<div class="meal${now_}">${head}${m ? mealBody(m, false) : `<div class="empty">정보 없음</div>`}</div>`;
    });

  const info = meals
    .map((k) => {
      const wk = r.weekendHours?.[k];
      const p = data?.price?.[k];
      return `<span>${MEAL_NAME[k]} ${range(r.hours[k])}${wk ? ` (주말 ${range(wk)})` : ""}${p ? ` · ${p.toLocaleString("ko-KR")}원` : ""}</span>`;
    })
    .join("");
  const none = `<div class="empty glass pad">이 주의 식단 정보가 없습니다</div>`;
  const weekBar = `
    <div class="bar glass">
      <button class="icon-btn" data-act="prev-week" aria-label="이전 주">‹</button>
      <div class="bar-title">${monthDay(mon)} – ${monthDay(addDays(mon, 6))}</div>
      <button class="icon-btn" data-act="next-week" aria-label="다음 주">›</button>
    </div>`;

  if (narrow.matches) {
    const d = state.date;
    const chipsRow = days
      .map((x) => {
        const cls = `daychip${x === d ? " on" : ""}${x === today ? " today" : ""}`;
        return `<button class="${cls}" data-day="${x}"><span class="wd">${weekday(x)}</span><span class="num">${parseISO(x).getDate()}</span></button>`;
      })
      .join("");
    return `
      ${weekBar}
      ${jump("today", "오늘 메뉴로 이동", d === home)}
      <div class="daychips glass" style="--n: ${days.length}">${chipsRow}</div>
      <div class="info">${info}</div>
      ${data ? `<section class="day glass"><div class="day-head">${monthDay(d)} <span class="dim">(${weekday(d)})</span></div>${blocks(d).join("")}</section>` : none}`;
  }

  const cols = days.map((d) => {
    const isToday = d === today;
    return `
      <section class="day glass${isToday ? " today" : ""}" id="d-${d}">
        <button class="day-head" data-goto="${d}">
          <span>${monthDay(d)} <span class="dim">(${weekday(d)})</span></span>${isToday ? `<em>오늘</em>` : ""}
        </button>
        ${blocks(d).join("")}
      </section>`;
  });

  return `
    ${weekBar}
    ${jump("today", "이번 주로 이동", mon === weekStart(home))}
    <div class="info">${info}</div>
    ${data ? `<div class="week" style="--n: ${days.length}; --rows: ${meals.length + 1}">${cols.join("")}</div>` : none}`;
}

// ---------------------------------------------------------------- 그리기
/** 화면 구조가 같으면 세그먼트([data-seg])는 그 자리에서 값만 바꾸고 나머지만 갈아끼운다.
 *  같은 요소가 남아 있어야 선택 표시가 CSS transition으로 부드럽게 미끄러진다. */
function patch(html) {
  const tpl = document.createElement("template");
  tpl.innerHTML = html;
  const fresh = [...tpl.content.children];
  const old = [...view.children];
  const same =
    fresh.length === old.length && fresh.every((f, i) => (f.dataset.seg ?? "") === (old[i].dataset.seg ?? ""));
  if (!same) return view.replaceChildren(...fresh);
  fresh.forEach((f, i) => {
    if (!f.dataset.seg) return old[i].replaceWith(f);
    old[i].style.cssText = f.style.cssText;
    const btns = f.querySelectorAll("button");
    old[i].querySelectorAll("button").forEach((b, j) => (b.className = btns[j].className));
  });
}

const view = document.getElementById("view");
const tabs = document.getElementById("tabs");

let seq = 0; // 늦게 도착한 이전 그리기가 최신 화면을 덮지 않도록
async function render({ scroll = false } = {}) {
  const now = new Date();
  const my = ++seq;
  tabs.innerHTML = [["day", "일간"], ...RESTAURANTS.map((r) => [r.id, r.short])]
    .map(([id, label]) => `<button class="tab${state.tab === id ? " on" : ""}" data-tab="${id}">${label}</button>`)
    .join("");
  const html = state.tab === "day" ? await renderDay(now) : await renderWeek(now);
  if (my !== seq) return;
  patch(html);
  // 데스크톱 주간: 오늘 칸이 보이게 가로 스크롤
  const todayCol = scroll && state.tab !== "day" && document.getElementById(`d-${iso(now)}`);
  if (todayCol) todayCol.scrollIntoView({ block: "nearest", inline: "nearest" });
}

document.addEventListener("click", (e) => {
  const t = e.target.closest("button");
  if (!t) return;
  const scroll = { scroll: false };
  const r = byId[state.tab]; // 식당 탭이면 그 식당, 일간이면 undefined
  if (t.dataset.tab) {
    state.tab = t.dataset.tab;
    if (byId[state.tab]) state.date = openDay(byId[state.tab], state.date);
    scroll.scroll = true;
    window.scrollTo(0, 0);
  } else if (t.dataset.meal) {
    state.meal = t.dataset.meal;
  } else if (t.dataset.day) {
    state.date = t.dataset.day;
  } else if (t.dataset.goto) {
    Object.assign(state, { tab: "day", date: t.dataset.goto });
    window.scrollTo(0, 0);
  } else {
    const act = t.dataset.act;
    const step = (n) => (r ? openDay(r, addDays(state.date, n), Math.sign(n)) : addDays(state.date, n));
    if (act === "prev") state.date = step(-1);
    else if (act === "next") state.date = step(1);
    else if (act === "prev-week") state.date = addDays(state.date, -7);
    else if (act === "next-week") state.date = addDays(state.date, 7);
    else if (act === "today") {
      home = defaultView(new Date());
      if (r) state.date = openDay(r, home.date);
      else Object.assign(state, home);
      scroll.scroll = true;
    } else return;
  }
  render(scroll);
});

render();
narrow.addEventListener("change", () => render()); // 화면 폭이 바뀌면 배치 전환
// 매분: 운영 상태 갱신. '지금' 화면을 보고 있었다면 끼니·날짜가 바뀔 때 따라감
setInterval(() => {
  const next = defaultView(new Date());
  const r = byId[state.tab];
  if (r ? state.date === openDay(r, home.date) : state.date === home.date && state.meal === home.meal) {
    Object.assign(state, next);
    if (r) state.date = openDay(r, next.date);
  }
  home = next;
  render();
}, 60_000);
