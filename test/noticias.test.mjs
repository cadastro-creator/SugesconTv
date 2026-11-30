import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lerTemas, lerRss, obterNoticias } from '../src/noticias.js';
import { modeloNoticias } from '../public/assets/links.js';
import { tratar } from '../src/api.js';
import { criarKvMemoria } from '../scripts/kv-memoria.mjs';
import { buscarNoticiasFalso, rssFalso } from '../scripts/noticias-falsas.mjs';

test('notícias: temas validados (até 4, sem repetir, sem lixo)', () => {
  assert.deepEqual(lerTemas(['varejo', ' Varejo ', '', 'materiais   elétricos', 'a<b>', 'c', 'd', 'e']), ['varejo', 'materiais elétricos', 'a b', 'c']);
  assert.deepEqual(lerTemas([]), []);
  assert.equal(lerTemas(['x'.repeat(100)])[0].length, 60);
});

test('notícias: RSS lido com fonte, entidades, CDATA, sem repetidas e da mais nova para a mais antiga', () => {
  const itens = lerRss(rssFalso('varejo'));
  assert.equal(itens.length, 3, 'título repetido é ignorado');
  assert.equal(itens[0].titulo, 'Disjuntores: demanda "aquece"');
  assert.equal(itens[0].fonte, 'Setor Elétrico', 'fonte tirada do fim do título quando não há <source>');
  assert.equal(itens[1].titulo, 'Preço do cobre sobe');
  assert.equal(itens[1].fonte, 'Jornal da Energia');
  assert.equal(itens[2].titulo, 'Varejo cresce 3% em outubro & surpreende');
  assert.equal(itens[2].em, '2025-11-24T10:00:00.000Z');
});

test('notícias: um tema com problema aparece vazio; sem nenhum tema lido, falha', async () => {
  const meio = async (url) => {
    if (decodeURIComponent(url).includes('ruim')) throw new Error('rede');
    return buscarNoticiasFalso()(url);
  };
  const r = await obterNoticias(['varejo', 'ruim'], meio);
  assert.equal(r.temas[0].itens.length, 3);
  assert.deepEqual(r.temas[1].itens, []);
  await assert.rejects(obterNoticias(['varejo'], buscarNoticiasFalso(true)));
});

test('notícias: se o Google recusar, usa o Bing', async () => {
  const bing = '<rss><channel><item><title>Obra com cabos de cobre</title><pubDate>Mon, 30 Nov 2026 10:00:00 GMT</pubDate><News:Source>Jornal X</News:Source></item></channel></rss>';
  const urls = [];
  const buscar = async (url) => {
    urls.push(new URL(url).hostname);
    return url.includes('news.google.com') ? new Response('bloqueado', { status: 429 }) : new Response(bing, { status: 200 });
  };
  const r = await obterNoticias(['cobre'], buscar);
  assert.deepEqual(urls, ['news.google.com', 'www.bing.com']);
  assert.deepEqual(r.temas[0].itens.map((i) => [i.titulo, i.fonte]), [['Obra com cabos de cobre', 'Jornal X']]);
  const ambos = async () => new Response('x', { status: 503 });
  await assert.rejects(obterNoticias(['cobre'], ambos), /Google: HTTP 503; Bing: HTTP 503/);
});

test('notícias: modelo do painel monta o endereço com até 4 temas', () => {
  assert.equal(modeloNoticias(['varejo', 'materiais elétricos']), '/noticias?t=varejo&t=materiais%20el%C3%A9tricos');
  assert.equal(modeloNoticias(['a', 'b', 'c', 'd', 'e']), '/noticias?t=a&t=b&t=c&t=d');
  assert.equal(modeloNoticias(['', '  ']), null);
});

