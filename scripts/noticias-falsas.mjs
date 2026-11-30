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

// Respostas simuladas do Open-Meteo (geocodificação e previsão), com datas relativas a "agora" (fuso -03:00).
const iso = (ms) => new Date(ms - 3 * 3600000).toISOString();
export function buscarClimaFalso(falhar = false, agora = Date.now, metar = []) {
  return async (url) => {
    if (falhar) throw new Error('rede');
    if (url.includes('aviationweather.gov')) {
      const lista = typeof metar === 'function' ? metar(agora()) : metar;
      return new Response(JSON.stringify(lista), { status: 200 });
    }
    if (url.includes('geocoding-api.open-meteo.com')) {
      const nome = decodeURIComponent(new URL(url).searchParams.get('name'));
      if (/^inexistente/i.test(nome)) return new Response(JSON.stringify({ generationtime_ms: 0.1 }), { status: 200 });
      return new Response(JSON.stringify({ results: [{ name: nome, admin1: 'Paraná', latitude: -25.43, longitude: -49.27 }] }), { status: 200 });
    }
    const hoje = iso(agora()).slice(0, 10);
    const dia0 = Date.parse(hoje + 'T12:00:00Z');
    if (url.includes('daily=')) {
      return new Response(
        JSON.stringify({
          utc_offset_seconds: -10800,
          daily: {
            time: [-1, 0, 1, 2, 3, 4, 5].map((k) => iso(dia0 + k * 86400000 + 3 * 3600000).slice(0, 10)),
            weather_code: [53, 2, 63, 95, 0, 3, 51],
            temperature_2m_max: [20.2, 26.4, 24.1, 22.8, 27.9, 25, 24],
            temperature_2m_min: [15.1, 16.2, 15.8, 16.9, 15.1, 14, 14.4],
            precipitation_probability_max: [77, 20, 80, 90, 5, 10, 22],
            sunrise: [-1, 0, 1, 2, 3, 4, 5].map((k) => iso(dia0 + k * 86400000 + 3 * 3600000).slice(0, 10) + 'T05:27'),
            sunset: [-1, 0, 1, 2, 3, 4, 5].map((k) => iso(dia0 + k * 86400000 + 3 * 3600000).slice(0, 10) + 'T18:44')
          }
        }),
        { status: 200 }
      );
    }
    const inicio = Date.parse(hoje + 'T03:00:00Z'); // 00:00 locais
    const horas = Array.from({ length: 48 }, (_, k) => inicio + k * 3600000);
    const por = (f) => horas.map((_, k) => f(k % 24, k));
    return new Response(
      JSON.stringify({
        utc_offset_seconds: -10800,
        hourly: {
          time: horas.map((ms) => iso(ms).slice(0, 13) + ':00'),
          temperature_2m: por((h) => 18 + Math.sin(((h - 9) / 24) * 2 * Math.PI) * 6),
          apparent_temperature: por((h) => 19 + Math.sin(((h - 9) / 24) * 2 * Math.PI) * 6),
          relative_humidity_2m: por(() => 68),
          weather_code: por((h) => (h < 6 || h >= 19 ? 3 : h < 12 ? 2 : 95)),
          is_day: por((h) => (h >= 6 && h < 19 ? 1 : 0)),
          pressure_msl: por(() => 1015.4),
          wind_speed_10m: por(() => 11.2),
          dew_point_2m: por(() => 14.6),
          visibility: por(() => 10000),
          uv_index: por((h) => (h > 8 && h < 17 ? 8.4 : 0)),
          precipitation_probability: por((h) => (h >= 12 && h < 19 ? 80 : 10))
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
