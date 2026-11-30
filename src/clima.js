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

// Em duas chamadas leves (dias com o de ontem; horas das próximas 48 h): o Open-Meteo gratuito recusa chamadas pesadas.
export async function obterClima(cidade, buscar = fetch, agora = Date.now()) {
  const geo = await pegar(
    `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(cidade)}&count=1&language=pt&countryCode=BR&format=json`,
    buscar
  );
  const local = geo && geo.results && geo.results[0];
  if (!local) throw new Error('cidade não encontrada');
  const base = `https://api.open-meteo.com/v1/forecast?latitude=${local.latitude}&longitude=${local.longitude}&timezone=auto`;
  const horaVars = 'temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,is_day,pressure_msl,wind_speed_10m,dew_point_2m,visibility,uv_index,precipitation_probability';
  const diaVars = 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset';
  const [pd, ph] = await Promise.all([
    pegar(`${base}&past_days=1&forecast_days=6&daily=${diaVars}`, buscar),
    pegar(`${base}&forecast_days=2&hourly=${horaVars}`, buscar)
  ]);
  if (!pd || !pd.daily || !pd.daily.time || !ph || !ph.hourly || !ph.hourly.time) throw new Error('sem dados');
  const d = pd.daily;
  const h = ph.hourly;
  // Hora local da cidade (o Open-Meteo devolve as horas já no fuso dela).
  const local_ = new Date(agora + (ph.utc_offset_seconds || 0) * 1000).toISOString();
  const i = Math.max(0, h.time.indexOf(local_.slice(0, 13) + ':00'));
  const hoje = h.time[i].slice(0, 10);
  const noite = (k) => h.is_day && h.is_day[k] === 0;
  const dias = d.time.map((data, k) => ({
    data,
    codigo: d.weather_code[k],
    texto: textoTempo(d.weather_code[k]),
    min: arred(d.temperature_2m_min[k]),
    max: arred(d.temperature_2m_max[k]),
    chuva: arred(d.precipitation_probability_max && d.precipitation_probability_max[k])
  }));
  const horas = [];
  for (let k = i; k < h.time.length && horas.length < 12; k += 2) {
    horas.push({
      hora: h.time[k].slice(11, 13),
      temp: arred(h.temperature_2m[k]),
      chuva: arred(h.precipitation_probability && h.precipitation_probability[k]),
      codigo: h.weather_code[k],
      noite: noite(k)
    });
  }
  const iHoje = d.time.indexOf(hoje);
  const hm = (v) => (typeof v === 'string' && v.length >= 16 ? v.slice(11, 16) : null);
  const sol = iHoje >= 0 && d.sunrise && d.sunset ? { nascer: hm(d.sunrise[iHoje]), por: hm(d.sunset[iHoje]) } : null;
  const km = typeof h.visibility[i] === 'number' ? Math.round(h.visibility[i] / 1000) : null;
  return {
    atualizadoEm: new Date(agora).toISOString(),
    cidade: local.name + (local.admin1 && local.admin1 !== local.name ? ' - ' + local.admin1 : ''),
    hoje,
    agora: {
      temp: arred(h.temperature_2m[i]),
      sensacao: arred(h.apparent_temperature[i]),
      umidade: arred(h.relative_humidity_2m[i]),
      vento: arred(h.wind_speed_10m[i]),
      pressao: arred(h.pressure_msl[i]),
      visibilidadeKm: km,
      uv: arred(h.uv_index[i]),
      orvalho: arred(h.dew_point_2m[i]),
      codigo: h.weather_code[i],
      noite: noite(i),
      texto: textoTempo(h.weather_code[i])
    },
    dias,
    horas,
    sol
  };
}
