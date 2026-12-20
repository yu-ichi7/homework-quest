// localStorage を使ったデータストア。
// 旧Expressサーバーの routes/ と同じ意味論をブラウザ内で提供する。
// データは端末内（localStorage）にのみ保存される。

import {
  DEFAULT_CONFIG, DEFAULT_CHILDREN, DEFAULT_TASKS, DEFAULT_GAME_STATE,
  DEFAULT_SHOOTER_STATE, DEFAULT_SHOOTER_DX_STATE, DEFAULT_LOGIN_STATE, DEFAULT_RHYTHM_STATE,
} from './lib/defaults.js';
import { isSongUnlocked, isSongCleared } from './lib/rhythm.js';
import { canClaimToday, nextLoginStreak, computeLoginReward } from './lib/login.js';
import { recomputeChild } from './lib/progress.js';
import { expandForDay, withCompletionState } from './lib/taskExpand.js';
import {
  computeStreak, taskStreak, taskTotalCount, taskCountByDate, streakUnit, taskPeriodCounts,
} from './lib/streak.js';
import { isWeekly, weekCount, weekStart, ALL_DAYS } from './lib/weekly.js';
import { todayStr, addDays } from './lib/dates.js';
import { balance } from './lib/game.js';
import {
  SENT_KEEP, makeGift, giftSum, giftUrl, giftCode, openUrl, ikimonoBase,
} from './lib/gift.js';
import {
  planeStats, nextUpgradeCost, maxUpgradeLevel, isStageUnlocked,
} from './lib/shooter.js';

export const WEEKDAY_JP = ['日', '月', '火', '水', '木', '金', '土'];

const KEY = 'homework-quest:data';
// 見た目（'a' 夜の冒険 / 'b' 明るいポップ）。本体は data.theme。
// ページを描く前に head の小さなスクリプトが読めるよう、同じ値をこのキーにも写しておく。
const THEME_KEY = 'homework-quest:theme';
export const THEMES = ['a', 'b'];
export const DEFAULT_THEME = 'b';
const DATA_VERSION = 2;

function uuid() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

function seed() {
  const now = new Date().toISOString();
  return {
    version: DATA_VERSION,
    children: DEFAULT_CHILDREN.map((c) => ({ ...c, createdAt: now })),
    tasks: DEFAULT_TASKS.map((t) => ({ ...t, createdAt: now })),
    completions: [],
    game: { ...DEFAULT_GAME_STATE },
    shooter: {
      ...DEFAULT_SHOOTER_STATE,
      upgrades: { ...DEFAULT_SHOOTER_STATE.upgrades },
    },
    shooterDx: { ...DEFAULT_SHOOTER_DX_STATE, upgrades: { ...DEFAULT_SHOOTER_DX_STATE.upgrades } },
    rhythm: { ...DEFAULT_RHYTHM_STATE, best: {} },
    iceCream: { earned: 0, used: 0 },
    login: { ...DEFAULT_LOGIN_STATE },
    ikimono: { sent: [] },
    theme: DEFAULT_THEME,
    config: DEFAULT_CONFIG,
  };
}

