import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tileColor, TILE_COLORS } from '../docs/js/lib/tile.js';

test('アイコンの枠の色は、同じタスクなら いつも同じで、表の中の色', () => {
  assert.equal(tileColor('task-1'), tileColor('task-1'));
  for (const k of ['a', 'task-1', 'ふろそうじ', '', undefined]) assert.ok(TILE_COLORS.includes(tileColor(k)));
});
