import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

// store.js は localStorage を使うので、メモリの代わりを置いてから読み込む。
const mem = new Map();
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => { mem.set(k, String(v)); },
  removeItem: (k) => { mem.delete(k); },
};
const store = await import('../docs/js/store.js');

beforeEach(() => mem.clear());

test('バックアップの読み込みで、DX・リズム・デイリーボーナスの記録が消えない', () => {
  const backup = store.exportData();
  backup.shooterDx = { ...backup.shooterDx, highScore: 4321, cleared: 3, plays: 9 };
  backup.rhythm = { ...backup.rhythm, cleared: 2, plays: 5, best: { s1: { score: 900, fullCombo: true } } };
  backup.login = { streak: 12, longestStreak: 20, lastClaimDate: '2026-12-18', totalClaims: 40 };
  backup.ikimono = { sent: [{ id: 'abcd1234', amount: 50, at: '2026-12-18T00:00:00Z' }] };
  const text = JSON.stringify(backup);

  mem.clear(); // 新しい端末で開いたつもり
  store.importData(JSON.parse(text));
  const after = store.exportData();
  assert.equal(after.shooterDx.highScore, 4321);
  assert.equal(after.shooterDx.cleared, 3);
  assert.equal(after.rhythm.cleared, 2);
  assert.deepEqual(after.rhythm.best.s1, { score: 900, fullCombo: true });
  assert.equal(after.login.streak, 12);
  assert.equal(after.login.totalClaims, 40);
  assert.equal(after.ikimono.sent.length, 1);
});

test('古いバックアップ(DX・リズム・ボーナスが無い)も読める', () => {
  const backup = store.exportData();
  delete backup.shooterDx; delete backup.rhythm; delete backup.login; delete backup.ikimono;
  store.importData(backup);
  const after = store.exportData();
  assert.equal(after.shooterDx.cleared, 0);
  assert.deepEqual(after.rhythm.best, {});
  assert.equal(typeof after.login, 'object');
  assert.deepEqual(after.ikimono.sent, []);
});

test('ペットの古いデータは、バックアップにあれば残す', () => {
  const backup = store.exportData();
  backup.pet = { name: 'ぽち' };
  backup.petAlbum = [{ id: 1 }];
  store.importData(backup);
  const after = store.exportData();
  assert.deepEqual(after.pet, { name: 'ぽち' });
  assert.equal(after.petAlbum.length, 1);
});

test('今週の達成は、日曜から今日までの回数(週◯回と同じ数え方)', () => {
  const [task] = store.getTasks();
  const [child] = store.getChildren();
  // 2026-12-16 は水曜。その週は 12-13(日)〜。直近7日は 12-10〜12-16。
  for (const date of ['2026-12-11', '2026-12-12', '2026-12-13', '2026-12-16']) {
    store.addCompletion({ taskId: task.id, childId: child.id, date });
  }
  const stats = store.getStats(child.id, '2026-12-16');
  assert.equal(stats.thisWeek.count, 2); // 先週の金・土は入らない
  assert.equal(stats.week.count, 4);     // 「この1週間」のグラフは直近7日のまま
});

test('コインの残りを返す', () => {
  const [task] = store.getTasks();
  const [child] = store.getChildren();
  const before = store.getCoinBalance();
  store.addCompletion({ taskId: task.id, childId: child.id, date: '2026-12-19' });
  assert.equal(store.getCoinBalance(), before + task.points);
});

test('見た目: はじめは B。A に変えられ、変な値は入らない', () => {
  assert.equal(store.getTheme(), 'b');
  assert.equal(mem.get('homework-quest:theme'), 'b');
  store.setTheme('a');
  assert.equal(store.getTheme(), 'a');
  assert.equal(mem.get('homework-quest:theme'), 'a');
  store.setTheme('zzz');
  assert.equal(store.getTheme(), 'a');
});

test('見た目: 古い記録(theme なし)は B になり、バックアップで引きつぐ', () => {
  const old = store.exportData();
  delete old.theme;
  store.importData(old);
  assert.equal(store.getTheme(), 'b');
  store.setTheme('a');
  const backup = JSON.parse(JSON.stringify(store.exportData()));
  mem.clear();
  store.importData(backup);
  assert.equal(store.getTheme(), 'a');
  assert.equal(mem.get('homework-quest:theme'), 'a');
});
