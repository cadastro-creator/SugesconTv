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

// Respostas simuladas do Open-Meteo (geocodificação e previsão).
export function buscarClimaFalso(falhar = false) {
  return async (url) => {
    if (falhar) throw new Error('rede');
    if (url.includes('geocoding-api.open-meteo.com')) {
      const nome = decodeURIComponent(new URL(url).searchParams.get('name'));
      if (/^inexistente/i.test(nome)) return new Response(JSON.stringify({ generationtime_ms: 0.1 }), { status: 200 });
      return new Response(JSON.stringify({ results: [{ name: nome, admin1: 'Paraná', latitude: -25.43, longitude: -49.27 }] }), { status: 200 });
    }
    return new Response(
      JSON.stringify({
        current: { temperature_2m: 22.6, apparent_temperature: 23.4, relative_humidity_2m: 68, weather_code: 2, wind_speed_10m: 11.2 },
        daily: {
          time: ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03'],
          weather_code: [2, 63, 95, 0],
          temperature_2m_max: [26.4, 24.1, 22.8, 27.9],
          temperature_2m_min: [16.2, 15.8, 16.9, 15.1],
          precipitation_probability_max: [20, 80, 90, 5]
        }
      }),
      { status: 200 }
    );
  };
}

// Despacha cada endereço para a fonte simulada certa.
export function buscarTudoFalso(cotacoes) {
  const noticias = buscarNoticiasFalso();
  const clima = buscarClimaFalso();
  return (url, op) => {
    const u = String(url);
    if (u.includes('news.google.com') || u.includes('bing.com')) return noticias(u, op);
    if (u.includes('open-meteo.com')) return clima(u, op);
    return cotacoes(u, op);
  };
}
