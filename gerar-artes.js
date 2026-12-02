// Gera as artes (posts/<id>.png, 1080x1350) a partir do conteudo.json usando o Chrome.
// Uso:  node gerar-artes.js            -> gera todas
//       node gerar-artes.js 03-caderno -> gera só uma
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { pathToFileURL } = require('url');

const CHROME = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
].find(f => fs.existsSync(f));
if (!CHROME) { console.error('Chrome não encontrado.'); process.exit(1); }

const raiz = __dirname;
const { posts } = JSON.parse(fs.readFileSync(path.join(raiz, 'conteudo.json'), 'utf8'));
const so = process.argv[2];
const modelo = pathToFileURL(path.join(raiz, 'modelo', 'post.html')).href;
fs.mkdirSync(path.join(raiz, 'posts'), { recursive: true });

function gerar(arte, nome) {
  const saida = path.join(raiz, 'posts', `${nome}.jpg`);
  const url = modelo + '#' + encodeURIComponent(JSON.stringify(arte));
  execFileSync(CHROME, [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=1',
    '--allow-file-access-from-files', '--virtual-time-budget=2000',
    '--window-size=1080,1350', `--screenshot=${saida}`, url,
  ], { stdio: 'ignore' });
  console.log('ok', path.relative(raiz, saida));
}

for (const p of posts) {
  if (so && p.id !== so) continue;
  if (Array.isArray(p.carrossel)) {
    // Carrossel: um arquivo por slide -> posts/<id>-1.jpg, <id>-2.jpg ...
    p.carrossel.forEach((arte, i) =>
      gerar({ ...arte, pagina: `${i + 1}/${p.carrossel.length}` }, `${p.id}-${i + 1}`));
  } else {
    gerar(p.arte, p.id);
  }
}