test('API /api/noticias: pública, valida os temas e usa a última cópia boa se a fonte cair', async () => {
  const env = { PAINEL_KV: criarKvMemoria(), ADMIN_PASSWORD: 'x' };
  const pedir = (consulta, buscar) => tratar(new Request('https://painel.exemplo.com/api/noticias' + consulta), env, { buscar });
  assert.equal((await pedir('', buscarNoticiasFalso())).status, 400);
  assert.equal((await pedir('', buscarNoticiasFalso())).status, 400);
  const ok = await pedir('?t=varejo&t=materiais%20el%C3%A9tricos', buscarNoticiasFalso());
  assert.equal(ok.status, 200);
  assert.match(ok.headers.get('cache-control'), /max-age=900/);
  const dados = await ok.json();
  assert.deepEqual(dados.temas.map((t) => t.tema), ['varejo', 'materiais elétricos']);
  assert.equal(dados.temas[0].itens.length, 3);
  const reserva = await pedir('?t=varejo&t=materiais%20el%C3%A9tricos', buscarNoticiasFalso(true));
  assert.equal(reserva.status, 200);
  assert.equal((await reserva.json()).atrasado, true);
  assert.equal((await pedir('?t=outro', buscarNoticiasFalso(true))).status, 502);
  assert.equal((await tratar(new Request('https://painel.exemplo.com/api/noticias?t=a', { method: 'POST' }), env, {})).status, 405);
});

import { lerCidade, obterClima, textoTempo, codigoMetar, umidadeRelativa } from '../src/clima.js';
import { buscarClimaFalso } from '../scripts/noticias-falsas.mjs';

test('clima: previsão lida com agora, dias (com ontem) e horas', async () => {
  const quando = Date.parse('2026-11-30T15:30:00Z'); // 12:30 em Brasília
  const r = await obterClima('Curitiba', buscarClimaFalso(false, () => quando), quando);
  assert.equal(r.cidade, 'Curitiba - Paraná');
  assert.equal(r.hoje, '2026-11-30');
  assert.equal(r.agora.codigo, 95, 'usa a hora atual de Brasília (12h)');
  assert.equal(r.agora.texto, 'Tempestade');
  assert.equal(r.agora.noite, false);
  assert.equal(r.agora.umidade, 68);
  assert.equal(r.agora.vento, 11);
  assert.equal(r.agora.pressao, 1015);
  assert.equal(r.agora.visibilidadeKm, 10);
  assert.equal(r.agora.uv, 8);
  assert.equal(r.agora.orvalho, 15);
  assert.equal(r.dias.length, 7);
  assert.equal(r.dias[0].data, '2026-11-29', 'primeiro dia é ontem');
  assert.equal(r.dias[1].data, '2026-11-30');
  assert.deepEqual(r.dias[2], { data: '2026-12-01', codigo: 63, texto: 'Chuva', min: 16, max: 24, chuva: 80 });
  assert.deepEqual(r.horas.map((h) => h.hora), ['12', '14', '16', '18', '20', '22', '00', '02', '04', '06', '08', '10']);
  assert.deepEqual(r.sol, { nascer: '05:27', por: '18:44' });
  assert.equal(r.horas[4].noite, true);
  assert.equal(textoTempo(999), 'Tempo indefinido');
  assert.equal(lerCidade('  São   Paulo<x> '), 'São Paulo x');
  await assert.rejects(obterClima('Inexistente', buscarClimaFalso()), /cidade não encontrada/);
  await assert.rejects(obterClima('Curitiba', buscarClimaFalso(true)));
});

