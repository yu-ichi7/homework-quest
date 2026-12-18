import {
  getChildren, getConfig, getStats, getIceCream, useIceCream, getTaskSummaries, WEEKDAY_JP,
} from './store.js';
import { flameTier } from './lib/streak.js';
import { tileColor } from './lib/tile.js';

const state = { children: [], selectedId: null };

function init() {
  state.children = getChildren();
  // 一人用：先頭の子をそのまま使う。
  state.selectedId = state.children[0]?.id;
  refresh();
}

function refresh() {
  const stats = getStats(state.selectedId);
  document.getElementById('s-streak').innerHTML = `${stats.streak}<span class="u">日</span>`;
  document.getElementById('s-week').textContent = `${stats.thisWeek.count}`;
  document.getElementById('s-month').textContent = `${stats.month.points}`;
  renderBadges();
  renderBars(stats.last7);
  renderCalendar(stats);
  renderTaskSummaries();
  renderIceCream();
}

// ---- バッジ（とったものを先に。まだのものは条件だけ見せる） ----

function renderBadges() {
  const child = state.children.find((c) => c.id === state.selectedId);
  const all = getConfig().badges || [];
  const earned = all.filter((b) => child?.badges?.includes(b.id));
  const locked = all.filter((b) => !child?.badges?.includes(b.id));
  document.getElementById('badge-title').textContent = `バッジ（${earned.length}/${all.length}）`;
  const el = document.getElementById('badges');
  el.innerHTML = '';
  for (const b of [...earned, ...locked]) {
    const got = earned.includes(b);
    const chip = document.createElement('span');
    chip.className = 'badge-chip' + (got ? '' : ' locked');
    chip.innerHTML = `<span>${b.icon}</span>${got ? b.name : '？？？'}`;
    chip.title = got ? b.desc : `条件: ${b.desc}`;
    el.appendChild(chip);
  }
}

// ---- タスクごとの記録（タップで各タスクの履歴ページへ） ----

function renderTaskSummaries() {
  const el = document.getElementById('task-summaries');
  const items = getTaskSummaries();
  el.innerHTML = items.length ? '' : '<div class="empty">タスクがまだありません</div>';

  for (const t of items) {
    const row = document.createElement('div');
    row.className = 'task-row link';

    const chips = [];
    const tier = flameTier(t.streak);
    if (tier > 0) chips.push(`<span class="flame flame-${tier}">🔥${t.streak}${t.streakUnit || '日'}</span>`);
    chips.push(`<span class="t-today-count">今月${t.monthCount}回</span>`);
    chips.push(`<span class="t-total">今年${t.yearCount}回</span>`);
    chips.push(`<span class="t-total">計${t.total}回</span>`);
    if (t.lastDone) chips.push(`<span class="t-total">最後 ${formatShortDate(t.lastDone)}</span>`);
    else chips.push('<span class="t-total">まだ記録なし</span>');

    row.innerHTML = `
      <div class="icon" style="--tile:${tileColor(t.id)}">${t.icon || '⭐'}</div>
      <div class="meta">
        <div class="name">${t.title}</div>
        <div class="t-sub">${chips.join('')}</div>
      </div>
      <div class="row-chevron">›</div>`;
    row.onclick = () => { location.href = `./task.html?id=${encodeURIComponent(t.id)}`; };
    el.appendChild(row);
  }
}

function formatShortDate(dateStr) {
  const [, m, d] = dateStr.split('-').map(Number);
  return `${m}/${d}`;
}

// ---- アイスクリームバッジ棚 ----

function renderIceCream() {
  const ice = getIceCream();
  document.getElementById('ice-counts').textContent = `もらった ${ice.earned}こ ・ つかった ${ice.used}こ ・ いまある ${ice.available}こ`;

  const shelf = document.getElementById('ice-shelf');
  shelf.innerHTML = '';
  for (let i = 0; i < ice.available; i += 1) {
    const btn = document.createElement('button');
    btn.className = 'ice-item';
    btn.textContent = '🍦';
    btn.title = 'タップで割れる！';
    btn.onclick = () => breakIce(btn);
    shelf.appendChild(btn);
  }

  const hint = document.getElementById('ice-hint');
  hint.textContent = ice.available > 0
    ? 'タップすると割れて使えるよ。'
    : (ice.earned > 0 ? 'ぜんぶ使ったね！また10連続でもらえるよ。' : 'まだないよ。タスクを10連続で達成するともらえる！');
}

// 割れるアニメーションを見せてから消費する。
let breaking = false;
function breakIce(btn) {
  if (breaking) return;
  breaking = true;
  btn.classList.add('breaking');
  btn.disabled = true;
  setTimeout(() => {
    useIceCream();
    breaking = false;
    refresh();
  }, 500);
}

function renderBars(last7) {
  const el = document.getElementById('bars');
  el.innerHTML = '';
  const max = Math.max(1, ...last7.map((d) => d.points));
  for (const d of last7) {
    const dow = WEEKDAY_JP[dayOfWeekJp(d.date)];
    const col = document.createElement('div');
    col.className = 'bar-col';
    const h = Math.round((d.points / max) * 100);
    col.innerHTML = `
      <div class="bar-val">${d.points || ''}</div>
      <div class="bar" style="height:${d.points ? Math.max(h, 5) : 0}%"></div>
      <div class="bar-label">${dow}</div>`;
    el.appendChild(col);
  }
}

function dayOfWeekJp(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, m - 1, d).getDay();
}

function renderCalendar(stats) {
  const [y, m] = stats.today.split('-').map(Number);
  document.getElementById('cal-title').textContent = `${y}年 ${m}月のカレンダー`;
  const el = document.getElementById('cal');
  el.innerHTML = '';
  for (const w of WEEKDAY_JP) {
    const h = document.createElement('div');
    h.className = 'dow';
    h.textContent = w;
    el.appendChild(h);
  }
  const first = new Date(y, m - 1, 1).getDay();
  const daysInMonth = new Date(y, m, 0).getDate();
  for (let i = 0; i < first; i += 1) {
    const c = document.createElement('div');
    c.className = 'cell empty';
    el.appendChild(c);
  }
  for (let day = 1; day <= daysInMonth; day += 1) {
    const ds = `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const info = stats.byDate[ds];
    const cell = document.createElement('div');
    cell.className = 'cell' + (info ? ' done' : '') + (ds === stats.today ? ' today' : '');
    cell.innerHTML = `<div>${day}</div>` + (info ? `<div class="pt">${info.points}</div>` : '');
    el.appendChild(cell);
  }
}

try {
  init();
} catch (err) {
  console.error(err);
}
