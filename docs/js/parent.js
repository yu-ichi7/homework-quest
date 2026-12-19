import {
  getChildren, getTasks, addTask, updateTask, deleteTask, updateChild,
  exportData, importData, getTheme, setTheme, WEEKDAY_JP,
} from './store.js';
import { todayStr } from './lib/dates.js';
import { tileColor } from './lib/tile.js';

// アイコンパレット（勉強・お手伝い・運動・生活・趣味など）。
const TASK_ICONS = [
  '📚', '📖', '✏️', '📝', '🧮', '🔤', '🎒',
  '🧹', '🧽', '🍽️', '🛁', '🗑️', '🧺', '🍚',
  '🏃', '💪', '⚽', '🚴', '🤸', '🏊', '⚾',
  '🦷', '🛏️', '🌅', '🐶', '🌱', '💊',
  '🎹', '🎸', '🎨', '🎯', '⭐', '🔥',
];

const state = { children: [], tasks: [], editingId: null, icon: '📚' };

function init() {
  load();
  buildDayPicker();
  buildIconPicker();
  wireForm();
  wireBackup();
  wireTheme();
}

// ---- 見た目（A 夜の冒険 / B 明るいポップ） ----

const THEME_COLOR = { a: '#1e1b4b', b: '#f97316' };

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLOR[theme]);
  document.querySelectorAll('[data-theme-opt]').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.themeOpt === theme));
  });
}

function wireTheme() {
  document.querySelectorAll('[data-theme-opt]').forEach((b) => {
    b.onclick = () => { if (setTheme(b.dataset.themeOpt)) applyTheme(b.dataset.themeOpt); };
  });
  applyTheme(getTheme());
}

function load() {
  state.children = getChildren();
  state.tasks = getTasks();
  renderTaskLists();
  renderChildEdit();
}

function buildDayPicker() {
  const el = document.getElementById('f-days');
  el.innerHTML = '';
  WEEKDAY_JP.forEach((w, i) => {
    const lbl = document.createElement('label');
    lbl.innerHTML = `<input type="checkbox" value="${i}" ${i >= 1 && i <= 5 ? 'checked' : ''}/><span>${w}</span>`;
    el.appendChild(lbl);
  });
}

function buildIconPicker() {
  const panel = document.getElementById('f-icon-pick');
  panel.innerHTML = '';
  for (const ic of TASK_ICONS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'icon-opt';
    btn.textContent = ic;
    btn.onclick = () => { setIcon(ic); closeIconPanel(); };
    panel.appendChild(btn);
  }
  // ドロップダウンの開閉。
  document.getElementById('f-icon-btn').onclick = (e) => {
    e.stopPropagation();
    panel.hidden = !panel.hidden;
  };
  // 外側をタップしたら閉じる。
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.icon-dropdown')) closeIconPanel();
  });
  // 自由入力欄で打った絵文字も選択として反映する。
  document.getElementById('f-icon').oninput = (e) => {
    const v = [...(e.target.value || '')][0];
    if (v) { state.icon = v; refreshIconUI(); }
  };
  setIcon(state.icon);
}

function closeIconPanel() {
  document.getElementById('f-icon-pick').hidden = true;
}

function setIcon(ic) {
  state.icon = ic;
  document.getElementById('f-icon').value = '';
  refreshIconUI();
}

function refreshIconUI() {
  document.getElementById('f-icon-current').textContent = state.icon;
  document.querySelectorAll('#f-icon-pick .icon-opt').forEach((b) => {
    b.classList.toggle('active', b.textContent === state.icon);
  });
}

function wireForm() {
  const kind = document.getElementById('f-kind');
  kind.onchange = updateScheduleFields;
  document.getElementById('f-freq').onchange = updateScheduleFields;
  document.getElementById('f-add').onclick = handleSubmitTask;
  document.getElementById('f-cancel').onclick = exitEditMode;
  document.getElementById('open-form').onclick = () => { exitEditMode(); openForm(); };
  // 削除は 編集の 中だけに 置く(一覧の 行で 押しまちがえないように)。
  document.getElementById('f-delete').onclick = () => {
    const t = state.tasks.find((x) => x.id === state.editingId);
    if (!t || !confirm(`「${t.title}」を削除しますか？`)) return;
    exitEditMode();
    deleteTask(t.id);
    load();
    document.getElementById('list-msg').textContent = `🗑 「${t.title}」を削除しました`;
  };
}