// 旧バージョンのデータに、ゲーム欄などを後付けする（非破壊マイグレーション）。
function ensureShape(data) {
  let changed = false;
  if (!data.config) { data.config = DEFAULT_CONFIG; changed = true; }
  // 冒険をやめてシューティングにしたので、古い config.game は捨てて shooter を用意する。
  if (data.config.game) { delete data.config.game; changed = true; }
  if (!data.config.shooter) { data.config.shooter = DEFAULT_CONFIG.shooter; changed = true; }
  else {
    for (const [k, v] of Object.entries(DEFAULT_CONFIG.shooter)) {
      if (data.config.shooter[k] === undefined) { data.config.shooter[k] = v; changed = true; }
    }
    // 得点方式の作り直し・敵の種類追加・背景/ボスのバリエーション追加のたびに
    // ステージ定義を拡張してきたので、bgTheme が無い＝旧い定義は丸ごと差し替える。
    // 一時期、リニューアル版の設定（中ボス・10種類の敵・武器アイテム）で上書きしていた。
    // リニューアル版は「シューティングDX」として別ゲームにしたので、元の設定に戻す。
    const sh = data.config.shooter;
    if (sh.stages?.[0]?.midboss || sh.enemyTypes?.charger || sh.items?.types?.some((t) => t.id === 'spread')) {
      sh.stages = DEFAULT_CONFIG.shooter.stages;
      sh.enemyTypes = DEFAULT_CONFIG.shooter.enemyTypes;
      sh.items = DEFAULT_CONFIG.shooter.items;
      delete sh.midbossAt;
      delete sh.midbossStayMs;
      changed = true;
    }
    if (!sh.stages?.[0]?.bgTheme) {
      sh.stages = DEFAULT_CONFIG.shooter.stages;
      changed = true;
    }
    // 敵の種類（ふつう/かたい/すばやい/狙撃）の定義。
    if (!sh.enemyTypes) {
      sh.enemyTypes = DEFAULT_CONFIG.shooter.enemyTypes;
      changed = true;
    }
    // 1プレイの旧価格（50コイン）は新価格へ。
    if (data.config.shooter.playCost === 50) {
      data.config.shooter.playCost = DEFAULT_CONFIG.shooter.playCost;
      changed = true;
    }
    // 出撃前アイテム（体当たり）の設定。
    if (!data.config.shooter.ramItem) {
      data.config.shooter.ramItem = DEFAULT_CONFIG.shooter.ramItem;
      changed = true;
    }
    // 護衛機の永続強化を後付け／最大3体に拡張（旧定義は1体どまりだった）。
    if (!data.config.shooter.upgrades.escort
      || data.config.shooter.upgrades.escort.costs.length < DEFAULT_CONFIG.shooter.upgrades.escort.costs.length) {
      data.config.shooter.upgrades.escort = DEFAULT_CONFIG.shooter.upgrades.escort;
      changed = true;
    }
  }
  // シューティングの記録・永続強化。
  if (!data.shooter) {
    data.shooter = {
      ...DEFAULT_SHOOTER_STATE,
      upgrades: { ...DEFAULT_SHOOTER_STATE.upgrades },
    };
    changed = true;
  } else {
    if (!data.shooter.upgrades) {
      data.shooter.upgrades = { ...DEFAULT_SHOOTER_STATE.upgrades };
      changed = true;
    } else if (data.shooter.upgrades.escort === undefined) {
      data.shooter.upgrades.escort = 0;
      changed = true;
    }
    if (data.shooter.cleared === undefined) { data.shooter.cleared = 0; changed = true; }
  }
  if (!data.game) {
    // これまでの達成ぶんを、初期コインとして引き継ぐ。
    const earned = (data.completions || []).reduce((s, c) => s + (c.points || 0), 0);
    data.game = { ...DEFAULT_GAME_STATE, coinsEarned: earned };
    changed = true;
  } else {
    for (const [k, v] of Object.entries(DEFAULT_GAME_STATE)) {
      if (data.game[k] === undefined) { data.game[k] = v; changed = true; }
    }
  }

  if (!data.iceCream || typeof data.iceCream !== 'object') { data.iceCream = { earned: 0, used: 0 }; changed = true; }
  if (data.config.iceCreamStreak === undefined) { data.config.iceCreamStreak = DEFAULT_CONFIG.iceCreamStreak; changed = true; }

  // デイリーボーナス。
  if (!data.config.loginBonus) { data.config.loginBonus = DEFAULT_CONFIG.loginBonus; changed = true; }
  if (!data.login || typeof data.login !== 'object') { data.login = { ...DEFAULT_LOGIN_STATE }; changed = true; }

  // シューティングDX（リニューアル版）。記録も永続強化も元のシューティングとは別。
  if (!data.config.shooterDx) { data.config.shooterDx = DEFAULT_CONFIG.shooterDx; changed = true; }
  if (!data.config.shooterDx.upgrades) {
    data.config.shooterDx.upgrades = DEFAULT_CONFIG.shooterDx.upgrades;
    changed = true;
  }
  // ステージが増えたら新しい一覧に差し替える（進み具合は番号で持っているので、第1〜5面の記録は残る）。
  if ((data.config.shooterDx.stages?.length || 0) < DEFAULT_CONFIG.shooterDx.stages.length) {
    data.config.shooterDx.stages = DEFAULT_CONFIG.shooterDx.stages;
    changed = true;
  }
  if (!data.shooterDx || typeof data.shooterDx !== 'object') {
    data.shooterDx = { ...DEFAULT_SHOOTER_DX_STATE, upgrades: { ...DEFAULT_SHOOTER_DX_STATE.upgrades } };
    changed = true;
  } else if (!data.shooterDx.upgrades) {
    // 最初のDXは元のシューティングの強化を共通で使っていた。DX専用の強化を0から持たせる
    // （元のシューティングの強化はそのまま）。
    data.shooterDx.upgrades = { ...DEFAULT_SHOOTER_DX_STATE.upgrades };
    changed = true;
  }

  // リズムゲーム。
  if (!data.config.rhythm) { data.config.rhythm = DEFAULT_CONFIG.rhythm; changed = true; }
  if (!data.rhythm || typeof data.rhythm !== 'object') {
    data.rhythm = { ...DEFAULT_RHYTHM_STATE, best: {} };
    changed = true;
  } else if (!data.rhythm.best || typeof data.rhythm.best !== 'object') {
    data.rhythm.best = {};
    changed = true;
  }

  // いきものゲームへ おくった きろく(さいごの SENT_KEEP 件)。
  if (!data.ikimono || typeof data.ikimono !== 'object') {
    data.ikimono = { sent: [] };
    changed = true;
  } else if (!Array.isArray(data.ikimono.sent)) {
    data.ikimono.sent = [];
    changed = true;
  }

  if (!THEMES.includes(data.theme)) { data.theme = DEFAULT_THEME; changed = true; }

  if (data.version !== DATA_VERSION) { data.version = DATA_VERSION; changed = true; }
  return { data, changed };
}

