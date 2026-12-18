// 「いきもの」タブ。コインを ほしに かえて、いきものゲームへ おくる。
// 送る ところ(コインを へらす・しるしを 作る)は store.js の sendToIkimono。ここは 画面だけ。

import { getIkimonoView, sendToIkimono } from './store.js';

let amount = 10;
let view = null;

// 今の コインで 送れる いちばん 大きい 数(10きざみ)。
function maxAmount() {
  const byCoins = Math.floor(view.coins / view.step) * view.step;
  return Math.min(view.max, byCoins);
}

function clampAmount() {
  const hi = maxAmount();
  amount = hi < view.min ? view.min : Math.max(view.min, Math.min(hi, amount));
}

function fmtDate(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function render() {
  view = getIkimonoView();
  clampAmount();
  const can = view.coins >= view.min;
  document.getElementById('ikimono-coin').textContent = view.coins;
  document.getElementById('ikimono-amount').textContent = amount;
  document.getElementById('ikimono-amount-star').textContent = amount;
  document.getElementById('ikimono-minus').disabled = !can || amount <= view.min;
  document.getElementById('ikimono-plus').disabled = !can || amount >= maxAmount();
  document.getElementById('ikimono-send-btn').disabled = !can;
  document.getElementById('ikimono-open-link').href = view.openUrl;
  if (!can) {
    document.getElementById('ikimono-msg').textContent = `コインが ${view.min}まい たまったら おくれるよ`;
  }

  const list = document.getElementById('ikimono-sent');
  list.innerHTML = '';
  if (view.sent.length === 0) {
    list.innerHTML = '<div class="empty">まだ おくって いないよ</div>';
    return;
  }
  for (const s of view.sent) {
    const row = document.createElement('div');
    row.className = 'task-row';
    const meta = document.createElement('div');
    meta.className = 'meta';
    const name = document.createElement('div');
    name.className = 'name';
    name.textContent = `⭐ ${s.amount}こ`;
    const sub = document.createElement('div');
    sub.className = 'sub';
    sub.textContent = `🪙 ${s.amount}まい ・ ${fmtDate(s.at)}`;
    meta.append(name, sub);
    const link = document.createElement('a');
    link.className = 'btn small secondary';
    link.href = s.url;
    link.textContent = 'もう いちど ひらく';
    link.style.textDecoration = 'none';
    link.style.flex = 'none';
    row.append(meta, link);
    list.appendChild(row);
  }
}

function handleSend() {
  const msg = document.getElementById('ikimono-msg');
  msg.textContent = '';
  if (!confirm(`コイン ${amount}まいを ほし ${amount}こに かえて、いきものゲームを ひらくよ。\nいいかな？`)) return;
  const res = sendToIkimono(amount);
  if (!res.ok) {
    msg.textContent = res.reason === 'not-enough' ? '🪙が たりないよ' : 'おくれない かずだよ';
    render();
    return;
  }
  location.assign(res.url);
}

function init() {
  document.getElementById('ikimono-minus').onclick = () => {
    amount -= view.step;
    render();
  };
  document.getElementById('ikimono-plus').onclick = () => {
    amount += view.step;
    render();
  };
  document.getElementById('ikimono-send-btn').onclick = handleSend;
  // タブを ひらく たびに、コインと 記録を 読みなおす。
  document.addEventListener('game-tab-changed', (e) => {
    if (e.detail.tab === 'ikimono') render();
  });
  render();
}

try {
  init();
} catch (err) {
  console.error(err);
}
