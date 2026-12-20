import {
  getChildren, getConfig, getToday, addCompletion, removeCompletion,
  getLoginBonusView, claimLoginBonus, moveTaskTo, WEEKDAY_JP,
} from './store.js';
import { levelProgress } from './lib/levels.js';
import { flameTier } from './lib/streak.js';
import { todayStr, addDays, dayOfWeek } from './lib/dates.js';
import { tileColor } from './lib/tile.js';

// チェックし忘れをあとから直せるように、何日前まで遡れるか。
const MAX_BACK_DAYS = 14;

const state = {
  children: [],
  config: null,
  selectedId: null,
  viewDate: todayStr(),  // いま見ている日（既定は今日）
};

function init() {
  state.children = getChildren();
  state.config = getConfig();
  // 一人用：先頭の子をそのまま使う。
  state.selectedId = state.children[0]?.id;
  renderOwner();
  document.getElementById('login-claim-btn').onclick = handleClaimLoginBonus;
  document.getElementById('day-prev').onclick = () => shiftDay(-1);
  document.getElementById('day-next').onclick = () => shiftDay(1);
  document.getElementById('back-today').onclick = () => { state.viewDate = todayStr(); refresh(); };
  wireSortGestures();
  renderLoginBonus();
  refresh();
  autoClaimLoginBonus();
  // 開きっぱなしで日をまたいだときも、戻ってきたら受け取る。
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    renderLoginBonus();
    autoClaimLoginBonus();
  });
}

// ---- 日付の移動（チェックし忘れをあとから直すため） ----

function shiftDay(delta) {
  const next = addDays(state.viewDate, delta);
  if (next > todayStr()) return;                       // 未来は見られない
  if (next < addDays(todayStr(), -MAX_BACK_DAYS)) return; // 遡りすぎも止める
  state.viewDate = next;
  refresh();
}

function isToday() {
  return state.viewDate === todayStr();
}

function formatDayLabel(dateStr) {
  const [, m, d] = dateStr.split('-').map(Number);
  return `${m}月${d}日（${WEEKDAY_JP[dayOfWeek(dateStr)]}）`;
}

// ---- デイリーボーナス ----

// まだ受け取っていない日だけ、タスクの上に出す。受け取ったら消して、
// 連続日数はレベルの欄の右上（🔥◯日）だけに残す。
function renderLoginBonus() {
  const view = getLoginBonusView();
  document.getElementById('login-streak').textContent = `🔥${view.streak}日`;
  document.getElementById('login-panel').hidden = !view.claimable;
  document.getElementById('login-claim-btn').disabled = false;
  document.getElementById('login-msg').textContent = view.streak > 1
    ? `🔥${view.streak}日目のボーナス！`
    : '今日のボーナス！';
}

// 開いたら、タップしなくても受け取る（箱がゆれてから、お知らせが出る）。
function autoClaimLoginBonus() {
  if (getLoginBonusView().claimable) handleClaimLoginBonus();
}

let claimingLoginBonus = false;
function handleClaimLoginBonus() {
  if (claimingLoginBonus) return;
  claimingLoginBonus = true;
  const btn = document.getElementById('login-claim-btn');
  btn.disabled = true;
  btn.classList.add('shaking');
  setTimeout(() => {
    btn.classList.remove('shaking');
    const res = claimLoginBonus();
    claimingLoginBonus = false;
    renderLoginBonus();
    if (!res.ok) return;
    const r = res.reward;
    let text = `🔥${res.streak}日目 ・ 🪙+${r.baseCoins}`;
    if (r.gotBonus) text += `\nおまけ当たり！ 🪙+${r.bonusCoins}`;
    if (r.isMilestone) text += `\n${res.streak}日達成ボーナス！ 🪙+${r.milestoneCoins}`;
    const emoji = r.isMilestone ? '🎉' : (r.gotBonus ? '✨' : '🎁');
    // ほかのお知らせが出ているときは、その次に見せる。
    if (!document.getElementById('modal').hidden) modalQueue.push([emoji, 'デイリーボーナス！', text]);
    else showModal(emoji, 'デイリーボーナス！', text);
  }, 550);
}

// ヘッダー下に「だれのページか」を名前で表示する。
function renderOwner() {
  const el = document.getElementById('owner');
  if (!el) return;
  const c = currentChild();
  if (!c) return;
  el.innerHTML = `<span class="avatar" style="background:${c.color}">${[...c.name][0] || '？'}</span>${c.name}`;
}

function currentChild() {
  return state.children.find((c) => c.id === state.selectedId);
}

