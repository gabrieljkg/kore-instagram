// Publica o PRÓXIMO post da fila (conteudo.json) no Instagram pela API oficial da Meta
// (Facebook Graph API, login unificado — token que começa com EAA...).
// Roda no GitHub Actions 2x por dia (ver .github/workflows/instagram.yml).
//
// Variáveis de ambiente:
//   IG_TOKEN     (obrigatória) token EAA... da Meta (fica nos Secrets do GitHub).
//                Pode ser token de usuário ou de Página do Facebook.
//   IG_USER_ID   (opcional) id da conta do Instagram. Se não vier, é descoberto
//                sozinho pelo instagram_business_account vinculado ao token.
//   IG_USERNAME  (opcional) se o token tiver várias contas, escolhe por @usuario.
//   IMG_BASE_URL (opcional) endereço público da pasta posts/. No GitHub Actions é montado sozinho.
//
// Uso:  node publicar.js          -> publica o próximo post
//       node publicar.js --teste  -> só mostra qual seria o próximo, confere a(s) imagem(ns) e o token, NÃO publica
//       node publicar.js --id 05-operadores -> publica um post específico
//
// Carrossel: no conteudo.json, dê ao post  "imagens": ["05-a", "05-b", ...]  (2 a 10 arquivos
// da pasta posts/, com ou sem .jpg). Sem "imagens", publica a imagem única posts/<id>.jpg.
const fs = require('fs');
const path = require('path');

const API = 'https://graph.facebook.com/v23.0';
const raiz = __dirname;
const ARQ_PUBLICADOS = path.join(raiz, 'publicados.json');
const args = process.argv.slice(2);
const TESTE = args.includes('--teste');
const ID_FORCADO = args.includes('--id') ? args[args.indexOf('--id') + 1] : null;

const token = (process.env.IG_TOKEN || '').trim();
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
    const detalhe = e.error_user_msg ? ` — ${e.error_user_msg}` : '';
    throw new Error(`${metodo} ${caminho} -> HTTP ${resp.status}: ${e.message || JSON.stringify(json)}${detalhe} (code ${e.code ?? '-'})`);
  }
  return json;
}

const esperar = ms => new Promise(r => setTimeout(r, ms));

// Descobre a conta do Instagram (instagram_business_account) vinculada ao token.
// Funciona com token de usuário (procura nas Páginas dele) e com token de Página.
async function descobrirConta() {
  const CAMPOS_IG = 'instagram_business_account{id,username}';
  const desejado = (process.env.IG_USERNAME || '').replace(/^@/, '').toLowerCase();

  if (process.env.IG_USER_ID) {
    const c = await api('GET', `/${process.env.IG_USER_ID}`, { fields: 'id,username' });
    return { id: c.id, username: c.username, pagina: '-' };
  }

  const contas = [];
  let erroUsuario = null;
  try {
    // Token de usuário: lista as Páginas e o Instagram ligado a cada uma.
    let pagina = await api('GET', '/me/accounts', { fields: `id,name,${CAMPOS_IG}`, limit: '100' });
    for (;;) {
      for (const p of pagina.data || []) {
        if (p.instagram_business_account) contas.push({ ...p.instagram_business_account, pagina: p.name });
      }
      const prox = pagina.paging && pagina.paging.next;
      if (!prox) break;
      const r = await fetch(prox);
      pagina = await r.json();
      if (pagina.error) break;
    }
  } catch (e) { erroUsuario = e; }

  if (!contas.length) {
    // Token de Usuário do Sistema (Gerenciador de Negócios): as Páginas vêm em /me/assigned_pages.
    try {
      const { data = [] } = await api('GET', '/me/assigned_pages', { fields: 'id,name', limit: '100' });
      for (const p of data) {
        try {
          const pg = await api('GET', `/${p.id}`, { fields: `name,${CAMPOS_IG}` });
          if (pg.instagram_business_account) contas.push({ ...pg.instagram_business_account, pagina: pg.name || p.name });
        } catch (e) {
          erroUsuario = new Error(`a Página "${p.name}" está atribuída ao token, mas a Meta não deixou ler o Instagram dela. ` +
            `Gere o token com pages_read_engagement e pages_show_list. (${e.message})`);
        }
      }
    } catch (e) { if (!erroUsuario) erroUsuario = e; }
  }

  if (!contas.length) {
    // Token de Página: o próprio /me é a Página.
    try {
      const pg = await api('GET', '/me', { fields: `id,name,${CAMPOS_IG}` });
      if (pg.instagram_business_account) contas.push({ ...pg.instagram_business_account, pagina: pg.name });
    } catch (e) { if (!erroUsuario) erroUsuario = e; }
  }

  if (!contas.length) {
    falhar('nenhuma conta do Instagram (instagram_business_account) vinculada a este token.\n' +
      '  Confira: a conta do Instagram é Profissional e está ligada a uma Página do Facebook,\n' +
      '  e o token tem as permissões instagram_basic, instagram_content_publish,\n' +
      '  pages_show_list e pages_read_engagement.' +
      (erroUsuario ? `\n  Detalhe da Meta: ${erroUsuario.message}` : ''));
  }
  if (desejado) {
    const c = contas.find(x => (x.username || '').toLowerCase() === desejado);
    if (!c) falhar(`IG_USERNAME=@${desejado} não encontrado. Contas no token: ${contas.map(x => '@' + x.username).join(', ')}`);
    return c;
  }
  if (contas.length > 1) {
    console.warn(`AVISO: token tem ${contas.length} contas (${contas.map(x => '@' + x.username).join(', ')}); usando a primeira. Defina IG_USERNAME para escolher.`);
  }
  return contas[0];
}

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