test('clima: o "agora" usa a medição da estação de aeroporto mais próxima (METAR)', async () => {
  const quando = Date.parse('2026-11-30T18:27:00Z'); // 15:27 em Brasília
  const metar = (ms) => [
    { icaoId: 'SBXX', name: 'Longe Arpt, PR, BR', lat: -26.4, lon: -49.27, temp: 10, dewp: 5, obsTime: (ms - 1800000) / 1000 }, // ~108 km: ignorada
    { icaoId: 'SBVV', name: 'Velha Arpt, PR, BR', lat: -25.44, lon: -49.28, temp: 12, dewp: 5, obsTime: (ms - 5 * 3600000) / 1000 }, // 5 h atrás: ignorada
    { icaoId: 'SBBI', name: 'Curitiba/Bacacheri Arpt, PR, BR', lat: -25.40, lon: -49.23, temp: 24, dewp: 21, wspd: 15, altim: 1016, visib: 5.59, wxString: '+RA', obsTime: (ms - 1620000) / 1000 }
  ];
  const r = await obterClima('Curitiba', buscarClimaFalso(false, () => quando, metar), quando);
  assert.equal(r.agora.fonte, 'estacao');
  assert.equal(r.agora.estacao, 'Curitiba/Bacacheri');
  assert.equal(r.agora.temp, 24);
  assert.equal(r.agora.umidade, 83);
  assert.equal(r.agora.orvalho, 21);
  assert.equal(r.agora.vento, 28, 'nós convertidos para km/h');
  assert.equal(r.agora.pressao, 1016);
  assert.equal(r.agora.visibilidadeKm, 9);
  assert.equal(r.agora.texto, 'Chuva forte');
  assert.equal(r.agora.medidoEm, '2026-11-30T18:00:00.000Z');
  assert.ok(r.agora.distanciaKm <= 10);
  assert.equal(r.horas[0].temp, 24, 'o "Agora" do gráfico segue a medição');
  assert.equal(r.horas[0].codigo, 65);
  // Sem estação por perto (ou com o METAR fora do ar): continua com a previsão.
  const sem = await obterClima('Curitiba', buscarClimaFalso(false, () => quando, []), quando);
  assert.equal(sem.agora.fonte, 'previsao');
  const caiu = async (url) => (url.includes('aviationweather') ? new Response('x', { status: 500 }) : buscarClimaFalso(false, () => quando)(url));
  assert.equal((await obterClima('Curitiba', caiu, quando)).agora.fonte, 'previsao');
});

test('clima: tempo presente do METAR vira o código do ícone', () => {
  assert.equal(codigoMetar('-RA'), 61);
  assert.equal(codigoMetar('RA'), 63);
  assert.equal(codigoMetar('+RA'), 65);
  assert.equal(codigoMetar('-SHRA'), 80);
  assert.equal(codigoMetar('+SHRA'), 82);
  assert.equal(codigoMetar('TSRA'), 95);
  assert.equal(codigoMetar('+TSRA'), 96);
  assert.equal(codigoMetar('-DZ'), 51);
  assert.equal(codigoMetar('BR'), 45);
  assert.equal(codigoMetar('VCSH'), 80);
  assert.equal(codigoMetar('', [{ cover: 'FEW' }, { cover: 'BKN' }]), 3);
  assert.equal(codigoMetar('', [{ cover: 'SCT' }]), 2);
  assert.equal(codigoMetar('', []), 0);
  assert.equal(umidadeRelativa(24, 21), 83);
  assert.equal(umidadeRelativa(20, 20), 100);
});

test('API /api/clima: pública, valida a cidade e usa a última cópia boa se a fonte cair', async () => {
  const env = { PAINEL_KV: criarKvMemoria(), ADMIN_PASSWORD: 'x' };
  const pedir = (consulta, buscar) => tratar(new Request('https://painel.exemplo.com/api/clima' + consulta), env, { buscar });
  assert.equal((await pedir('', buscarClimaFalso())).status, 400);
  const ok = await pedir('?c=Curitiba', buscarClimaFalso());
  assert.equal(ok.status, 200);
  assert.match(ok.headers.get('cache-control'), /max-age=300/);
  assert.equal((await ok.json()).agora.umidade, 68);
  const reserva = await pedir('?c=Curitiba', buscarClimaFalso(true));
  assert.equal((await reserva.json()).atrasado, true);
  const sem = await pedir('?c=Londrina', buscarClimaFalso(true));
  assert.equal(sem.status, 502);
  assert.match((await sem.json()).erro, /Clima indisponível/);
});