function renderLevel() {
  const child = currentChild();
  const prog = levelProgress(child.xp, state.config.levels);
  document.getElementById('lv-num').textContent = prog.level;
  document.getElementById('lv-name').textContent = prog.name;
  document.getElementById('lv-sub').textContent = prog.isMax
    ? `最高レベル！ 合計 ${child.xp} ポイント`
    : `あと ${prog.xpForNext} ポイントで レベル${prog.level + 1}`;
  document.getElementById('xp-fill').style.width = `${Math.round(prog.ratio * 100)}%`;
  const badge = document.querySelector('.level-badge');
  badge.style.background = child.color;
  // 見た目 A では、メダルのまわりの輪で次のレベルまでの進みを見せる。
  badge.style.setProperty('--p', String(Math.round(prog.ratio * 100)));
  // バッジは「記録」のページで見る。
}

function refresh() {
  renderLevel();
  renderDayNav();
  const { items } = getToday(state.selectedId, state.viewDate);
  const list = document.getElementById('task-list');
  list.innerHTML = '';
  document.getElementById('sort-hint').hidden = items.length === 0;

  const label = isToday() ? '今日のタスク' : `${formatDayLabel(state.viewDate)}のタスク`;
  if (items.length === 0) {
    document.getElementById('today-title').textContent = label;
    list.innerHTML = isToday()
      ? '<div class="empty">今日のタスクはまだありません。<br>「設定」から追加できます。</div>'
      : '<div class="empty">この日の予定のタスクはありません。</div>';
    return;
  }
  const doneCount = items.filter((i) => i.done).length;
  document.getElementById('today-title').textContent = `${label}（${doneCount}/${items.length}）`;
  items.forEach((item) => {
    list.appendChild(taskCard(item));
  });
  wireLongPress(list, items);
}

// 日付の見出し・前後ボタン・「過去を見ています」の帯を更新する。
function renderDayNav() {
  const past = !isToday();
  document.getElementById('task-panel').classList.toggle('viewing-past', past);
  document.getElementById('day-next').disabled = isToday();
  document.getElementById('day-prev').disabled = state.viewDate <= addDays(todayStr(), -MAX_BACK_DAYS);

  const banner = document.getElementById('past-banner');
  banner.hidden = !past;
  if (past) {
    document.getElementById('past-banner-text').textContent = `${formatDayLabel(state.viewDate)}にやった分を、ここでチェックできます`;
  }
}

// サブ情報はチップ1行に収める（チェックしても行数が増えないように）。
function subHtml(item) {
  const chips = [`<span class="t-pt">+${item.points}pt</span>`];
  if (item.week) {
    const met = item.week.count >= item.week.times;
    chips.push(`<span class="t-week${met ? ' met' : ''}">今週${item.week.count}/${item.week.times}回${met ? '✓' : ''}</span>`);
  }
  if (item.doneCount > 0) {
    chips.push(`<span class="t-today-count">${isToday() ? '今日' : 'この日'}${item.doneCount}回</span>`);
  }
  const tier = flameTier(item.streak);
  if (tier > 0) chips.push(`<span class="flame flame-${tier}">🔥${item.streak}${item.streakUnit || '日'}</span>`);
  if (item.total > 0) chips.push(`<span class="t-total">計${item.total}回</span>`);
  return `<div class="t-sub">${chips.join('')}</div>`;
}

function taskCard(item) {
  const card = document.createElement('div');
  card.className = 'task-card' + (item.done ? ' done' : '');

  // チェック丸：やった回数を表示（0回なら空、1回以上で回数）。
  const checkInner = item.doneCount > 0 ? `${item.doneCount}` : '';

  card.innerHTML = `
    <div class="t-icon" title="履歴を見る" style="--tile:${tileColor(item.id)}">${item.icon || '⭐'}</div>
    <div class="t-body">
      <div class="t-title">${item.title}</div>
      ${subHtml(item)}
    </div>
    ${item.doneCount > 0 ? '<button class="t-undo" title="1回もどす">−</button>' : ''}
    <button class="t-check${item.doneCount > 0 ? ' count' : ''}" title="やった！（1回ふやす）">${checkInner}</button>`;

  // アイコンタップで履歴ページへ（カード本体タップ=+1 と分離）。
  card.querySelector('.t-icon').onclick = (e) => {
    e.stopPropagation();
    if (justDragged) return; // アイコンから長押しで並び替えたあとは、履歴を開かない
    location.href = `./task.html?id=${encodeURIComponent(item.id)}`;
  };
  const undoBtn = card.querySelector('.t-undo');
  if (undoBtn) {
    undoBtn.onclick = (e) => { e.stopPropagation(); undoOne(item); };
  }
  // 回数をふやすのは右の〇だけ（カードの長押し=並び替えと取り違えないように）。
  card.querySelector('.t-check').onclick = (e) => { e.stopPropagation(); tapTask(item, e.currentTarget); };
  card.addEventListener('contextmenu', (e) => e.preventDefault()); // 長押しでメニューを出さない
  card.addEventListener('selectstart', (e) => e.preventDefault()); // 長押しで文字を選ばない
  return card;
}