function load() {
  try {
    const text = localStorage.getItem(KEY);
    if (text) {
      const parsed = JSON.parse(text);
      if (parsed && Array.isArray(parsed.children)) {
        const { data, changed } = ensureShape(parsed);
        if (changed) save(data);
        return data;
      }
    }
  } catch (err) {
    console.error('データの読み込みに失敗。初期化します', err);
  }
  const data = seed();
  save(data);
  return data;
}

function save(data) {
  localStorage.setItem(KEY, JSON.stringify(data));
  localStorage.setItem(THEME_KEY, THEMES.includes(data.theme) ? data.theme : DEFAULT_THEME);
  // ヘッダーのコイン表示（head-coin.js）に知らせる。テスト（node）では document が無い。
  globalThis.document?.dispatchEvent?.(new CustomEvent('hq-saved'));
}

// ---- children ----

export function getChildren() {
  return load().children;
}

export function getConfig() {
  return load().config;
}

export function updateChild(id, { name, color }) {
  const data = load();
  const child = data.children.find((c) => c.id === id);
  if (!child) throw new Error('child not found');
  if (typeof name === 'string' && name.trim()) child.name = name.trim();
  if (typeof color === 'string') child.color = color;
  save(data);
  return child;
}

// ---- tasks ----

export function getTasks() {
  return load().tasks;
}

export function addTask(body) {
  const kind = body.kind === 'spot' ? 'spot' : 'routine';
  const task = {
    id: uuid(),
    childId: body.childId || 'all',
    title: String(body.title || '').trim(),
    icon: body.icon || '⭐',
    points: Number(body.points) || 0,
    kind,
    days: kind === 'routine' ? (Array.isArray(body.days) ? body.days.map(Number) : []) : undefined,
    date: kind === 'spot' ? (body.date || todayStr()) : undefined,
    active: true,
    createdAt: new Date().toISOString(),
  };
  if (!task.title) throw new Error('タスク名を入力してください');
  if (kind === 'routine') applyFrequency(task, body);
  const data = load();
  data.tasks.push(task);
  save(data);
  return task;
}

export function deleteTask(id) {
  const data = load();
  const idx = data.tasks.findIndex((t) => t.id === id);
  if (idx < 0) throw new Error('task not found');
  data.tasks.splice(idx, 1);
  save(data);
}

// タスクの内容を修正する（削除→再作成しなくてよいように）。
export function updateTask(id, body) {
  const data = load();
  const task = data.tasks.find((t) => t.id === id);
  if (!task) throw new Error('task not found');

  const kind = body.kind === 'spot' ? 'spot' : 'routine';
  const title = String(body.title || '').trim();
  if (!title) throw new Error('タスク名を入力してください');

  task.title = title;
  task.icon = body.icon || '⭐';
  task.points = Number(body.points) || 0;
  task.kind = kind;
  if (kind === 'routine') {
    applyFrequency(task, body);
    task.date = undefined;
  } else {
    task.date = body.date || todayStr();
    task.days = undefined;
    delete task.timesPerWeek;
  }
  save(data);
  return task;
}

// 定番の頻度を決める。body.timesPerWeek(1〜50)があれば「週◯回（曜日は決めない）」、なければ曜日指定。
function applyFrequency(task, body) {
  const times = Math.floor(Number(body.timesPerWeek) || 0);
  if (times < 0) throw new Error('週の回数を入れてください');
  if (times >= 1) {
    if (times > 50) throw new Error('週の回数は1〜50回で入れてください');
    task.timesPerWeek = times;
    task.days = [...ALL_DAYS]; // 古い版では「毎日」として出る
    return;
  }
  delete task.timesPerWeek;
  const days = Array.isArray(body.days) ? body.days.map(Number) : [];
  if (days.length === 0) throw new Error('曜日を1つ以上選んでください');
  task.days = days;
}

