// ゲーム画面の入口メニュー（シューティング／リズム／いきもの）と、その中の画面切り替え。
// タブ変更を CustomEvent('game-tab-changed') で通知し、
// 各モジュール（shooter.js / rhythm.js）はこれを見て requestAnimationFrame ループを
// 開始/停止する（非表示タブでの無駄な描画やゲーム進行を防ぐ）。

import {
  getShooterView, getShooterDxView, getRhythmView, getIkimonoView,
} from './store.js';

// メニューのカードに、1回の値段と いままでの記録を出す。
function renderMenuInfo() {
  const info = {};
  try {
    const sh = getShooterView();
    info.shooter = [`🪙${sh.playCost}`, `🏆 ${sh.highScore.toLocaleString('ja-JP')}`];
    const dx = getShooterDxView();
    info.shooterdx = [`🪙${dx.playCost}`, `🏆 ${dx.highScore.toLocaleString('ja-JP')}`];
    const rh = getRhythmView();
    info.rhythm = [`🪙${rh.playCost}`, `🎼 ${rh.cleared}/${rh.songs.length}曲`];
    const ik = getIkimonoView();
    info.ikimono = ['🪙→⭐', ik.sent.length ? `${ik.sent.length}回 おくった` : 'ほしに かえる'];
  } catch (err) {
    console.error(err);
    return;
  }
  for (const el of document.querySelectorAll('.menu-card-info')) {
    const [cost, rec] = info[el.dataset.info] || [];
    el.innerHTML = cost ? `<span class="mc-cost">${cost}</span><span class="mc-rec">${rec}</span>` : '';
  }
}

function activate(tab) {
  if (tab === 'menu') renderMenuInfo();
  document.getElementById('game-menu').hidden = tab !== 'menu';
  document.getElementById('tab-shooter').hidden = tab !== 'shooter';
  document.getElementById('tab-shooterdx').hidden = tab !== 'shooterdx';
  document.getElementById('tab-rhythm').hidden = tab !== 'rhythm';
  document.getElementById('tab-ikimono').hidden = tab !== 'ikimono';
  document.dispatchEvent(new CustomEvent('game-tab-changed', { detail: { tab } }));
}

for (const card of document.querySelectorAll('.menu-card')) {
  card.onclick = () => activate(card.dataset.tab);
}
for (const btn of document.querySelectorAll('[data-back]')) {
  btn.onclick = () => activate('menu');
}

// 初期表示はメニュー（シューティング／リズム／いきものをタップして入る）。
activate('menu');
