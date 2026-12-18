// ヘッダーの右上に、いま使えるコインの のこりを いつも出す。
// データを保存するたびに store.js が 'hq-saved' を出すので、それで書き直す
// （タスクのチェック・デイリーボーナス・ゲームで使ったときに、すぐ変わる）。
import { getCoinBalance } from './store.js';

function render() {
  const el = document.getElementById('head-coin');
  if (!el) return;
  try {
    el.textContent = getCoinBalance().toLocaleString('ja-JP');
  } catch (err) {
    console.error(err);
  }
}

document.addEventListener('hq-saved', render);
// ほかのタブ（いきものゲームから戻ったときなど）で変わった分も拾う。
window.addEventListener('pageshow', render);
document.addEventListener('visibilitychange', () => { if (!document.hidden) render(); });
render();