// 「今日」の表示順で、タスクを1つ上/下（direction: -1 / +1）へ動かす。
// 曜日違いで今日は表示されないタスクを飛び越して、見えているタスク同士だけを入れ替える。
export function moveTask(id, direction, childId, dateStr = todayStr()) {
  const data = load();
  const visible = expandForDay(data.tasks, childId, dateStr, data.completions);
  const pos = visible.findIndex((t) => t.id === id);
  if (pos < 0) return { ok: false, reason: 'not-visible' };
  const swapPos = pos + direction;
  if (swapPos < 0 || swapPos >= visible.length) return { ok: false, reason: 'edge' };
  const otherId = visible[swapPos].id;
  const idxA = data.tasks.findIndex((t) => t.id === id);
  const idxB = data.tasks.findIndex((t) => t.id === otherId);
  [data.tasks[idxA], data.tasks[idxB]] = [data.tasks[idxB], data.tasks[idxA]];
  save(data);
  return { ok: true };
}

// 「今日」の表示順で、タスクを toIndex 番目（0始まり）へ動かす（長押しで引っぱって並び替えるとき）。
// 今日見えているタスクが data.tasks の中で入っていた位置（枠）に、新しい順で入れ直すので、
// 曜日違いで今日は見えていないタスクの位置は変わらない。
export function moveTaskTo(id, toIndex, childId, dateStr = todayStr()) {
  const data = load();
  const order = expandForDay(data.tasks, childId, dateStr, data.completions).map((t) => t.id);
  const from = order.indexOf(id);
  if (from < 0) return { ok: false, reason: 'not-visible' };
  const to = Math.max(0, Math.min(order.length - 1, toIndex));
  if (from === to) return { ok: true, moved: false };
  order.splice(from, 1);
  order.splice(to, 0, id);
  const visible = new Set(order);
  const slots = [];
  data.tasks.forEach((t, i) => { if (visible.has(t.id)) slots.push(i); });
  const byId = new Map(data.tasks.map((t) => [t.id, t]));
  slots.forEach((slot, k) => { data.tasks[slot] = byId.get(order[k]); });
  save(data);
  return { ok: true, moved: true };
}

// タスク履歴ページ用。対象タスクと、日別の達成回数マップ・炎・累計・目標をまとめて返す。
export function getTaskHistory(taskId, today = todayStr()) {
  const data = load();
  const task = data.tasks.find((t) => t.id === taskId);
  if (!task) return null;
  return {
    task,
    countByDate: taskCountByDate(task, data.completions),
    streak: taskStreak(task, data.completions, today),
    streakUnit: streakUnit(task),
    total: taskTotalCount(task, data.completions),
    ...taskPeriodCounts(task, data.completions, today),
    todayCount: (taskCountByDate(task, data.completions)[today]) || 0,
    today,
  };
}

// 記録ページ用。全タスクの継続・累計・最後にやった日をまとめて返す。
export function getTaskSummaries(today = todayStr()) {
  const data = load();
  return data.tasks.map((task) => {
    const counts = taskCountByDate(task, data.completions);
    const dates = Object.keys(counts).sort();
    return {
      id: task.id,
      title: task.title,
      icon: task.icon,
      kind: task.kind,
      streak: taskStreak(task, data.completions, today),
      streakUnit: streakUnit(task),
      total: taskTotalCount(task, data.completions),
      ...taskPeriodCounts(task, data.completions, today),
      lastDone: dates.length > 0 ? dates[dates.length - 1] : null,
    };
  });
}

// ---- 今日のタスク ----

export function getToday(childId, date = todayStr()) {
  const data = load();
  const expanded = expandForDay(data.tasks, childId, date, data.completions);
  const items = withCompletionState(expanded, data.completions, childId, date);
  // その日の達成回数（何回タップしたか）と継続（炎カウンター）を合成する。
  const enriched = items.map((item) => {
    const task = data.tasks.find((t) => t.id === item.id);
    const dayComps = data.completions.filter(
      (c) => c.taskId === item.id && c.childId === childId && c.date === date,
    );
    const doneCount = dayComps.length;
    return {
      ...item,
      doneCount,
      done: doneCount >= 1,
      lastCompletionId: doneCount > 0 ? dayComps[dayComps.length - 1].id : null,
      streak: task ? taskStreak(task, data.completions, date) : 0,
      streakUnit: streakUnit(task),
      total: task ? taskTotalCount(task, data.completions) : 0,
      // 週◯回の定番なら、その週の進み具合（その子の分）。
      week: task && isWeekly(task)
        ? { count: weekCount(task, data.completions, date, { childId }), times: task.timesPerWeek }
        : null,
    };
  });
  return { date, childId, items: enriched };
}

// ---- 達成（チェック / 取り消し） ----