function imagensDoPost(post) {
  const nomes = Array.isArray(post.imagens) && post.imagens.length ? post.imagens
    : Array.isArray(post.carrossel) ? post.carrossel.map((_, i) => `${post.id}-${i + 1}`)
    : [post.id];
  return nomes.map(n => `${baseImg}/${/\.(jpe?g|png)$/i.test(n) ? n : n + '.jpg'}`);
}

// Espera a Meta processar um container de mídia.
async function aguardarContainer(id) {
  for (let i = 0; i < 20; i++) {
    const { status_code } = await api('GET', `/${id}`, { fields: 'status_code' });
    if (status_code === 'FINISHED') return;
    if (status_code === 'ERROR' || status_code === 'EXPIRED') falhar(`processamento da mídia ${id}: ${status_code}`);
    await esperar(3000);
  }
  falhar(`a Meta não terminou de processar a mídia ${id} a tempo.`);
}

(async () => {
  if (!token) falhar('variável IG_TOKEN não definida.');
  if (/^IG/.test(token)) falhar('IG_TOKEN começa com "IG" (token antigo do Instagram Login). Gere um token EAA... pelo login do Facebook.');
  if (!baseImg) falhar('defina IMG_BASE_URL (endereço público da pasta posts).');

  const conteudo = JSON.parse(fs.readFileSync(path.join(raiz, 'conteudo.json'), 'utf8'));
  const publicados = fs.existsSync(ARQ_PUBLICADOS) ? JSON.parse(fs.readFileSync(ARQ_PUBLICADOS, 'utf8')) : [];

  const post = escolherPost(conteudo, publicados);
  if (!post) { console.log('A fila acabou e repetirQuandoAcabar=false. Nada a publicar.'); return; }

  const imagens = imagensDoPost(post);
  const carrossel = imagens.length > 1;
  if (imagens.length > 10) falhar(`post ${post.id} tem ${imagens.length} imagens; o carrossel aceita no máximo 10.`);
  // legenda do post + rodapé comum (WhatsApp/cidades) + hashtags
  const legenda = [post.legenda, conteudo.rodape, conteudo.hashtags].filter(Boolean).join('\n\n').trim();
  if (legenda.length > 2200) falhar(`legenda do post ${post.id} passa de 2200 caracteres.`);

  // Confere se as imagens estão acessíveis na internet (a Meta precisa baixar elas)
  for (const img of imagens) {
    const head = await fetch(img, { method: 'HEAD' });
    if (!head.ok) falhar(`imagem não encontrada no endereço público: ${img} (HTTP ${head.status})`);
  }

  const conta = await descobrirConta();
  console.log(`Conta: @${conta.username} (id ${conta.id}, página "${conta.pagina}") | Post: ${post.id}` +
    (carrossel ? ` | Carrossel com ${imagens.length} imagens` : ''));
  console.log((carrossel ? 'Imagens:\n  ' : 'Imagem: ') + imagens.join('\n  '));

  if (TESTE) { console.log('\n--- MODO TESTE (nada publicado) ---\n' + legenda); return; }

  // 1) cria o "container" da mídia (no carrossel: um por imagem + o container pai)
  let container;
  if (carrossel) {
    const filhos = [];
    for (const img of imagens) {
      const { id } = await api('POST', `/${conta.id}/media`, { image_url: img, is_carousel_item: 'true' });
      filhos.push(id);
    }
    for (const f of filhos) await aguardarContainer(f);
    ({ id: container } = await api('POST', `/${conta.id}/media`, { media_type: 'CAROUSEL', children: filhos.join(','), caption: legenda }));
  } else {
    ({ id: container } = await api('POST', `/${conta.id}/media`, { image_url: imagens[0], caption: legenda }));
  }
  // 2) espera a Meta processar
  await aguardarContainer(container);
  // 3) publica
  const { id: midia } = await api('POST', `/${conta.id}/media_publish`, { creation_id: container });
  const { permalink } = await api('GET', `/${midia}`, { fields: 'permalink' }).catch(() => ({}));

  publicados.push({ id: post.id, quando: new Date().toISOString(), midia, link: permalink || null });
  fs.writeFileSync(ARQ_PUBLICADOS, JSON.stringify(publicados, null, 2) + '\n');
  console.log(`PUBLICADO: ${permalink || midia}`);
})().catch(e => falhar(e.message));
