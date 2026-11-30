// Notícias para a tela /noticias: manchetes recentes do Google Notícias (RSS) por tema/palavra-chave.
// Cada tela mostra até 4 temas (quadrantes), cada um com as suas palavras-chave.

export const MAX_TEMAS = 4;
export const MAX_ITENS = 8;
const MAX_TEMA = 60;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

// Lê os temas do pedido: ?t=varejo&t=materiais elétricos (até 4, sem repetir, até 60 caracteres cada).
export function lerTemas(valores) {
  const temas = [];
  for (const v of valores || []) {
    const t = String(v || '')
      .replace(/[\u0000-\u001f<>]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, MAX_TEMA);
    if (t && !temas.some((x) => x.toLowerCase() === t.toLowerCase())) temas.push(t);
    if (temas.length >= MAX_TEMAS) break;
  }
  return temas;
}

function decodificar(texto) {
  return texto
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function conteudo(bloco, nome) {
  const m = bloco.match(new RegExp('<' + nome + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + nome + '>'));
  if (!m) return '';
  const cru = m[1].trim().replace(/^<!\[CDATA\[([\s\S]*?)\]\]>$/, '$1');
  return decodificar(cru).replace(/\s+/g, ' ').trim();
}

// Extrai as manchetes do RSS: [{ titulo, fonte, em }] da mais nova para a mais antiga.
export function lerRss(xml) {
  const vistos = new Set();
  const itens = [];
  for (const bloco of String(xml || '').match(/<item>[\s\S]*?<\/item>/g) || []) {
    let titulo = conteudo(bloco, 'title');
    let fonte = conteudo(bloco, 'source') || conteudo(bloco, 'News:Source');
    if (!titulo) continue;
    if (fonte && titulo.endsWith(' - ' + fonte)) {
      titulo = titulo.slice(0, -(fonte.length + 3));
    } else if (!fonte) {
      const i = titulo.lastIndexOf(' - ');
      if (i > 0) {
        fonte = titulo.slice(i + 3);
        titulo = titulo.slice(0, i);
      }
    }
    const chave = titulo.toLowerCase();
    if (vistos.has(chave)) continue;
    vistos.add(chave);
    const ms = Date.parse(conteudo(bloco, 'pubDate'));
    itens.push({ titulo, fonte, em: isFinite(ms) ? new Date(ms).toISOString() : null });
  }
  itens.sort((a, b) => (Date.parse(b.em) || 0) - (Date.parse(a.em) || 0));
  return itens.slice(0, MAX_ITENS);
}

async function baixar(url, buscar) {
  const controle = new AbortController();
  const relogio = setTimeout(() => controle.abort(), 8000);
  try {
    const r = await buscar(url, { headers: { 'User-Agent': UA, Accept: 'application/rss+xml, text/xml, */*' }, signal: controle.signal });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const itens = lerRss(await r.text());
    if (!itens.length) throw new Error('sem manchetes');
    return itens;
  } finally {
    clearTimeout(relogio);
  }
}

// Google Notícias primeiro; se ele recusar o servidor, usa o Bing Notícias como reserva.
async function manchetes(tema, buscar) {
  const google = `https://news.google.com/rss/search?q=${encodeURIComponent(tema + ' when:7d')}&hl=pt-BR&gl=BR&ceid=BR:pt-419`;
  const bing = `https://www.bing.com/news/search?q=${encodeURIComponent(tema)}&format=rss&setlang=pt-BR&cc=BR&mkt=pt-BR`;
  const motivos = [];
  for (const [nome, url] of [['Google', google], ['Bing', bing]]) {
    try {
      return await baixar(url, buscar);
    } catch (e) {
      motivos.push(nome + ': ' + (e && e.message ? e.message : 'falhou'));
    }
  }
  throw new Error(motivos.join('; '));
}

// Falha só se nenhum tema puder ser lido; um tema com problema aparece vazio.
export async function obterNoticias(temas, buscar = fetch) {
  let algum = false;
  const motivos = [];
  const resultado = await Promise.all(
    temas.map(async (tema) => {
      try {
        const itens = await manchetes(tema, buscar);
        algum = true;
        return { tema, itens };
      } catch (e) {
        motivos.push(e.message);
        return { tema, itens: [] };
      }
    })
  );
  if (!algum) throw new Error(motivos[0] || 'sem notícias');
  return { atualizadoEm: new Date().toISOString(), temas: resultado };
}