// チェック時。completion 追加 → child を達成ログから再計算。あわせてコインも加算する。
export function addCompletion({ taskId, childId, date = todayStr() }) {
  const data = load();
  const task = data.tasks.find((t) => t.id === taskId);
  if (!task) throw new Error('task not found');
  const child = data.children.find((c) => c.id === childId);
  if (!child) throw new Error('child not found');

  // 何回でも達成できる（タップするたびに1回ぶん記録・ポイント加算）。

  // アイス発行のため、追加前のこのタスクのストリークを控えておく。
  const streakBefore = taskStreak(task, data.completions, date);

  const completion = {
    id: uuid(),
    taskId,
    childId,
    date,
    title: task.title,
    icon: task.icon,
    points: task.points,
    completedAt: new Date().toISOString(),
  };
  data.completions.push(completion);

  const before = { level: child.level, badges: child.badges };
  Object.assign(child, recomputeChild(child, data.completions, data.config));

  // コイン加算（消費型の獲得側）。
  data.game.coinsEarned = (data.game.coinsEarned || 0) + completion.points;

  // 10連続に達するごとにアイスクリームバッジを発行（追加前後のストリーク差で数える）。
  const streakAfter = taskStreak(task, data.completions, date);
  const per = data.config.iceCreamStreak || 10;
  const iceCreamsGained = Math.max(
    0, Math.floor(streakAfter / per) - Math.floor(streakBefore / per),
  );
  if (iceCreamsGained > 0) {
    data.iceCream.earned = (data.iceCream.earned || 0) + iceCreamsGained;
  }

  save(data);

  const leveledUp = child.level > before.level;
  const newBadges = data.config.badges.filter(
    (b) => child.badges.includes(b.id) && !before.badges.includes(b.id),
  );
  return {
    ok: true, completion, child, leveledUp, newBadges,
    coinsGained: completion.points, iceCreamsGained,
  };
}

// チェック外し（誤タップ取り消し）。completion 削除 → child 再計算。コインも戻す。
export function removeCompletion(id) {
  const data = load();
  const idx = data.completions.findIndex((c) => c.id === id);
  if (idx < 0) throw new Error('completion not found');
  const [removed] = data.completions.splice(idx, 1);

  const child = data.children.find((c) => c.id === removed.childId);
  if (child) Object.assign(child, recomputeChild(child, data.completions, data.config));

  // コイン獲得側を戻す（0未満にはしない）。使ったぶんは戻さない。
  data.game.coinsEarned = Math.max(0, (data.game.coinsEarned || 0) - (removed.points || 0));

  save(data);
  return { ok: true, child };
}

// ---- シューティング ----

export function getShooterView() {
  const data = load();
  const cfg = data.config.shooter;
  const s = data.shooter;
  // 永続強化の一覧（今のレベル・次のコイン・最大レベル）。
  const upgrades = Object.entries(cfg.upgrades).map(([kind, u]) => ({
    kind,
    name: u.name,
    icon: u.icon,
    desc: u.desc,
    level: s.upgrades[kind] || 0,
    maxLevel: maxUpgradeLevel(kind, cfg),
    nextCost: nextUpgradeCost(kind, s.upgrades[kind] || 0, cfg),
  }));
  // ステージ一覧（クリア済みの次まで解放）。
  const stages = cfg.stages.map((st, i) => ({
    index: i,
    name: st.name,
    bossName: st.boss.name,
    fullScore: st.clearScore,
    locked: !isStageUnlocked(i, s.cleared || 0),
    cleared: i < (s.cleared || 0),
  }));
  return {
    balance: balance(data.game),
    playCost: cfg.playCost,
    ramCost: cfg.ramItem.cost,
    ramMax: cfg.ramItem.max,
    highScore: s.highScore || 0,
    totalKills: s.totalKills || 0,
    plays: s.plays || 0,
    cleared: s.cleared || 0,
    upgrades,
    stages,
    stats: planeStats(s.upgrades, cfg),
    config: cfg,
  };
}

// コインを払って出撃する。ramCount は体当たりアイテムの購入数（0〜ramItem.max）。
// 戻り値の stats がそのプレイの機体性能。
export function startRun(stageIndex = 0, ramCount = 0) {
  const data = load();
  const cfg = data.config.shooter;
  if (!cfg.stages[stageIndex]) return { ok: false, reason: 'no-stage' };
  if (!isStageUnlocked(stageIndex, data.shooter.cleared || 0)) return { ok: false, reason: 'locked' };
  const ram = Math.max(0, Math.min(cfg.ramItem.max, ramCount || 0));
  const cost = cfg.playCost + ram * cfg.ramItem.cost;
  if (balance(data.game) < cost) return { ok: false, reason: 'not-enough', cost };
  data.game.coinsSpent = (data.game.coinsSpent || 0) + cost;
  save(data);
  return { ok: true, cost, stageIndex, ramCount: ram, stats: planeStats(data.shooter.upgrades, cfg) };
}

