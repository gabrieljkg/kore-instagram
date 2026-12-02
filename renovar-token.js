// Renova o token do Instagram (ele vale 60 dias). Imprime o token novo na saída.
// O workflow roda isto 1x por semana e grava o resultado no Secret IG_TOKEN.
const token = process.env.IG_TOKEN;
if (!token) { console.error('IG_TOKEN não definido'); process.exit(1); }
(async () => {
  const url = `https://graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token&access_token=${encodeURIComponent(token)}`;
  const r = await fetch(url);
  const j = await r.json();
  if (!r.ok || !j.access_token) { console.error('Falha ao renovar:', JSON.stringify(j.error || j)); process.exit(1); }
  console.error(`Token renovado. Vale por mais ${Math.round(j.expires_in / 86400)} dias.`);
  process.stdout.write(j.access_token);
})();
