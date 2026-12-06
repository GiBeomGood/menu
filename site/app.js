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
  parseItem,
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

// ---------------------------------------------------------------- 데이터 (주 단위 파일, 한 번만 받음)
const cache = new Map();
function load(id, date) {
  const path = dataPath(id, date);
  if (!cache.has(path)) {
    cache.set(
      path,
      fetch(path)
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
    );
  }
  return cache.get(path);
}

// ---------------------------------------------------------------- 상태 (주소에 남기지 않음)
const start = defaultView(new Date());
const state = { tab: "day", date: start.date, meal: start.meal, week: weekStart(start.date) };

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const byId = Object.fromEntries(RESTAURANTS.map((r) => [r.id, r]));

// ---------------------------------------------------------------- 조각
function menuList(menu) {
  const li = menu.map((it) => {
    const { names, tag, sub } = parseItem(it);
    const head = tag ? `<span class="tag">${esc(tag)}</span>` : "";
    const name = names.map(esc).join('<span class="sep">·</span>');
    const subLine = sub ? `<div class="sub">${sub.map(esc).join(" · ")}</div>` : "";
    return `<li>${head}<span class="name">${name}</span>${subLine}</li>`;
  });
  return `<ul class="menu">${li.join("")}</ul>`;
}

function chips(tags, cls = "chip") {
  return tags?.length
    ? `<div class="chips">${tags.map((t) => `<span class="${cls}">${esc(t)}</span>`).join("")}</div>`
    : "";
}

function mealBody(meal) {
  const simple = meal.simple
    ? `<div class="simple">${chips(meal.simple.tags, "chip chip-dim")}${menuList(meal.simple.menu)}</div>`
    : "";
  return chips(meal.tags) + menuList(meal.menu) + simple;
}

// ---------------------------------------------------------------- 일간: 한 끼니에 세 식당
async function renderDay(now) {
  const { date, meal } = state;
  const today = iso(now);
  const weeks = await Promise.all(RESTAURANTS.map((r) => load(r.id, date)));

  const cards = RESTAURANTS.map((r, i) => {
    const h = hoursFor(r, date, meal);
    const st = status(r, date, meal, now);
    const data = weeks[i];
    const m = data?.days?.[date]?.[meal];
    const meta = [h && `${h[0]}~${h[1]}`, m && priceLabel(data.price[meal], m.tags), m?.kcal && `${m.kcal} kcal`]
      .filter(Boolean)
      .join(" · ");
    const body = !h ? "" : m ? mealBody(m) : `<div class="empty">식단 정보 없음</div>`;
    const badge = st.label ? `<span class="badge b-${st.kind}">${st.label}</span>` : "";
    return `
      <section class="card glass" data-kind="${st.kind}" style="--accent: var(--${r.accent})">
        <div class="card-head"><span class="dot"></span><span class="card-name">${r.name}</span>${badge}</div>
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
      ${date !== today ? `<button class="pill" data-act="today">오늘</button>` : ""}
    </div>
    <div class="seg glass">${segs}</div>
    <div class="cards">${cards.join("")}</div>`;
}

// ---------------------------------------------------------------- 주간: 한 식당의 한 주
async function renderWeek(now) {
  const r = byId[state.tab];
  const mon = state.week;
  const today = iso(now);
  const data = await load(r.id, mon);
  const days = [...Array(r.weekend ? 7 : 5)].map((_, i) => addDays(mon, i));
  const meals = MEALS.filter((k) => r.hours[k]);
  const cur = defaultView(now);

  const cols = days.map((d) => {
    const blocks = meals.map((k) => {
      const m = data?.days?.[d]?.[k];
      const h = hoursFor(r, d, k);
      const now_ = d === cur.date && k === cur.meal ? " now" : "";
      const head = `<div class="meal-head"><b>${MEAL_NAME[k]}</b><span class="dim">${
        m?.kcal ? `${m.kcal} kcal` : h ? `${h[0]}~${h[1]}` : ""
      }</span></div>`;
      return `<div class="meal${now_}">${head}${m ? mealBody(m) : `<div class="empty">정보 없음</div>`}</div>`;
    });
    const isToday = d === today;
    return `
      <section class="day glass${isToday ? " today" : ""}" id="d-${d}">
        <button class="day-head" data-goto="${d}">
          <span>${monthDay(d)} <span class="dim">(${weekday(d)})</span></span>${isToday ? `<em>오늘</em>` : ""}
        </button>
        ${blocks.join("")}
      </section>`;
  });

  const info = meals
    .map((k) => {
      const h = r.hours[k];
      const p = data?.price?.[k];
      return `<span>${MEAL_NAME[k]} ${h[0]}~${h[1]}${p ? ` · ${p.toLocaleString("ko-KR")}원` : ""}</span>`;
    })
    .join("");

  return `
    <div class="bar glass" style="--accent: var(--${r.accent})">
      <button class="icon-btn" data-act="prev-week" aria-label="이전 주">‹</button>
      <div class="bar-title">${monthDay(mon)} ~ ${monthDay(addDays(mon, 6))}</div>
      <button class="icon-btn" data-act="next-week" aria-label="다음 주">›</button>
      ${mon !== weekStart(today) ? `<button class="pill" data-act="this-week">이번 주</button>` : ""}
    </div>
    <div class="info" style="--accent: var(--${r.accent})">${info}</div>
    ${data ? `<div class="week" style="--n: ${days.length}; --rows: ${meals.length + 1}; --accent: var(--${r.accent})">${cols.join("")}</div>` : `<div class="empty glass pad">이 주의 식단 정보가 없습니다</div>`}`;
}

// ---------------------------------------------------------------- 그리기
const view = document.getElementById("view");
const tabs = document.getElementById("tabs");

async function render({ scroll = false } = {}) {
  const now = new Date();
  tabs.innerHTML = [["day", "일간"], ...RESTAURANTS.map((r) => [r.id, r.short])]
    .map(([id, label]) => {
      const accent = byId[id] ? ` style="--accent: var(--${byId[id].accent})"` : "";
      return `<button class="tab${state.tab === id ? " on" : ""}" data-tab="${id}"${accent}>${label}</button>`;
    })
    .join("");
  view.innerHTML = state.tab === "day" ? await renderDay(now) : await renderWeek(now);
  if (scroll && state.tab !== "day" && matchMedia("(max-width: 899px)").matches) {
    document.getElementById(`d-${iso(now)}`)?.scrollIntoView({ block: "start" });
  }
}

document.addEventListener("click", (e) => {
  const t = e.target.closest("button");
  if (!t) return;
  const scroll = { scroll: false };
  if (t.dataset.tab) {
    state.tab = t.dataset.tab;
    state.week = weekStart(state.date);
    scroll.scroll = true;
    window.scrollTo(0, 0);
  } else if (t.dataset.meal) {
    state.meal = t.dataset.meal;
  } else if (t.dataset.goto) {
    Object.assign(state, { tab: "day", date: t.dataset.goto });
    window.scrollTo(0, 0);
  } else {
    const act = t.dataset.act;
    if (act === "prev") state.date = addDays(state.date, -1);
    else if (act === "next") state.date = addDays(state.date, 1);
    else if (act === "today") Object.assign(state, defaultView(new Date()));
    else if (act === "prev-week") state.week = addDays(state.week, -7);
    else if (act === "next-week") state.week = addDays(state.week, 7);
    else if (act === "this-week") state.week = weekStart(iso(new Date()));
    else return;
  }
  render(scroll);
});

render();
setInterval(() => render(), 60_000); // 운영 중/종료 표시 갱신
