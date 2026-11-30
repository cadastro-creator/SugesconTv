// Clima para os quadrantes "clima: Cidade" da tela /noticias (Open-Meteo, gratuito e sem chave).

const MAX_CIDADE = 60;

export function lerCidade(texto) {
  return String(texto || '')
    .replace(/[\u0000-\u001f<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_CIDADE);
}

// Códigos WMO do Open-Meteo.
const TEXTOS = {
  0: 'Céu limpo', 1: 'Predomínio de sol', 2: 'Parcialmente nublado', 3: 'Nublado',
  45: 'Neblina', 48: 'Neblina', 51: 'Garoa fraca', 53: 'Garoa', 55: 'Garoa forte',
  56: 'Garoa gelada', 57: 'Garoa gelada', 61: 'Chuva fraca', 63: 'Chuva', 65: 'Chuva forte',
  66: 'Chuva gelada', 67: 'Chuva gelada', 71: 'Neve fraca', 73: 'Neve', 75: 'Neve forte', 77: 'Grãos de neve',
  80: 'Pancadas fracas', 81: 'Pancadas de chuva', 82: 'Pancadas fortes', 85: 'Pancadas de neve', 86: 'Pancadas de neve',
  95: 'Tempestade', 96: 'Tempestade com granizo', 99: 'Tempestade com granizo'
};
export const textoTempo = (codigo) => TEXTOS[codigo] || 'Tempo indefinido';

async function pegar(url, buscar) {
  const controle = new AbortController();
  const relogio = setTimeout(() => controle.abort(), 8000);
  try {
    const r = await buscar(url, { headers: { Accept: 'application/json' }, signal: controle.signal });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const j = await r.json();
    if (j && j.error) throw new Error(j.reason || 'erro');
    return j;
  } finally {
    clearTimeout(relogio);
  }
}

const arred = (v) => (typeof v === 'number' && isFinite(v) ? Math.round(v) : null);

export async function obterClima(cidade, buscar = fetch) {
  const geo = await pegar(
    `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(cidade)}&count=1&language=pt&countryCode=BR&format=json`,
    buscar
  );
  const local = geo && geo.results && geo.results[0];
  if (!local) throw new Error('cidade não encontrada');
  const campos = 'temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m';
  const dia = 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max';
  const p = await pegar(
    `https://api.open-meteo.com/v1/forecast?latitude=${local.latitude}&longitude=${local.longitude}&current=${campos}&daily=${dia}&timezone=auto&forecast_days=4`,
    buscar
  );
  if (!p || !p.current || !p.daily || !p.daily.time) throw new Error('sem dados');
  const d = p.daily;
  const dias = d.time.map((data, i) => ({
    data,
    texto: textoTempo(d.weather_code[i]),
    min: arred(d.temperature_2m_min[i]),
    max: arred(d.temperature_2m_max[i]),
    chuva: arred(d.precipitation_probability_max && d.precipitation_probability_max[i])
  }));
  return {
    atualizadoEm: new Date().toISOString(),
    cidade: local.name + (local.admin1 && local.admin1 !== local.name ? ' - ' + local.admin1 : ''),
    agora: {
      temp: arred(p.current.temperature_2m),
      sensacao: arred(p.current.apparent_temperature),
      umidade: arred(p.current.relative_humidity_2m),
      vento: arred(p.current.wind_speed_10m),
      texto: textoTempo(p.current.weather_code)
    },
    dias
  };
}
