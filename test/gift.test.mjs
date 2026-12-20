import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SALT, SENT_KEEP, giftSum, makeGift, giftUrl, giftCode, openUrl, ikimonoBase,
} from '../docs/js/lib/gift.js';

test('合いことばと残す件数', () => {
  assert.equal(SALT, 'ikimono-otetsudai-2026');
  assert.equal(SENT_KEEP, 20);
});

// 生きものゲーム(ikimono-game/test/gift.test.mjs)と同じ値。ずれたら受け取れなくなる。
test('giftSum: 見本の値が生きものゲームと同じ', () => {
  assert.equal(giftSum(50, 'abcd1234'), '4cht9c');
  assert.equal(giftSum(1000, 'zz99aa00'), 'bldji8');
  assert.equal(giftSum(10, '00000000'), '21df3g');
});

test('giftSum: 6文字の 0-9a-z', () => {
  for (let i = 0; i < 50; i += 1) {
    const s = giftSum(10 + i * 10, makeGift(10).id);
    assert.match(s, /^[0-9a-z]{6}$/);
  }
});

test('makeGift: id は 8文字の 0-9a-z、金額と sum がつく', () => {
  const g = makeGift(50);
  assert.match(g.id, /^[0-9a-z]{8}$/);
  assert.equal(g.amount, 50);
  assert.equal(g.sum, giftSum(50, g.id));
});

test('makeGift: 乱数を渡すと決まった id になり、1回ごとに変わる', () => {
  const a = makeGift(10, () => 0);
  assert.equal(a.id, '00000000');
  assert.equal(a.sum, '21df3g');
  const b = makeGift(10, () => 0.999999);
  assert.match(b.id, /^[0-9a-z]{8}$/);
  assert.notEqual(a.id, b.id);
  assert.notEqual(makeGift(10).id, makeGift(10).id);
});

test('giftUrl: base#gift=金額-id-sum', () => {
  const url = giftUrl('https://ikimono-game.netlify.app/', { id: 'abcd1234', amount: 50, sum: '4cht9c' });
  assert.equal(url, 'https://ikimono-game.netlify.app/#gift=50-abcd1234-4cht9c');
});

test('ikimonoBase: 手元では localhost:5200、ほかは公開先', () => {
  assert.equal(ikimonoBase('localhost'), 'http://localhost:5200/');
  assert.equal(ikimonoBase('127.0.0.1'), 'http://localhost:5200/');
  assert.equal(ikimonoBase('yu-ichi7.github.io'), 'https://ikimono-game.netlify.app/');
  assert.equal(ikimonoBase(''), 'https://ikimono-game.netlify.app/');
});

test('giftCode: 金額-id-sum(いきものゲームの findGiftCode が 読む 形)', () => {
  assert.equal(giftCode({ id: 'abcd1234', amount: 50, sum: '4cht9c' }), '50-abcd1234-4cht9c');
});

test('openUrl: おくらずに ひらく リンクは #from=otetsudai', () => {
  assert.equal(openUrl('https://ikimono-game.netlify.app/'), 'https://ikimono-game.netlify.app/#from=otetsudai');
});