// ゲーム終了時。ハイスコア・累計と、どこまでクリアしたか（ステージ解放）を保存する。
export function finishRun({ score = 0, kills = 0, clearedIndex = 0 } = {}) {
  const data = load();
  const s = data.shooter;
  const isNewRecord = score > (s.highScore || 0);
  if (isNewRecord) s.highScore = score;
  s.totalKills = (s.totalKills || 0) + kills;
  s.plays = (s.plays || 0) + 1;
  const unlockedNew = clearedIndex > (s.cleared || 0);
  if (unlockedNew) s.cleared = clearedIndex;
  save(data);
  return {
    isNewRecord, unlockedNew,
    highScore: s.highScore, totalKills: s.totalKills, plays: s.plays, cleared: s.cleared,
  };
}

// ---- シューティングDX（リニューアル版） ----
// ステージの進み・最高得点・永続強化は、どれも元のシューティングとは別に記録する。

export function getShooterDxView() {
  const data = load();
  const cfg = data.config.shooterDx;
  const s = data.shooterDx;
  const upgrades = Object.entries(cfg.upgrades).map(([kind, u]) => ({
    kind,
    name: u.name,
    icon: u.icon,
    desc: u.desc,
    level: s.upgrades[kind] || 0,
    maxLevel: maxUpgradeLevel(kind, cfg),
    nextCost: nextUpgradeCost(kind, s.upgrades[kind] || 0, cfg),
  }));
  const stages = cfg.stages.map((st, i) => ({
    index: i,
    name: st.name,
    bossName: st.boss.name,
    fullScore: st.clearScore,
    locked: !isStageUnlocked(i, s.cleared || 0),
    cleared: i < (s.cleared || 0),
  }));
  return {
    balance: balance(data.game),
    playCost: cfg.playCost,
    ramCost: cfg.ramItem.cost,
    ramMax: cfg.ramItem.max,
    highScore: s.highScore || 0,
    totalKills: s.totalKills || 0,
    plays: s.plays || 0,
    cleared: s.cleared || 0,
    upgrades,
    stages,
    config: cfg,
  };
}

// DXの永続強化を1レベル買う（元のシューティングの強化とは別）。
export function buyDxUpgrade(kind) {
  const data = load();
  const cfg = data.config.shooterDx;
  const level = data.shooterDx.upgrades[kind] || 0;
  const cost = nextUpgradeCost(kind, level, cfg);
  if (cost === null) return { ok: false, reason: 'max' };
  if (balance(data.game) < cost) return { ok: false, reason: 'not-enough', cost };
  data.game.coinsSpent = (data.game.coinsSpent || 0) + cost;
  data.shooterDx.upgrades[kind] = level + 1;
  save(data);
  return { ok: true, cost, kind, level: level + 1 };
}

export function startDxRun(stageIndex = 0, ramCount = 0) {
  const data = load();
  const cfg = data.config.shooterDx;
  if (!cfg.stages[stageIndex]) return { ok: false, reason: 'no-stage' };
  if (!isStageUnlocked(stageIndex, data.shooterDx.cleared || 0)) return { ok: false, reason: 'locked' };
  const ram = Math.max(0, Math.min(cfg.ramItem.max, ramCount || 0));
  const cost = cfg.playCost + ram * cfg.ramItem.cost;
  if (balance(data.game) < cost) return { ok: false, reason: 'not-enough', cost };
  data.game.coinsSpent = (data.game.coinsSpent || 0) + cost;
  save(data);
  return {
    ok: true, cost, stageIndex, ramCount: ram,
    stats: planeStats(data.shooterDx.upgrades, cfg),
  };
}

export function finishDxRun({ score = 0, kills = 0, clearedIndex = 0 } = {}) {
  const data = load();
  const s = data.shooterDx;
  const isNewRecord = score > (s.highScore || 0);
  if (isNewRecord) s.highScore = score;
  s.totalKills = (s.totalKills || 0) + kills;
  s.plays = (s.plays || 0) + 1;
  const unlockedNew = clearedIndex > (s.cleared || 0);
  if (unlockedNew) s.cleared = clearedIndex;
  save(data);
  return {
    isNewRecord, unlockedNew,
    highScore: s.highScore, totalKills: s.totalKills, plays: s.plays, cleared: s.cleared,
  };
}

// 永続強化を1レベル買う。
export function buyUpgrade(kind) {
  const data = load();
  const cfg = data.config.shooter;
  const level = data.shooter.upgrades[kind] || 0;
  const cost = nextUpgradeCost(kind, level, cfg);
  if (cost === null) return { ok: false, reason: 'max' };
  if (balance(data.game) < cost) return { ok: false, reason: 'not-enough', cost };
  data.game.coinsSpent = (data.game.coinsSpent || 0) + cost;
  data.shooter.upgrades[kind] = level + 1;
  save(data);
  return { ok: true, cost, kind, level: level + 1 };
}

// ---- リズムゲーム ----

