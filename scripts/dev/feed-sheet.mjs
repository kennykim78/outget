// 피드 사진 눈 확인판(운영자 개발 도구). 사이트에 보이는 행의 사진을 번호와 함께 HTML 한 장에 모은다(브라우저로 연다).
//   제목 규칙은 사진 속 글자(전화번호·메신저)를 못 읽는다 — 12/25 실서비스에서 WhatsApp 번호가 찍힌 사진이 나왔다.
//   사용: node scripts/dev/feed-sheet.mjs [피드=_workspace/feed-trial/aliexpress.clean.json] [--all]
//   기본은 저장소 피드에 없던 새 행만, --all 은 전부. 출력은 _workspace/feed-trial/ 안에만 쓴다(커밋·배포 0).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { rowKey } from './feed-diff.mjs';

/** 같은 품목·사진은 한 칸으로 묶고, 그 칸에 해당하는 행 키를 모두 남긴다(뺄 때 그대로 feed-drops.json 에 넣는다). */
export function sheetCells(rows, known = new Set()) {
  const cells = new Map();
  for (const r of rows) {
    const key = rowKey(r);
    if (known.has(key)) continue;
    const id = key.slice(key.indexOf('|') + 1);
    if (!cells.has(id)) cells.set(id, { item: r.supplyItemId, imageUrl: String(r.imageUrl), title: String(r.title), keys: [] });
    cells.get(id).keys.push(key);
  }
  return [...cells.values()].sort((a, b) => (a.item < b.item ? -1 : a.item > b.item ? 1 : 0));
}

const esc = (s) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

async function main(args) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
  const read = (f) => JSON.parse(readFileSync(resolve(root, f), 'utf8'));
  const file = args.find((a) => !a.startsWith('--')) ?? '_workspace/feed-trial/aliexpress.clean.json';
  const { isOffItemTitle } = await import(pathToFileURL(join(root, 'server', 'src', 'engine', 'feed-item-words.ts')).href);
  const noProducts = new Set(read('server/seed/animal-types.json').filter((a) => a.reviewStatus === 'GENERAL_INFO').map((a) => a.id));
  const shown = read(file).rows.filter((r) => !noProducts.has(r.animalTypeId) && !isOffItemTitle(r.supplyItemId, String(r.title), r.animalTypeId));
  const known = args.includes('--all') ? new Set() : new Set(read('server/product-feed/aliexpress.json').rows.map(rowKey));
  const cells = sheetCells(shown, known);
  cells.forEach((c, i) => console.log(`#${i} ${c.title.replace(/\s+/g, ' ').slice(0, 90)}\n   ${c.keys.join('\n   ')}`));
  if (cells.length === 0) return console.log('No photos to check.');
  const outDir = join(root, '_workspace', 'feed-trial');
  mkdirSync(outDir, { recursive: true });
  const html = cells.map((c, i) => `<div><img src="${esc(c.imageUrl)}" alt=""><br>#${i} ${esc(c.item)}</div>`).join('\n');
  const path = join(outDir, 'sheet.html');
  writeFileSync(path, `<!doctype html><meta charset="utf-8"><title>feed photos</title><style>body{margin:0;font:12px sans-serif;display:grid;grid-template-columns:repeat(6,200px)}div{height:216px;border:1px solid #999;overflow:hidden}img{width:196px;height:196px;object-fit:contain}</style>\n${html}\n`);
  console.log(`${cells.length} photos: ${pathToFileURL(path).href}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await main(process.argv.slice(2));
