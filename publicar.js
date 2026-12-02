// Publica o PRÓXIMO post da fila (conteudo.json) no Instagram pela API oficial da Meta.
// Roda no GitHub Actions 2x por dia (ver .github/workflows/instagram.yml).
//
// Variáveis de ambiente:
//   IG_TOKEN     (obrigatória) token de acesso do Instagram (fica nos Secrets do GitHub)
//   IMG_BASE_URL (opcional)    endereço público da pasta posts/. No GitHub Actions é montado sozinho.
//
// Uso:  node publicar.js          -> publica o próximo post
//       node publicar.js --teste  -> só mostra qual seria o próximo, confere a imagem e o token, NÃO publica
//       node publicar.js --id 05-operadores -> publica um post específico
const fs = require('fs');
const path = require('path');

const API = 'https://graph.instagram.com/v23.0';
const raiz = __dirname;
const ARQ_PUBLICADOS = path.join(raiz, 'publicados.json');
const args = process.argv.slice(2);
const TESTE = args.includes('--teste');
const ID_FORCADO = args.includes('--id') ? args[args.indexOf('--id') + 1] : null;

const token = process.env.IG_TOKEN;
const baseImg = (process.env.IMG_BASE_URL ||
  (process.env.GITHUB_REPOSITORY
    ? `https://raw.githubusercontent.com/${process.env.GITHUB_REPOSITORY}/${process.env.GITHUB_REF_NAME || 'main'}/posts`
    : '')).replace(/\/$/, '');

function falhar(msg) { console.error('ERRO: ' + msg); process.exit(1); }

async function api(metodo, caminho, params = {}) {
  const url = new URL(API + caminho);
  const corpo = new URLSearchParams({ ...params, access_token: token });
  const resp = metodo === 'GET'
    ? await fetch(url + '?' + corpo)
    : await fetch(url, { method: 'POST', body: corpo });
  const json = await resp.json().catch(() => ({}));
  if (!resp.ok || json.error) {
    const e = json.error || {};
    throw new Error(`${metodo} ${caminho} -> HTTP ${resp.status}: ${e.message || JSON.stringify(json)} (code ${e.code ?? '-'})`);
  }
  return json;
}

const esperar = ms => new Promise(r => setTimeout(r, ms));

function escolherPost(conteudo, publicados) {
  if (ID_FORCADO) {
    const p = conteudo.posts.find(x => x.id === ID_FORCADO);
    if (!p) falhar(`post "${ID_FORCADO}" não existe no conteudo.json`);
    return p;
  }
  const jaFoi = new Set(publicados.map(x => x.id));
  const novo = conteudo.posts.find(p => !jaFoi.has(p.id));
  if (novo) return novo;
  if (!conteudo.repetirQuandoAcabar) return null;
  // Todos já foram: repete o que foi publicado há mais tempo.
  const ultimaVez = id => Math.max(...publicados.filter(x => x.id === id).map(x => Date.parse(x.quando)));
  return [...conteudo.posts].sort((a, b) => ultimaVez(a.id) - ultimaVez(b.id))[0];
}

(async () => {
  if (!token) falhar('variável IG_TOKEN não definida.');
  if (!baseImg) falhar('defina IMG_BASE_URL (endereço público da pasta posts).');

  const conteudo = JSON.parse(fs.readFileSync(path.join(raiz, 'conteudo.json'), 'utf8'));
  const publicados = fs.existsSync(ARQ_PUBLICADOS) ? JSON.parse(fs.readFileSync(ARQ_PUBLICADOS, 'utf8')) : [];

  const post = escolherPost(conteudo, publicados);
  if (!post) { console.log('A fila acabou e repetirQuandoAcabar=false. Nada a publicar.'); return; }

  const imagem = `${baseImg}/${post.id}.jpg`;
  const legenda = `${post.legenda}\n\n${conteudo.hashtags || ''}`.trim();
  if (legenda.length > 2200) falhar(`legenda do post ${post.id} passa de 2200 caracteres.`);

  // Confere se a imagem está acessível na internet (a Meta precisa baixar ela)
  const head = await fetch(imagem, { method: 'HEAD' });
  if (!head.ok) falhar(`imagem não encontrada no endereço público: ${imagem} (HTTP ${head.status})`);

  const eu = await api('GET', '/me', { fields: 'user_id,username' });
  console.log(`Conta: @${eu.username} | Post: ${post.id}\nImagem: ${imagem}`);

  if (TESTE) { console.log('\n--- MODO TESTE (nada publicado) ---\n' + legenda); return; }

  // 1) cria o "container" da mídia
  const { id: container } = await api('POST', `/${eu.user_id}/media`, { image_url: imagem, caption: legenda });
  // 2) espera a Meta processar a imagem
  for (let i = 0; i < 20; i++) {
    const { status_code } = await api('GET', `/${container}`, { fields: 'status_code' });
    if (status_code === 'FINISHED') break;
    if (status_code === 'ERROR' || status_code === 'EXPIRED') falhar(`processamento da mídia: ${status_code}`);
    await esperar(3000);
  }
  // 3) publica
  const { id: midia } = await api('POST', `/${eu.user_id}/media_publish`, { creation_id: container });
  const { permalink } = await api('GET', `/${midia}`, { fields: 'permalink' }).catch(() => ({}));

  publicados.push({ id: post.id, quando: new Date().toISOString(), midia, link: permalink || null });
  fs.writeFileSync(ARQ_PUBLICADOS, JSON.stringify(publicados, null, 2) + '\n');
  console.log(`PUBLICADO: ${permalink || midia}`);
})().catch(e => falhar(e.message));