// ---- 長押しで並び替え ----
// カードを長押しすると持ち上がり、そのまま上下に動かして、離した位置へ入れ替わる。
// 長押しが成立する前に指が動いたら、スクロールとみなして何もしない。

const LONG_PRESS_MS = 450;
const MOVE_TOLERANCE = 10; // 長押し待ちの間に、この距離(px)以上動いたらスクロール扱い

let press = null;          // 長押し待ち
let drag = null;           // 並び替え中
let justDragged = false;   // 並び替えを終えた直後（離したときのクリックを無視する）

function wireLongPress(list, items) {
  const cards = [...list.querySelectorAll('.task-card')];
  if (cards.length < 2) return;
  cards.forEach((card, index) => {
    const begin = (e, x, y) => {
      if (drag) return;
      if (e.target.closest('button')) return; // 〇・−ボタンからは始めない（それ以外はどこでも）
      cancelPress();
      press = { list, cards, card, index, item: items[index], startX: x, startY: y };
      press.timer = setTimeout(startDrag, LONG_PRESS_MS);
    };
    // 指は touch イベントで追う。Android の Chrome は、指が動くとスクロールを始めて
    // pointer イベントを打ち切る（pointercancel）ため、pointer だけだと並び替えが途中で止まる。
    card.addEventListener('touchstart', (e) => {
      if (e.touches.length !== 1) { cancelPress(); return; }
      begin(e, e.touches[0].clientX, e.touches[0].clientY);
    }, { passive: true });
    card.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'mouse' || e.button !== 0) return; // マウスだけ。指は touchstart 側
      begin(e, e.clientX, e.clientY);
    });
  });
}

// 指の動き・離す操作は、カードの外へ出ても追えるように document で受ける（init で一度だけ登録）。
function wireSortGestures() {
  const move = (e, x, y) => {
    if (drag) {
      if (e.cancelable) e.preventDefault(); // 並び替え中は画面をスクロールさせない
      moveDrag(y);
    } else if (press && Math.hypot(x - press.startX, y - press.startY) > MOVE_TOLERANCE) {
      cancelPress();
    }
  };
  const end = (cancelled) => { cancelPress(); if (drag) endDrag(cancelled); };

  document.addEventListener('touchmove', (e) => {
    const t = e.touches[0];
    if (t) move(e, t.clientX, t.clientY);
  }, { passive: false });
  document.addEventListener('touchend', (e) => {
    if (drag) e.preventDefault(); // 離したあとのクリック(+1)を出さない
    end(false);
  });
  document.addEventListener('touchcancel', () => end(true));

  document.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') move(e, e.clientX, e.clientY); });
  document.addEventListener('pointerup', (e) => { if (e.pointerType === 'mouse') end(false); });
}

function cancelPress() {
  if (press) clearTimeout(press.timer);
  press = null;
}

function startDrag() {
  const p = press;
  press = null;
  if (!p) return;
  const rects = p.cards.map((c) => c.getBoundingClientRect());
  drag = {
    ...p,
    rects,
    gap: rects[1].top - rects[0].bottom,
    target: p.index,
  };
  p.card.classList.add('dragging');
  p.list.classList.add('sorting');
  // 持ち上がった合図にぶるっとさせる（ページで一度でもタップしたあとでないとブラウザが許可しない）。
  if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.(30);
}

function moveDrag(clientY) {
  const d = drag;
  const dy = clientY - d.startY;
  const self = d.rects[d.index];
  d.card.style.transform = `translateY(${dy}px) scale(1.03)`;
  // 持ち上げたカードの中心より上にある（自分以外の）カードの数＝落とす位置。
  const center = self.top + self.height / 2 + dy;
  let target = 0;
  d.rects.forEach((r, i) => { if (i !== d.index && r.top + r.height / 2 < center) target += 1; });
  d.target = target;
  // あいだのカードを1枚ぶんずらして、落とす場所をあける。
  const shift = self.height + d.gap;
  d.cards.forEach((c, i) => {
    if (i === d.index) return;
    let s = 0;
    if (d.index < target && i > d.index && i <= target) s = -shift;
    if (d.index > target && i >= target && i < d.index) s = shift;
    c.style.transform = s ? `translateY(${s}px)` : '';
  });
}