export function getRhythmView() {
  const data = load();
  const cfg = data.config.rhythm;
  const s = data.rhythm;
  const songs = cfg.songs.map((song, i) => ({
    index: i,
    id: song.id,
    name: song.name,
    bpm: song.bpm,
    fullScore: song.clearScore,
    best: s.best[song.id]?.score || 0,
    fullCombo: Boolean(s.best[song.id]?.fullCombo),
    locked: !isSongUnlocked(i, s.cleared || 0),
    cleared: i < (s.cleared || 0),
  }));
  return {
    balance: balance(data.game),
    playCost: cfg.playCost,
    plays: s.plays || 0,
    cleared: s.cleared || 0,
    songs,
    config: cfg,
  };
}

// コインを払って演奏を始める。
export function startRhythmRun(songIndex = 0) {
  const data = load();
  const cfg = data.config.rhythm;
  const song = cfg.songs[songIndex];
  if (!song) return { ok: false, reason: 'no-song' };
  if (!isSongUnlocked(songIndex, data.rhythm.cleared || 0)) return { ok: false, reason: 'locked' };
  const cost = cfg.playCost;
  if (balance(data.game) < cost) return { ok: false, reason: 'not-enough', cost };
  data.game.coinsSpent = (data.game.coinsSpent || 0) + cost;
  save(data);
  return { ok: true, cost, songIndex, song, config: cfg };
}

// 演奏が終わったとき。最高得点と、どこまでクリアしたか（曲の解放）を保存する。
export function finishRhythmRun({ songIndex = 0, score = 0, fullCombo = false } = {}) {
  const data = load();
  const cfg = data.config.rhythm;
  const song = cfg.songs[songIndex];
  const s = data.rhythm;
  s.plays = (s.plays || 0) + 1;

  const prev = s.best[song.id]?.score || 0;
  const isNewRecord = score > prev;
  if (isNewRecord) s.best[song.id] = { score, fullCombo };
  else if (fullCombo && s.best[song.id]) s.best[song.id].fullCombo = true;

  const cleared = isSongCleared(song, score, cfg);
  const unlockedNew = cleared && (songIndex + 1) > (s.cleared || 0);
  if (unlockedNew) s.cleared = songIndex + 1;

  save(data);
  return {
    isNewRecord, cleared, unlockedNew,
    best: s.best[song.id]?.score || 0,
    plays: s.plays,
  };
}

// ---- いきものゲームへ おくる ----
// コインを 1コイン＝1ほし で 両替して、「あいことば」(しるし)を 作る。
// リンクで ひらくと ホームの アイコンとは べつの 場所(きろくの ない ところ)で ひらく ことが あるので、
// あいことばを コピーして、アイコンから ひらいた いきものゲームの「ほしを うけとる」に はりつけて もらう。
// 受け取りは いきものゲーム側で、同じ id は 2回 足さない(だから 何度 コピーしても 安全)。

export const IKIMONO_MIN = 10;
export const IKIMONO_MAX = 1000;
export const IKIMONO_STEP = 10;

function ikimonoBaseHere() {
  return ikimonoBase(globalThis.location?.hostname || '');
}

export function getIkimonoView() {
  const data = load();
  const base = ikimonoBaseHere();
  const sent = [...data.ikimono.sent].reverse().map((s) => {
    const gift = { id: s.id, amount: s.amount, sum: giftSum(s.amount, s.id) };
    return { id: s.id, amount: s.amount, at: s.at, code: giftCode(gift), url: giftUrl(base, gift) };
  });
  return {
    coins: balance(data.game),
    min: IKIMONO_MIN,
    max: IKIMONO_MAX,
    step: IKIMONO_STEP,
    sent,
    openUrl: openUrl(base),
  };
}

// コインを へらして 記録する。足りなければ なにも 変えない。
export function sendToIkimono(amount) {
  const n = Number(amount);
  if (!Number.isInteger(n) || n < IKIMONO_MIN || n > IKIMONO_MAX || n % IKIMONO_STEP !== 0) {
    return { ok: false, reason: 'bad-amount' };
  }
  const data = load();
  if (balance(data.game) < n) return { ok: false, reason: 'not-enough' };
  const gift = makeGift(n);
  data.game.coinsSpent = (data.game.coinsSpent || 0) + n;
  data.ikimono.sent.push({ id: gift.id, amount: gift.amount, at: new Date().toISOString() });
  if (data.ikimono.sent.length > SENT_KEEP) {
    data.ikimono.sent = data.ikimono.sent.slice(-SENT_KEEP);
  }
  save(data);
  return { ok: true, url: giftUrl(ikimonoBaseHere(), gift), code: giftCode(gift), gift };
}

// ---- デイリーボーナス ----

export function getLoginBonusView() {
  const data = load();
  const today = todayStr();
  const yesterday = addDays(today, -1);
  const claimable = canClaimToday(data.login, today);
  return {
    claimable,
    streak: claimable ? nextLoginStreak(data.login, today, yesterday) : (data.login.streak || 0),
    longestStreak: data.login.longestStreak || 0,
    totalClaims: data.login.totalClaims || 0,
  };
}

