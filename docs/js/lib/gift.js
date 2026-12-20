// いきものゲームへ コインを ほしに かえて おくる「しるし」の 計算(純粋関数。DOM・localStorage には 触れない)。
// giftSum は 生きものゲーム(ikimono-game/app/js/game/gift.js)と 同じ 計算の 写し。
// ずれると 受け取れなくなるので、test/gift.test.mjs の 見本の 値を 両方で 同じに 保つ。

export const SALT = 'ikimono-otetsudai-2026';
export const SENT_KEEP = 20; // 「さいきん おくった もの」に 残す 件数

const ID_CHARS = '0123456789abcdefghijklmnopqrstuvwxyz';

// FNV-1a 32bit を 36進で 6けたに そろえる(足りなければ 前を 0 で うめ、多ければ 後ろ 6けた)。
export function giftSum(amount, id) {
  const text = `${amount}-${id}-${SALT}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  const s = h.toString(36);
  return s.length >= 6 ? s.slice(-6) : s.padStart(6, '0');
}

// 1回ぶんの しるし。id は 8文字(0-9a-z)で、1回ごとに ちがう。
export function makeGift(amount, rnd = Math.random) {
  let id = '';
  for (let i = 0; i < 8; i += 1) {
    id += ID_CHARS[Math.min(ID_CHARS.length - 1, Math.floor(rnd() * ID_CHARS.length))];
  }
  return { id, amount, sum: giftSum(amount, id) };
}

// あいことば(コピーして いきものゲームの「ほしを うけとる」に はりつける)。リンクの #gift= の あとと 同じ。
export function giftCode(gift) {
  return `${gift.amount}-${gift.id}-${gift.sum}`;
}

export function giftUrl(base, gift) {
  return `${base}#gift=${giftCode(gift)}`;
}

// おくらずに ひらく リンク。いきものゲームは これを 見て、きろくが ない ときに 案内を 出す。
export function openUrl(base) {
  return `${base}#from=otetsudai`;
}

// 手元(localhost)で 動かして いる ときは 手元の いきものゲームへ、ふだんは 公開先へ。
export function ikimonoBase(hostname) {
  if (hostname === 'localhost' || hostname === '127.0.0.1') return 'http://localhost:5200/';
  return 'https://ikimono-game.netlify.app/';
}