function endDrag(cancelled) {
  const { item, index, target, list } = drag;
  drag = null;
  list.classList.remove('sorting');
  justDragged = true;
  setTimeout(() => { justDragged = false; }, 60);
  try {
    if (!cancelled && target !== index) moveTaskTo(item.id, target, state.selectedId, state.viewDate);
  } catch (err) {
    console.error(err);
  }
  refresh();
}

// 右の〇をタップするたびに1回ぶん記録する（何回でも）。
// 過去の日を見ているときは、その日の記録として追加される。
function tapTask(item, fromEl) {
  try {
    const from = fromEl?.getBoundingClientRect();
    const res = addCompletion({
      taskId: item.id,
      childId: state.selectedId,
      date: state.viewDate,
    });
    updateChildInState(res.child);
    refresh();
    if (from && res.coinsGained > 0) flyCoin(from);
    celebrate(res);
  } catch (err) {
    console.error(err);
    alert('エラーが発生しました。もう一度試してください。');
  }
}

// 押した〇から、ヘッダーのコインへ 🪙 を飛ばす（もらえたのが目で分かるように）。
function flyCoin(from) {
  const target = document.querySelector('.head-coin');
  if (!target || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const to = target.getBoundingClientRect();
  const coin = document.createElement('div');
  coin.className = 'fly-coin';
  coin.textContent = '🪙';
  coin.style.left = `${from.left + from.width / 2 - 12}px`;
  coin.style.top = `${from.top + from.height / 2 - 14}px`;
  document.body.appendChild(coin);
  requestAnimationFrame(() => {
    const dx = to.left + 10 - (from.left + from.width / 2 - 12);
    const dy = to.top + 2 - (from.top + from.height / 2 - 14);
    coin.style.transform = `translate(${dx}px, ${dy}px) scale(0.8)`;
  });
  setTimeout(() => {
    coin.remove();
    target.classList.remove('bump');
    void target.offsetWidth; // 続けて押しても、毎回ぴょんと動くように
    target.classList.add('bump');
  }, 700);
}

// 1回ぶん戻す（誤タップの取り消し）。
function undoOne(item) {
  try {
    if (!item.lastCompletionId) return;
    const res = removeCompletion(item.lastCompletionId);
    updateChildInState(res.child);
    refresh();
  } catch (err) {
    console.error(err);
  }
}

function updateChildInState(child) {
  if (!child) return;
  const idx = state.children.findIndex((c) => c.id === child.id);
  if (idx >= 0) state.children[idx] = child;
}

// 起きたお祝いを順番に見せる（レベルアップ→バッジ→アイス）。
let modalQueue = [];
function celebrate(res) {
  modalQueue = [];
  if (res.leveledUp) {
    const prog = levelProgress(res.child.xp, state.config.levels);
    modalQueue.push(['🎊', `レベルアップ！ レベル${prog.level}`, `称号「${prog.name}」に到達！`]);
  }
  if (res.newBadges && res.newBadges.length > 0) {
    const b = res.newBadges[0];
    modalQueue.push([b.icon, 'バッジ獲得！', `「${b.name}」— ${b.desc}`]);
  }
  if (res.iceCreamsGained > 0) {
    modalQueue.push(['🍦', 'アイスクリームバッジ！', `${res.iceCreamsGained}こ もらった！「記録」ページでタップして使えるよ`]);
  }
  showNextModal();
}

function showNextModal() {
  const next = modalQueue.shift();
  if (!next) return;
  showModal(next[0], next[1], next[2]);
}

function showModal(emoji, title, text) {
  document.getElementById('modal-emoji').textContent = emoji;
  document.getElementById('modal-title').textContent = title;
  document.getElementById('modal-text').textContent = text;
  document.getElementById('modal').hidden = false;
}
document.getElementById('modal-ok').onclick = () => {
  document.getElementById('modal').hidden = true;
  // 続きのお祝いがあれば見せる。
  if (modalQueue.length > 0) setTimeout(showNextModal, 150);
};

try {
  init();
} catch (err) {
  console.error(err);
  document.getElementById('task-list').innerHTML = '<div class="empty">読み込みに失敗しました</div>';
}
