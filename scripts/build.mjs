// Összerakja a public/index.html-t: a felület fő szkriptje egy blokkban fut, ezért a sablonok és az
// élő mód kódja ugyanabba a blokkba kerül (különálló <script> nem látná a blokk változóit).
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
const html = readFileSync('src/index.html', 'utf8');
const inject = readFileSync('src/templates.js', 'utf8') + '\n' + readFileSync('src/live.js', 'utf8');
const end = html.lastIndexOf('}\n</script>');
if (end < 0) throw new Error('Nem található a fő szkript blokkjának vége.');
mkdirSync('public', { recursive: true });
writeFileSync('public/index.html', html.slice(0, end) + '\n/* ---- élő mód (src/templates.js, src/live.js) ---- */\n' + inject + '\n' + html.slice(end));
console.log('public/index.html kész');
