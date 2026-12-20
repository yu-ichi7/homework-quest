// 「いきもの」タブ。コインを ほしに かえて、いきものゲームへ おくる。
// 送る ところ(コインを へらす・あいことばを 作る)は store.js の sendToIkimono。ここは 画面だけ。
// おくったら いきものゲームへ 飛ばずに、あいことばを 見せて コピーして もらう
// (リンクで ひらくと、ホームの アイコンとは べつの きろくの ない 画面に なる ことが あるため)。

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

// クリップボードに 書く。つかえない ときは 選んだ 文字を コピーする 古い やりかたで。
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove();
    return ok;
  }
}

// ボタンの 字を しばらく「コピーした！」に かえる。
async function copyWithFeedback(btn, text) {
  const label = btn.dataset.label || btn.textContent;
  btn.dataset.label = label;
  const ok = await copyText(text);
  btn.textContent = ok ? '✅ コピーした！' : 'コピーできなかったよ';
  setTimeout(() => { btn.textContent = label; }, 2000);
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
    const code = document.createElement('div');
    code.className = 'sub ikimono-row-code';
    code.textContent = s.code;
    meta.append(name, sub, code);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn small secondary';
    btn.textContent = 'コピー';
    btn.style.flex = 'none';
    btn.onclick = () => copyWithFeedback(btn, s.code);
    row.append(meta, btn);
    list.appendChild(row);
  }
}

function handleSend() {
  const msg = document.getElementById('ikimono-msg');
  msg.textContent = '';
  if (!confirm(`コイン ${amount}まいを ほし ${amount}こに かえるよ。\nいいかな？`)) return;
  const res = sendToIkimono(amount);
  if (!res.ok) {
    msg.textContent = res.reason === 'not-enough' ? '🪙が たりないよ' : 'おくれない かずだよ';
    render();
    return;
  }
  render();
  document.getElementById('ikimono-ready-amount').textContent = res.gift.amount;
  document.getElementById('ikimono-code').textContent = res.code;
  const ready = document.getElementById('ikimono-ready');
  ready.hidden = false;
  ready.scrollIntoView({ behavior: 'smooth', block: 'center' });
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
  const copyBtn = document.getElementById('ikimono-copy-btn');
  copyBtn.onclick = () => copyWithFeedback(copyBtn, document.getElementById('ikimono-code').textContent);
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
