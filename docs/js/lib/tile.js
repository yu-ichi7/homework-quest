// タスクのアイコンの枠の色（見た目 B で使う）。同じタスクは いつも同じ色になるよう、id から決める。
export const TILE_COLORS = ['#bfdbfe', '#fed7aa', '#a5f3fc', '#bbf7d0', '#fbcfe8', '#ddd6fe', '#fde68a'];

export function tileColor(key) {
  const text = String(key ?? '');
  let h = 0;
  for (let i = 0; i < text.length; i += 1) h = (h * 31 + text.charCodeAt(i)) >>> 0;
  return TILE_COLORS[h % TILE_COLORS.length];
}
