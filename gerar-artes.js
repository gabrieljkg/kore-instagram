// Gera as artes (posts/<id>.jpg, 1080x1350) e a versão vertical para Story/Reels
// (posts/stories/<id>.jpg, 1080x1920) a partir do conteudo.json usando o Chrome.
// Uso:  node gerar-artes.js            -> gera todas
//       node gerar-artes.js 03-caderno -> gera só uma
//       node gerar-artes.js --stories  -> gera só as versões de Story (todas ou, com id, uma)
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
const SO_STORIES = process.argv.includes("--stories");          // node gerar-artes.js --stories -> só as versões de Story
const so = process.argv.slice(2).find(a => !a.startsWith("--"));
const modelo = pathToFileURL(path.join(raiz, 'modelo', 'post.html')).href;
fs.mkdirSync(path.join(raiz, 'posts'), { recursive: true });

const modeloStory = pathToFileURL(path.join(raiz, 'modelo', 'story.html')).href;
fs.mkdirSync(path.join(raiz, 'posts', 'stories'), { recursive: true });

function print(urlBase, dados, saida, largura, altura) {
  execFileSync(CHROME, [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=1',
    '--allow-file-access-from-files', '--virtual-time-budget=2000',
    '--run-all-compositor-stages-before-draw',   // sem isso o Chrome às vezes corta o rodapé da imagem
    `--window-size=${largura},${altura}`, `--screenshot=${saida}`, urlBase + '#' + encodeURIComponent(JSON.stringify(dados)),
  ], { stdio: 'ignore' });
  console.log('ok', path.relative(raiz, saida));
}

function gerar(arte, nome) {
  print(modelo, arte, path.join(raiz, 'posts', `${nome}.jpg`), 1080, 1350);
}

// Versão vertical 9:16 para Story/Reels -> posts/stories/<id>.jpg (usa o 1º slide do carrossel)
function gerarStory(p) {
  const img = Array.isArray(p.carrossel) ? `${p.id}-1.jpg` : `${p.id}.jpg`;
  const aviso = p.story || (Array.isArray(p.carrossel) ? 'Arraste no feed' : 'Dica do dia');
  print(modeloStory, { img, aviso }, path.join(raiz, 'posts', 'stories', `${p.id}.jpg`), 1080, 1920);
}

for (const p of posts) {
  if (so && p.id !== so) continue;
  if (SO_STORIES) { gerarStory(p); continue; }
  if (Array.isArray(p.carrossel)) {
    // Carrossel: um arquivo por slide -> posts/<id>-1.jpg, <id>-2.jpg ...
    p.carrossel.forEach((arte, i) =>
      gerar({ ...arte, pagina: `${i + 1}/${p.carrossel.length}` }, `${p.id}-${i + 1}`));
  } else {
    gerar(p.arte, p.id);
  }
  gerarStory(p);
}