// きょうぶんを受け取る。呼ぶたびに新しい乱数で「おまけ」が決まる（演出用にランダム性は毎回そのまま）。
export function claimLoginBonus() {
  const data = load();
  const today = todayStr();
  const yesterday = addDays(today, -1);
  if (!canClaimToday(data.login, today)) return { ok: false, reason: 'already-claimed' };
  const streak = nextLoginStreak(data.login, today, yesterday);
  const reward = computeLoginReward(streak, data.config.loginBonus);
  data.login.streak = streak;
  data.login.longestStreak = Math.max(data.login.longestStreak || 0, streak);
  data.login.lastClaimDate = today;
  data.login.totalClaims = (data.login.totalClaims || 0) + 1;
  data.game.coinsEarned = (data.game.coinsEarned || 0) + reward.totalCoins;
  save(data);
  return { ok: true, streak, reward, longestStreak: data.login.longestStreak };
}

// ---- 見た目 ----

export function getTheme() {
  return load().theme;
}

// 変えたら true。知らない値は無視する。
export function setTheme(theme) {
  if (!THEMES.includes(theme)) return false;
  const data = load();
  data.theme = theme;
  save(data);
  return true;
}

// ---- コイン ----

// いま使える コインの のこり(ヘッダーに いつも 出す)。
export function getCoinBalance() {
  return balance(load().game);
}

// ---- アイスクリームバッジ ----

export function getIceCream() {
  const data = load();
  const earned = data.iceCream.earned || 0;
  const used = data.iceCream.used || 0;
  return { earned, used, available: Math.max(0, earned - used) };
}

// アイスを1つ「割って」使う（演出のみ）。
export function useIceCream() {
  const data = load();
  const earned = data.iceCream.earned || 0;
  const used = data.iceCream.used || 0;
  if (earned - used <= 0) return { ok: false, reason: 'none', earned, used, available: 0 };
  data.iceCream.used = used + 1;
  save(data);
  return { ok: true, earned, used: data.iceCream.used, available: earned - data.iceCream.used };
}

// ---- 集計（記録ページ用） ----

export function getStats(childId, today = todayStr()) {
  const data = load();
  const mine = data.completions.filter((c) => c.childId === childId);

  const streak = computeStreak(mine, today);

  // 直近7日の日別（達成数・ポイント）。
  const last7 = [];
  for (let i = 6; i >= 0; i -= 1) {
    const d = addDays(today, -i);
    const dayItems = mine.filter((c) => c.date === d);
    last7.push({
      date: d,
      count: dayItems.length,
      points: dayItems.reduce((s, c) => s + (c.points || 0), 0),
    });
  }

  const week = last7.reduce(
    (acc, d) => ({ count: acc.count + d.count, points: acc.points + d.points }),
    { count: 0, points: 0 },
  );

  // 今週(日曜から今日まで)。「週◯回」のタスクと同じ数え方。
  const from = weekStart(today);
  const thisWeek = { count: mine.filter((c) => c.date >= from && c.date <= today).length };

  const month = today.slice(0, 7); // YYYY-MM
  const monthItems = mine.filter((c) => c.date.startsWith(month));
  const monthAgg = {
    count: monthItems.length,
    points: monthItems.reduce((s, c) => s + (c.points || 0), 0),
  };

  // 達成日ごとの集計（カレンダーのマーク用）: { 'YYYY-MM-DD': { count, points } }
  const byDate = {};
  for (const c of mine) {
    if (!byDate[c.date]) byDate[c.date] = { count: 0, points: 0 };
    byDate[c.date].count += 1;
    byDate[c.date].points += c.points || 0;
  }

  return { childId, today, streak, last7, week, thisWeek, month: monthAgg, byDate };
}

// ---- バックアップ ----

export function exportData() {
  return load();
}

// バックアップJSONの復元。最低限の形チェックをして保存する。
export function importData(obj) {
  if (!obj || typeof obj !== 'object') throw new Error('ファイルの形式が違います');
  if (!Array.isArray(obj.children) || !Array.isArray(obj.tasks) || !Array.isArray(obj.completions)) {
    throw new Error('バックアップファイルではないようです');
  }
  // 中身は まるごと 引きつぐ(シューティングDX・リズム・デイリーボーナス・いきもの、
  // なくした ペットの 古い データも)。足りない 欄は ensureShape が 足す。
  const base = {
    ...obj,
    version: DATA_VERSION,
    iceCream: obj.iceCream && typeof obj.iceCream === 'object' ? obj.iceCream : { earned: 0, used: 0 },
    config: obj.config && Array.isArray(obj.config.levels) ? obj.config : DEFAULT_CONFIG,
  };
  const { data } = ensureShape(base);
  save(data);
  return data;
}
