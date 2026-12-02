// Renova o token EAA... da Meta (Facebook Graph API, login unificado). Imprime o token novo na saída.
// O workflow roda isto 1x por semana e grava o resultado no Secret IG_TOKEN.
//
// Variáveis de ambiente:
//   IG_TOKEN        (obrigatória) token EAA... atual
//   META_APP_ID     (obrigatória p/ renovar) ID do app em developers.facebook.com
//   META_APP_SECRET (obrigatória p/ renovar) Chave secreta do app (Configurações do app -> Básico)
//
// Token de usuário de longa duração vale ~60 dias e é trocado por um novo (fb_exchange_token).
// Token de Página gerado a partir de um token de longa duração não vence: nesse caso o
// mesmo token é devolvido sem mudanças. O mesmo vale para token de Usuário do Sistema
// (Gerenciador de Negócios) com validade "Nunca", e quando META_APP_ID/SECRET não existem.
const API = 'https://graph.facebook.com/v23.0';
const token = (process.env.IG_TOKEN || '').trim();
const appId = (process.env.META_APP_ID || '').trim();
const appSecret = (process.env.META_APP_SECRET || '').trim();

function falhar(msg) { console.error(msg); process.exit(1); }

async function get(caminho, params) {
  const r = await fetch(`${API}${caminho}?${new URLSearchParams(params)}`);
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(JSON.stringify(j.error || j));
  return j;
}

(async () => {
  if (!token) falhar('IG_TOKEN não definido');
  if (/^IG/.test(token)) falhar('IG_TOKEN começa com "IG" (token antigo). Gere um token EAA... pelo login do Facebook.');

  // Descobre se o token vence (expires_at = 0 -> não vence).
  let info = null;
  try {
    const chave = appId && appSecret ? `${appId}|${appSecret}` : token;
    info = (await get('/debug_token', { input_token: token, access_token: chave })).data;
  } catch (e) { console.error('Aviso: não foi possível consultar o token (debug_token):', e.message); }

  if (info && info.is_valid === false) falhar('Token inválido ou vencido: gere outro em developers.facebook.com.');
  if (info && info.expires_at === 0) {
    console.error(`Token do tipo ${info.type || '?'} não vence. Nada a renovar.`);
    process.stdout.write(token);
    return;
  }

  if (!appId || !appSecret) {
    // Sem as chaves do app não dá para renovar (nem confirmar a validade). Isso é normal com
    // token de Usuário do Sistema que "nunca expira": mantém o token atual, sem falhar.
    console.error('Aviso: META_APP_ID/META_APP_SECRET não configurados. Token mantido sem renovar.\n' +
      '  Se for token de Usuário do Sistema com validade "Nunca", está tudo certo.\n' +
      '  Se for token de usuário de 60 dias, configure esses secrets para renovar sozinho.');
    process.stdout.write(token);
    return;
  }

  try {
    const j = await get('/oauth/access_token', {
      grant_type: 'fb_exchange_token',
      client_id: appId,
      client_secret: appSecret,
      fb_exchange_token: token,
    });
    if (!j.access_token) throw new Error(JSON.stringify(j));
    const dias = j.expires_in ? `Vale por mais ${Math.round(j.expires_in / 86400)} dias.` : 'Validade não informada.';
    console.error(`Token renovado. ${dias}`);
    process.stdout.write(j.access_token);
  } catch (e) {
    falhar('Falha ao renovar: ' + e.message);
  }
})();
