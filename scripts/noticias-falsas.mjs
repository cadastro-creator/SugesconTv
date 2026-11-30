// Respostas simuladas do Google Notícias (RSS), para testes sem internet.
const item = (titulo, fonte, data) =>
  `<item><title>${titulo} - ${fonte}</title><link>https://exemplo.com/x</link><pubDate>${data}</pubDate><source url="https://exemplo.com">${fonte}</source></item>`;

export function rssFalso(tema) {
  return `<?xml version="1.0"?><rss><channel><title>${tema}</title>
${item('Varejo cresce 3% em outubro &amp; surpreende', 'Portal Varejo', 'Mon, 24 Nov 2025 10:00:00 GMT')}
${item('Varejo cresce 3% em outubro &amp; surpreende', 'Outro Portal', 'Mon, 24 Nov 2025 11:00:00 GMT')}
${item('Preço do cobre sobe', 'Jornal da Energia', 'Tue, 25 Nov 2025 09:00:00 GMT')}
<item><title><![CDATA[Disjuntores: demanda "aquece" - Setor Elétrico]]></title><pubDate>Wed, 26 Nov 2025 08:00:00 GMT</pubDate></item>
</channel></rss>`;
}

export function buscarNoticiasFalso(falhar = false) {
  return async (url) => {
    if (falhar) throw new Error('rede');
    const q = decodeURIComponent(new URL(url).searchParams.get('q'));
    return new Response(rssFalso(q), { status: 200 });
  };
}
