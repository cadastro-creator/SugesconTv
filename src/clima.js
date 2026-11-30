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

// ---------- Observação real (METAR de aeroporto) ----------
// O Open-Meteo é previsão de modelo; para o "clima atual" usamos, quando existe, a medição da estação
// de aeroporto mais próxima (aviationweather.gov, gratuito, atualizada a cada hora).

const RAIO_KM = 40;
const VALIDADE_MS = 2 * 3600000;

function distanciaKm(lat1, lon1, lat2, lon2) {
  const r = Math.PI / 180;
  const a = Math.sin(((lat2 - lat1) * r) / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(((lon2 - lon1) * r) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(a));
}

// Umidade relativa a partir da temperatura e do ponto de orvalho (fórmula de Magnus).
export function umidadeRelativa(t, td) {
  const f = (x) => Math.exp((17.625 * x) / (243.04 + x));
  return Math.max(0, Math.min(100, Math.round((100 * f(td)) / f(t))));
}

// Tempo presente do METAR (ex.: "-RA", "+TSRA", "VCSH BR") e nuvens -> código WMO usado nos ícones.
export function codigoMetar(wx, nuvens) {
  const t = String(wx || '').toUpperCase();
  const forte = /(^|\s)\+/.test(t);
  const fraco = /(^|\s)-/.test(t);
  const nivel = (fracoC, medioC, forteC) => (forte ? forteC : fraco ? fracoC : medioC);
  if (/TS/.test(t)) return /\+/.test(t) || /GR|GS/.test(t) ? 96 : 95;
  if (/SN/.test(t)) return nivel(71, 73, 75);
  if (/SHRA|(^|\s)[-+]?SH(\s|$)/.test(t)) return nivel(80, 81, 82);
  if (/RA/.test(t)) return nivel(61, 63, 65);
  if (/DZ/.test(t)) return nivel(51, 53, 55);
  if (/VCSH/.test(t)) return 80;
  if (/FG|BR/.test(t)) return 45;
  const coberturas = (nuvens || []).map((n) => n && n.cover);
  if (coberturas.some((c) => c === 'OVC' || c === 'BKN')) return 3;
  if (coberturas.includes('SCT')) return 2;
  if (coberturas.includes('FEW')) return 1;
  return 0;
}

async function observacao(lat, lon, buscar, agora) {
  const g = 0.45; // ~50 km
  const url = `https://aviationweather.gov/api/data/metar?bbox=${(lat - g).toFixed(2)},${(lon - g).toFixed(2)},${(lat + g).toFixed(2)},${(lon + g).toFixed(2)}&format=json`;
  const lista = await pegar(url, buscar);
  let melhor = null;
  for (const m of Array.isArray(lista) ? lista : []) {
    if (typeof m.temp !== 'number' || typeof m.lat !== 'number') continue;
    const quando = (m.obsTime || 0) * 1000;
    if (!quando || agora - quando > VALIDADE_MS) continue;
    const km = distanciaKm(lat, lon, m.lat, m.lon);
    if (km <= RAIO_KM && (!melhor || km < melhor.km)) melhor = { m, km, quando };
  }
  return melhor;
}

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
  const [pd, ph, obs] = await Promise.all([
    pegar(`${base}&past_days=1&forecast_days=6&daily=${diaVars}`, buscar),
    pegar(`${base}&forecast_days=2&hourly=${horaVars}`, buscar),
    observacao(local.latitude, local.longitude, buscar, agora).catch(() => null)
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
  const atual = {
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
    texto: textoTempo(h.weather_code[i]),
    fonte: 'previsao'
  };
  if (obs) {
    // Medição real da estação: substitui o que o modelo estimou para agora.
    const m = obs.m;
    const ajusteSensacao = typeof h.apparent_temperature[i] === 'number' && typeof h.temperature_2m[i] === 'number' ? h.apparent_temperature[i] - h.temperature_2m[i] : 0;
    atual.temp = arred(m.temp);
    atual.sensacao = arred(m.temp + ajusteSensacao);
    if (typeof m.dewp === 'number') {
      atual.orvalho = arred(m.dewp);
      atual.umidade = umidadeRelativa(m.temp, m.dewp);
    }
    if (typeof m.wspd === 'number') atual.vento = arred(m.wspd * 1.852); // nós -> km/h
    if (typeof m.altim === 'number') atual.pressao = arred(m.altim);
    const milhas = parseFloat(m.visib);
    if (isFinite(milhas)) atual.visibilidadeKm = Math.min(10, Math.round(milhas * 1.609));
    atual.codigo = codigoMetar(m.wxString, m.clouds);
    atual.texto = textoTempo(atual.codigo);
    atual.fonte = 'estacao';
    atual.estacao = String(m.name || m.icaoId || '').replace(/\s*Arpt.*$/i, '').replace(/,.*$/, '');
    atual.distanciaKm = Math.round(obs.km);
    atual.medidoEm = new Date(obs.quando).toISOString();
    // O "Agora" do gráfico por hora segue a medição.
    if (horas.length) {
      horas[0].temp = atual.temp;
      horas[0].codigo = atual.codigo;
    }
  }
  return {
    atualizadoEm: new Date(agora).toISOString(),
    cidade: local.name + (local.admin1 && local.admin1 !== local.name ? ' - ' + local.admin1 : ''),
    hoje,
    agora: atual,
    dias,
    horas,
    sol
  };
}