// 入力欄は ふだんは しまっておき、「＋ タスクを追加」か ✏️ で開く。
function openForm() {
  document.getElementById('task-form').hidden = false;
  document.getElementById('open-form').hidden = true;
  document.getElementById('f-msg').textContent = '';
  document.getElementById('list-msg').textContent = '';
  document.getElementById('task-form').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function closeForm() {
  document.getElementById('task-form').hidden = true;
  document.getElementById('open-form').hidden = false;
}

// 種類・くり返し方に合わせて、曜日・日付の欄を出し分ける。
function updateScheduleFields() {
  const isSpot = document.getElementById('f-kind').value === 'spot';
  const weekly = !isSpot && document.getElementById('f-freq').value === 'weekly';
  document.getElementById('freq-field').hidden = isSpot;
  document.getElementById('times-row').hidden = !weekly;
  document.getElementById('freq-hint').hidden = !weekly;
  document.getElementById('days-field').hidden = isSpot || weekly;
  document.getElementById('date-field').hidden = !isSpot;
}

function handleSubmitTask() {
  const kind = document.getElementById('f-kind').value;
  const freeIcon = [...(document.getElementById('f-icon').value || '')][0];
  const body = {
    childId: 'all',
    title: document.getElementById('f-title').value,
    icon: freeIcon || state.icon || '⭐',
    points: Number(document.getElementById('f-points').value) || 0,
    kind,
  };
  if (kind === 'routine') {
    body.timesPerWeek = document.getElementById('f-freq').value === 'weekly'
      ? Math.floor(Number(document.getElementById('f-times').value) || 0) || -1 // 空欄はエラーにする
      : 0;
    body.days = [...document.querySelectorAll('#f-days input:checked')].map((i) => Number(i.value));
  } else {
    body.date = document.getElementById('f-date').value;
  }
  const msg = document.getElementById('f-msg');
  try {
    const done = state.editingId ? '更新しました' : '追加しました';
    if (state.editingId) updateTask(state.editingId, body);
    else addTask(body);
    exitEditMode();
    load();
    document.getElementById('list-msg').textContent = `✅ 「${body.title.trim()}」を${done}`;
  } catch (err) {
    msg.textContent = '⚠️ ' + err.message;
  }
}

function enterEditMode(task) {
  state.editingId = task.id;
  document.getElementById('f-heading').textContent = 'タスクを編集';
  document.getElementById('f-add').textContent = '更新する';
  document.getElementById('f-delete').hidden = false;
  openForm();
  document.getElementById('f-title').value = task.title;
  setIcon(task.icon || '📚');
  document.getElementById('f-points').value = task.points;
  document.getElementById('f-kind').value = task.kind;
  document.getElementById('f-freq').value = task.timesPerWeek ? 'weekly' : 'days';
  document.getElementById('f-times').value = task.timesPerWeek || 2;
  updateScheduleFields();
  const isSpot = task.kind === 'spot';
  if (isSpot) {
    document.getElementById('f-date').value = task.date || '';
  } else {
    const days = task.days || [];
    document.querySelectorAll('#f-days input').forEach((input) => {
      input.checked = days.includes(Number(input.value));
    });
  }
}

function exitEditMode() {
  state.editingId = null;
  document.getElementById('f-heading').textContent = 'タスクを追加';
  document.getElementById('f-add').textContent = '追加する';
  document.getElementById('f-delete').hidden = true;
  closeForm();
  document.getElementById('f-title').value = '';
  setIcon('📚');
  document.getElementById('f-points').value = 10;
  document.getElementById('f-kind').value = 'routine';
  document.getElementById('f-freq').value = 'days';
  document.getElementById('f-times').value = 2;
  updateScheduleFields();
  document.querySelectorAll('#f-days input').forEach((input, i) => {
    input.checked = i >= 1 && i <= 5;
  });
}

function renderTaskLists() {
  const routines = state.tasks.filter((t) => t.kind === 'routine');
  const spots = state.tasks.filter((t) => t.kind === 'spot');
  document.getElementById('routine-list').innerHTML = routines.length
    ? '' : '<div class="empty">まだありません。<br>「＋ タスクを追加」から、<br>毎週くり返すタスクを入れられます。</div>';
  routines.forEach((t) => document.getElementById('routine-list').appendChild(taskRow(t)));

  document.getElementById('spot-list').innerHTML = spots.length
    ? '' : '<div class="empty">まだありません。<br>「＋ タスクを追加」で<br>種類を「スポット」にすると、<br>1回だけのタスクを入れられます。</div>';
  spots.forEach((t) => document.getElementById('spot-list').appendChild(taskRow(t)));
}

function taskRow(t) {
  const row = document.createElement('div');
  row.className = 'task-row';
  let schedule = t.date;
  if (t.kind === 'routine') {
    schedule = t.timesPerWeek
      ? `週${t.timesPerWeek}回（曜日自由）`
      : (t.days || []).map((d) => WEEKDAY_JP[d]).join('・');
  }
  row.innerHTML = `
    <div class="icon" style="--tile:${tileColor(t.id)}">${t.icon || '⭐'}</div>
    <div class="meta">
      <div class="name">${t.title}</div>
      <div class="sub"><span>${schedule}</span><span>${t.points}ポイント</span></div>
    </div>`;
  const hist = document.createElement('button');
  hist.className = 'row-icon-btn';
  hist.textContent = '📈';
  hist.title = '履歴を見る';
  hist.onclick = () => { location.href = `./task.html?id=${encodeURIComponent(t.id)}`; };
  row.appendChild(hist);
  const edit = document.createElement('button');
  edit.className = 'row-icon-btn';
  edit.textContent = '✏️';
  edit.title = '編集';
  edit.onclick = () => enterEditMode(t);
  row.appendChild(edit);
  return row;
}

function renderChildEdit() {
  const el = document.getElementById('child-edit');
  el.innerHTML = '';
  for (const c of state.children) {
    const row = document.createElement('div');
    row.className = 'task-row';
    row.innerHTML = `
      <input class="name-in" value="${c.name}" aria-label="名前" />
      <input class="color-in" type="color" value="${c.color}" aria-label="テーマカラー" />`;
    const save = document.createElement('button');
    save.className = 'btn small';
    save.textContent = '保存';
    save.onclick = () => {
      updateChild(c.id, {
        name: row.querySelector('.name-in').value,
        color: row.querySelector('.color-in').value,
      });
      load();
    };
    row.appendChild(save);
    el.appendChild(row);
  }
}

// ---- バックアップ ----

function wireBackup() {
  document.getElementById('backup-export').onclick = () => {
    const data = exportData();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `homework-quest-backup-${todayStr()}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    document.getElementById('backup-msg').textContent = '✅ 書き出しました';
  };

  const fileInput = document.getElementById('backup-file');
  document.getElementById('backup-import').onclick = () => fileInput.click();
  fileInput.onchange = async () => {
    const msg = document.getElementById('backup-msg');
    const file = fileInput.files[0];
    if (!file) return;
    if (!confirm('今のデータをバックアップの内容で置き換えます。よろしいですか？')) {
      fileInput.value = '';
      return;
    }
    try {
      const text = await file.text();
      importData(JSON.parse(text));
      msg.textContent = '✅ 読み込みました';
      load();
      applyTheme(getTheme());
    } catch (err) {
      console.error(err);
      msg.textContent = '⚠️ ' + (err.message || '読み込みに失敗しました');
    } finally {
      fileInput.value = '';
    }
  };
}

try {
  init();
} catch (err) {
  console.error(err);
}
