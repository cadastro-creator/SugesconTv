// Verificação de ponta a ponta com Playwright: painel, prévia e TV em sequência,
// sem erros no console e sem violações de CSP.
// Uso: npm run e2e   (os sites externos são simulados; não acessa a internet)
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { criarServidor } from './servidor-local.mjs';
import { buscarFalso } from './cotacoes-falsas.mjs';
import { buscarTudoFalso } from './noticias-falsas.mjs';

const SENHA = 'senha-e2e';
const servidor = criarServidor({ senha: SENHA, buscar: buscarTudoFalso(buscarFalso()) });
await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
const BASE = `http://localhost:${servidor.address().port}`;

const navegador = await chromium.launch(process.env.NAVEGADOR ? { executablePath: process.env.NAVEGADOR } : {});
const contexto = await navegador.newContext({ viewport: { width: 1400, height: 900 } });
const problemas = [];

// Simula todos os sites externos (Power BI, Looker, sites…) com uma página simples.
await contexto.route(/^https:\/\//, (rota) =>
  rota.fulfill({
    status: 200,
    contentType: 'text/html; charset=utf-8',
    body: `<!DOCTYPE html><html><body><h1>${rota.request().url().replace(/[<>&]/g, '')}</h1></body></html>`
  })
);
await contexto.addInitScript(() => {
  document.addEventListener('securitypolicyviolation', (e) => {
    console.error('CSP: ' + e.violatedDirective + ' ' + e.blockedURI);
  });
});

function vigiar(pagina, nome) {
  pagina.on('console', (m) => {
    if (m.type() !== 'error') return;
    const texto = m.text();
    // 401 esperado ao abrir o painel sem login.
    if (/401 \(Unauthorized\)/.test(texto)) return;
    // 404 esperado ao abrir uma TV com código inexistente.
    if (nome === 'tv-inexistente' && /404 \(Not Found\)/.test(texto)) return;
    problemas.push(`[${nome}] ${texto}`);
  });
  pagina.on('pageerror', (e) => problemas.push(`[${nome}] erro JS: ${e.message}`));
}

const passo = (t) => console.log('• ' + t);

try {
  // ---------- painel ----------
  const admin = await contexto.newPage();
  vigiar(admin, 'admin');
  const resp = await admin.goto(BASE + '/admin');
  assert.match(resp.headers()['content-security-policy'], /script-src 'self'.*frame-ancestors 'none'/);
  assert.equal(resp.headers()['x-content-type-options'], 'nosniff');
  passo('painel abre com CSP e cabeçalhos de segurança');

  await admin.fill('#senha', 'errada');
  await admin.click('#formLogin button');
  await admin.waitForSelector('#erroLogin:has-text("Senha incorreta")');
  await admin.fill('#senha', SENHA);
  await admin.click('#formLogin button');
  await admin.waitForSelector('#telaLista:not([hidden])');
  assert.equal(await admin.textContent('#linkApk'), BASE + '/apk', 'painel mostra o endereço para baixar o app');
  await admin.waitForFunction(() => document.querySelector('#qrApk svg'));
  passo('login (senha errada recusada, certa aceita)');

  await admin.fill('#nomeNova', 'Recepção');
  await admin.click('#formNova button');
  await admin.waitForSelector('#telaEditor:not([hidden])');
  const codigo = (await admin.evaluate(() => location.hash)).replace('#tela=', '');
  assert.match(codigo, /^[A-Z0-9]{6}$/);
  passo('tela criada: ' + codigo);

  await admin.fill('#linkItem', 'http://inseguro.exemplo.com');
  await admin.click('#formItem button');
  await admin.waitForSelector('#msgItem.erro:has-text("https://")');
  await admin.fill('#linkItem', 'https://docs.google.com/spreadsheets/d/1abc/edit#gid=0');
  await admin.click('#formItem button');
  await admin.waitForSelector('#msgItem.erro:has-text("Publicar na Web")');
  passo('links recusados com mensagens claras');

  await admin.fill('#linkItem', 'https://lookerstudio.google.com/u/0/reporting/REL1/page/PAG1');
  await admin.click('#formItem button');
  await admin.waitForSelector('.item[data-item="0"]', { timeout: 15000 });
  const quadroPrevia = admin.locator('#previaPalco iframe.pnt-visivel');
  await quadroPrevia.waitFor();
  assert.equal(await quadroPrevia.getAttribute('src'), 'https://lookerstudio.google.com/embed/reporting/REL1/page/PAG1');
  assert.equal(await quadroPrevia.getAttribute('sandbox'), 'allow-scripts allow-same-origin allow-popups-to-escape-sandbox');
  assert.equal(await quadroPrevia.getAttribute('referrerpolicy'), 'no-referrer');
  passo('Looker convertido para /embed/ e exibido na prévia');

  const item0 = admin.locator('.item[data-item="0"]');
  await item0.locator('.adicionar-pagina input').fill('https://lookerstudio.google.com/reporting/REL1/page/PAG2');
  await item0.locator('.adicionar-pagina button').click();
  await admin.waitForSelector('.item[data-item="0"] .pagina:nth-child(2)', { timeout: 15000 });
  passo('página adicionada ao item');

  await admin.locator('.modelos button', { hasText: 'Dólar (USD/BRL)' }).click();
  await admin.waitForSelector('.item[data-item="1"]');
  await admin.waitForSelector('#status.salvo:has-text("salvo às")', { timeout: 15000 });
  assert.ok(await admin.locator('#salvarAgora').isHidden());
  // Digitar os segundos salva sozinho, mesmo sem sair do campo.
  await admin.locator('.item[data-item="0"] .pagina input').first().fill('45');
  await admin.waitForSelector('#status.pendente');
  await admin.waitForSelector('#status.salvo:has-text("salvo às")', { timeout: 15000 });
  const salvo = await admin.evaluate(async (c) => (await (await fetch('/api/telas/' + c)).json()).itens[0].paginas[0].segundos, codigo);
  assert.equal(salvo, 45);
  passo('modelo pronto adicionado e salvo automaticamente');

  await admin.click('#formatoEmPe');
  const caixa = await admin.locator('#previaMoldura').boundingBox();
  assert.ok(caixa.height > caixa.width, 'prévia em pé');
  await admin.click('#formatoDeitada');
  passo('prévia 9:16 e 16:9');

  await admin.click('#previaSequencia');
  const vistas = new Set();
  const inicio = Date.now();
  while (vistas.size < 3 && Date.now() - inicio < 30000) {
    const src = await admin.locator('#previaPalco iframe.pnt-visivel').getAttribute('src').catch(() => null);
    if (src) vistas.add(src);
    await admin.waitForTimeout(500);
  }
  assert.equal(vistas.size, 3, 'a prévia da sequência passou pelas 3 páginas');
  await admin.click('#previaSequencia');
  if (process.env.CAPTURAS) await admin.screenshot({ path: process.env.CAPTURAS + '/painel-editor.png' });
  passo('prévia da sequência acelerada percorreu as 3 páginas');

  await admin.click('#voltar');
  await admin.waitForSelector('.tela .qr svg path');
  if (process.env.CAPTURAS) await admin.screenshot({ path: process.env.CAPTURAS + '/painel-telas.png' });
  passo('lista com link e QR code');

  // ---------- TV ----------
  const tv = await contexto.newPage();
  vigiar(tv, 'tv');
  const respTv = await tv.goto(`${BASE}/tv?tela=${codigo}&relogio=1`);
  assert.match(respTv.headers()['content-security-policy'], /frame-src 'self' https:/);
  const ordem = [];
  const inicioTv = Date.now();
  while (ordem.length < 4 && Date.now() - inicioTv < 60000) {
    const src = await tv.locator('iframe.pnt-visivel').getAttribute('src').catch(() => null);
    if (src && src !== ordem[ordem.length - 1]) ordem.push(src);
    await tv.waitForTimeout(250);
  }
  // Tempo padrão é 30 s; reduz para 5 s pela API e espera a TV aplicar.
  assert.ok(ordem.length >= 1);
  assert.ok(await tv.locator('#relogio:not(.pnt-oculto)').isVisible());
  const guardado = await tv.evaluate((c) => localStorage.getItem('sugescontv:' + c), codigo);
  assert.ok(guardado && JSON.parse(guardado).itens.length === 2, 'lista guardada no localStorage');
  passo('TV abriu a primeira página, relógio e cache local');

  // TV acelerada: ajusta os tempos para 5 s e recarrega.
  await admin.evaluate(async (c) => {
    const t = await (await fetch('/api/telas/' + c)).json();
    t.itens.forEach((i) => i.paginas.forEach((p) => (p.segundos = 5)));
    await fetch('/api/telas/' + c, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ itens: t.itens }) });
  }, codigo);
  const pedidosTv = {};
  tv.on('request', (r) => {
    if (r.url().startsWith('https://')) pedidosTv[r.url()] = (pedidosTv[r.url()] || 0) + 1;
  });
  await tv.goto(`${BASE}/tv?tela=${codigo}&relogio=1&preparo=2`);
  const seq = [];
  const t0 = Date.now();
  while (seq.length < 4 && Date.now() - t0 < 40000) {
    const visiveis = await tv.locator('iframe.pnt-visivel').count();
    assert.ok(visiveis <= 1);
    const src = await tv.locator('iframe.pnt-visivel').getAttribute('src').catch(() => null);
    if (src && src !== seq[seq.length - 1]) seq.push(src);
    await tv.waitForTimeout(200);
  }
  assert.deepEqual(seq.slice(0, 4).map((u) => u.split('/').pop().split('#')[0].slice(0, 20)), ['PAG1', 'PAG2', '?locale=br', 'PAG1']);
  passo('TV rodou as páginas em sequência e voltou ao início');

  // A próxima página fica desenhada por trás (preparando) enquanto a atual está na tela.
  await tv.waitForSelector('iframe.pnt-preparando', { state: 'attached', timeout: 10000 });
  const preparo = await tv.evaluate(() => {
    const vis = document.querySelector('iframe.pnt-visivel');
    const prep = document.querySelector('iframe.pnt-preparando');
    return { diferentes: vis && prep && vis.src !== prep.src, zVis: getComputedStyle(vis).zIndex, zPrep: getComputedStyle(prep).zIndex, visivel: getComputedStyle(prep).visibility };
  });
  assert.ok(preparo.diferentes, 'a página preparada é a próxima');
  assert.ok(Number(preparo.zPrep) < Number(preparo.zVis), 'fica por trás da atual');
  assert.equal(preparo.visivel, 'visible', 'está sendo desenhada');
  passo('próxima página já desenhada por trás antes de aparecer');

  // Cache: na segunda volta nada é baixado de novo e todas as páginas ficam prontas na memória.
  assert.equal(await tv.locator('iframe').count(), 3, 'as 3 páginas ficam carregadas');
  const pag1 = Object.keys(pedidosTv).find((u) => u.endsWith('/page/PAG1'));
  assert.equal(pedidosTv[pag1], 1, 'a página 1 foi baixada uma vez só');
  assert.ok(Object.values(pedidosTv).every((n) => n === 1), 'nenhuma página recarregada: ' + JSON.stringify(pedidosTv));
  passo('páginas ficam em cache: troca instantânea sem recarregar');

  // Limite de memória: com ?quadros=2 só 2 páginas ficam carregadas e a sequência continua.
  const economica = await contexto.newPage();
  vigiar(economica, 'tv-economica');
  await economica.goto(`${BASE}/tv?tela=${codigo}&quadros=2&preparo=2`);
  const seqEco = [];
  const t1 = Date.now();
  while (seqEco.length < 4 && Date.now() - t1 < 40000) {
    assert.ok((await economica.locator('iframe').count()) <= 2, 'no máximo 2 iframes');
    const src = await economica.locator('iframe.pnt-visivel').getAttribute('src').catch(() => null);
    if (src && src !== seqEco[seqEco.length - 1]) seqEco.push(src);
    await economica.waitForTimeout(200);
  }
  assert.equal(seqEco.length, 4, 'modo econômico também gira');
  await economica.close();
  passo('?quadros=2 limita a memória e continua girando');

  // Modo direto: sem pré-carregar; no máximo a página atual e a que está saindo.
  const direto = await contexto.newPage();
  vigiar(direto, 'tv-direto');
  await direto.goto(`${BASE}/tv?tela=${codigo}&direto=1`);
  const seqDireto = [];
  const t2 = Date.now();
  while (seqDireto.length < 4 && Date.now() - t2 < 40000) {
    assert.equal(await direto.locator('iframe.pnt-preparando').count(), 0, 'nada preparado escondido');
    assert.ok((await direto.locator('iframe').count()) <= 2, 'no máximo 2 iframes');
    const src = await direto.locator('iframe.pnt-visivel').getAttribute('src').catch(() => null);
    if (src && src !== seqDireto[seqDireto.length - 1]) seqDireto.push(src);
    await direto.waitForTimeout(200);
  }
  assert.equal(seqDireto.length, 4, 'modo direto gira as páginas');
  await direto.close();
  passo('?direto=1 abre cada página na hora, sem pré-carregar');

  // "Reiniciar TVs" no painel: a TV recarrega a página na próxima consulta (até 1 min).
  await tv.evaluate(() => (window.__antesDoReinicio = true));
  await admin.click('.tela .botao.principal');
  await admin.waitForSelector('#telaEditor:not([hidden])');
  admin.once('dialog', (d) => d.accept());
  await admin.click('#reiniciarTvs');
  await admin.waitForSelector('#status:has-text("reiniciam")');
  await tv.waitForFunction(() => !window.__antesDoReinicio, null, { timeout: 75000 });
  await tv.waitForSelector('iframe.pnt-visivel');
  passo('botão "Reiniciar TVs" recarrega a TV');

  await contexto.setOffline(true);
  await tv.waitForSelector('#semConexao:not(.pnt-oculto)');
  await contexto.setOffline(false);
  await tv.waitForSelector('#semConexao.pnt-oculto', { state: 'attached' });
  passo('aviso "sem conexão" aparece e some');

  const vertical = await contexto.newPage();
  vigiar(vertical, 'tv-vertical');
  await vertical.setViewportSize({ width: 1280, height: 720 });
  await vertical.goto(`${BASE}/tv?tela=${codigo}&girar=90`);
  await vertical.waitForSelector('iframe.pnt-visivel');
  const medidas = await vertical.evaluate(() => {
    const p = document.getElementById('palco');
    return [p.style.width, p.style.height, p.style.transform];
  });
  assert.deepEqual(medidas, ['720px', '1280px', 'translate(1280px, 0px) rotate(90deg)']);
  await vertical.setViewportSize({ width: 1920, height: 1080 });
  await vertical.waitForFunction(() => document.getElementById('palco').style.width === '1080px');
  passo('?girar=90 recalcula as medidas no resize');

  // Resolução da página: numa TV que informa 960x540 densidade 2, a página é montada em 1920x1080.
  const ctxTv = await navegador.newContext({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 2 });
  await ctxTv.route(/^https:\/\//, (rota) => rota.fulfill({ status: 200, contentType: 'text/html', body: '<h1>x</h1>' }));
  const pequena = await ctxTv.newPage();
  await pequena.goto(`${BASE}/tv?tela=${codigo}&largura=1920`);
  await pequena.waitForSelector('iframe.pnt-visivel');
  const medidaVirtual = await pequena.evaluate(() => {
    const p = document.getElementById('palco');
    const r = document.querySelector('iframe.pnt-visivel').getBoundingClientRect();
    return [p.style.width, p.style.height, p.style.transform, Math.round(r.width), Math.round(r.height)];
  });
  assert.deepEqual(medidaVirtual, ['1920px', '1080px', 'scale(0.5)', 960, 540]);
  const larguraDentro = await (await pequena.locator('iframe.pnt-visivel').elementHandle()).contentFrame().then((f) => f.evaluate(() => window.innerWidth));
  assert.equal(larguraDentro, 1920, 'o site dentro da TV enxerga 1920 de largura');
  await ctxTv.close();
  passo('resolução da página: TV 960x540 monta o site em 1920x1080');

  const inexistente = await contexto.newPage();
  vigiar(inexistente, 'tv-inexistente');
  await inexistente.goto(`${BASE}/tv?tela=ZZZZZZ`);
  await inexistente.waitForSelector('#mensagem:has-text("não encontrada")');
  passo('código inexistente mostra aviso');

  // Ajustes da TV no painel (valem para o app): modo direto ligado pela tela.
  if (await admin.locator('#telaEditor').isHidden()) await admin.click('.tela .botao.principal');
  await admin.waitForSelector('#telaEditor:not([hidden])');
  await admin.click('#ajustesTv summary');
  await admin.check('#opDireto');
  await admin.waitForSelector('#status.salvo:has-text("salvo às")', { timeout: 15000 });
  const tvOp = await contexto.newPage();
  vigiar(tvOp, 'tv-opcoes');
  await tvOp.goto(`${BASE}/tv?tela=${codigo}`);
  await tvOp.waitForSelector('iframe.pnt-visivel');
  for (let i = 0; i < 30; i++) {
    assert.equal(await tvOp.locator('iframe.pnt-preparando').count(), 0, 'modo direto vindo do painel');
    await tvOp.waitForTimeout(300);
  }
  await tvOp.close();
  await admin.uncheck('#opDireto');
  await admin.waitForSelector('#status.salvo:has-text("salvo às")', { timeout: 15000 });
  passo('ajustes da TV no painel (modo direto) chegam à TV sem mexer no link');

  // Registro (log): liga no painel, a TV envia e o painel mostra.
  await admin.click('#gravarRegistro');
  await admin.waitForSelector('#estadoRegistro:has-text("Gravando até")');
  await admin.waitForSelector('#status.salvo:has-text("salvo às")', { timeout: 15000 });
  const tvLog = await contexto.newPage();
  vigiar(tvLog, 'tv-registro');
  await tvLog.goto(`${BASE}/tv?tela=${codigo}&preparo=2`);
  await tvLog.waitForTimeout(36000);
  await admin.click('#verRegistro');
  await admin.waitForSelector('#textoRegistro:not([hidden])');
  const textoLog = await admin.locator('#textoRegistro').innerText();
  assert.match(textoLog, /INICIO Mozilla/);
  assert.match(textoLog, /carregou https:\/\/.+ em [\d.]+ s/);
  assert.match(textoLog, /exibindo https:\/\//);
  await tvLog.close();
  await admin.click('#gravarRegistro');
  await admin.waitForSelector('#status.salvo:has-text("salvo às")', { timeout: 15000 });
  passo('registro (log) da TV gravado e exibido no painel');

  // Modo imagem: item marcado no painel; o robô envia a foto; a TV mostra a foto.
  if (await admin.locator('#telaEditor').isHidden()) await admin.click('.tela .botao.principal');
  await admin.waitForSelector('#telaEditor:not([hidden])');
  await admin.locator('.item[data-item="0"] .item-opcoes .modo-imagem input').check();
  assert.ok(await admin.locator('.item[data-item="0"] .pagina .modo-imagem input').first().isChecked(), 'marcar o item marca as páginas');
  await admin.waitForSelector('#status.salvo:has-text("salvo às")', { timeout: 15000 });
  const { token: tokenFotos } = await admin.evaluate(async () => (await fetch('/api/fotos/token')).json());
  const pend = await (await fetch(BASE + '/api/fotos/pendentes', { headers: { Authorization: 'Bearer ' + tokenFotos } })).json();
  assert.ok(pend.paginas.length >= 1, 'robô recebe as páginas em modo imagem');
  const fotoPng = await admin.screenshot({ type: 'jpeg', quality: 60 });
  for (const pg of pend.paginas) {
    const r = await fetch(BASE + '/api/fotos/' + pg.chave, { method: 'PUT', headers: { Authorization: 'Bearer ' + tokenFotos, 'Content-Type': 'image/jpeg' }, body: fotoPng });
    assert.equal(r.status, 200);
  }
  const tvFoto = await contexto.newPage();
  vigiar(tvFoto, 'tv-foto');
  await tvFoto.goto(`${BASE}/tv?tela=${codigo}&preparo=1`);
  await tvFoto.waitForFunction(() => /^\/foto\?c=/.test((document.querySelector('iframe.pnt-visivel') || {}).getAttribute?.('src') || ''), null, { timeout: 30000 });
  const quadroFoto = await (await tvFoto.locator('iframe.pnt-visivel').elementHandle()).contentFrame();
  await quadroFoto.waitForFunction(() => document.getElementById('foto').naturalWidth > 0, null, { timeout: 15000 });
  await tvFoto.close();
  await admin.reload();
  await admin.waitForSelector('.item[data-item="0"] .situacao-foto:has-text("📷")', { timeout: 15000 });
  await admin.locator('.item[data-item="0"] .item-opcoes .modo-imagem input').uncheck();
  await admin.waitForSelector('#status.salvo:has-text("salvo às")', { timeout: 15000 });
  passo('modo imagem: robô envia a foto e a TV mostra a foto no lugar do site');

  const cot = await contexto.newPage();
  vigiar(cot, 'cotacoes');
  const respCot = await cot.goto(`${BASE}/cotacoes?ativos=cobre,aluminio,dolar`);
  assert.match(respCot.headers()['content-security-policy'], /frame-ancestors 'self'/);
  assert.doesNotMatch(respCot.headers()['content-security-policy'], /frame-ancestors 'none'/);
  await cot.waitForSelector('.cot-linha:nth-child(3) svg path');
  const textoCot = await cot.locator('#ativos').innerText();
  assert.match(textoCot, /Cobre \(US\$\/t\)/);
  assert.match(textoCot, /US\$ 14\.771/);
  assert.match(textoCot, /R\$ 81\.240 \/t/);
  if (process.env.CAPTURAS) await cot.screenshot({ path: process.env.CAPTURAS + '/cotacoes.png' });
  passo('tela de cotações: cobre e alumínio em US$/t e R$/t');

  const noticias = await contexto.newPage();
  vigiar(noticias, 'noticias');
  const respNot = await noticias.goto(`${BASE}/noticias?t=varejo&t=materiais%20el%C3%A9tricos&t=cobre&t=constru%C3%A7%C3%A3o`);
  assert.match(respNot.headers()['content-security-policy'], /frame-ancestors 'self'/);
  await noticias.waitForSelector('.nt-quadro:nth-child(4) .nt-item');
  assert.equal(await noticias.locator('.nt-quadro').count(), 4, 'quatro quadrantes na mesma página');
  const textoNot = await noticias.locator('#quadros').innerText();
  assert.match(textoNot, /VAREJO/);
  assert.match(textoNot, /MATERIAIS EL.TRICOS/);
  assert.match(textoNot, /Preço do cobre sobe/);
  if (process.env.CAPTURAS) await noticias.screenshot({ path: process.env.CAPTURAS + '/noticias.png' });
  passo('tela de notícias: 4 interesses na mesma página');

  const misto = await contexto.newPage();
  vigiar(misto, 'noticias-clima');
  await misto.goto(`${BASE}/noticias?t=varejo&t=materiais%20el%C3%A9tricos&t=cobre&t=clima%3A%20Curitiba`);
  await misto.waitForSelector('.nt-q4 .cl-hora');
  assert.equal(await misto.locator('.nt-quadro').count(), 4);
  const textoClima = await misto.locator('.nt-q4').innerText();
  assert.match(textoClima, /CLIMA · CURITIBA - PARANÁ/);
  assert.match(textoClima, /Clima atual · \d\d:\d\d/);
  assert.match(textoClima, /Umidade\s+68%/);
  assert.match(textoClima, /Visibilidade\s+10 km/);
  assert.ok(await misto.locator('.nt-q4 .cl-dias').isHidden(), 'quadrante pequeno: sem a fileira de dias');
  assert.equal(await misto.locator('.nt-q4 .cl-hora').count(), 6, 'quadrante pequeno: 12 horas (de 2 em 2)');
  assert.equal(await misto.locator('.nt-q4 .cl-chuva').count(), 6);
  assert.match(await misto.locator('.nt-q1').innerText(), /Preço do cobre sobe/);
  if (process.env.CAPTURAS) await misto.screenshot({ path: process.env.CAPTURAS + '/noticias-clima.png' });
  const so = await contexto.newPage();
  vigiar(so, 'clima-sozinho');
  await so.setViewportSize({ width: 1400, height: 800 });
  await so.goto(`${BASE}/noticias?t=clima%3A%20Curitiba`);
  await so.waitForSelector('.cl-hora');
  assert.equal(await so.locator('.cl-hora').count(), 12);
  const textoSo = await so.locator('.nt-clima').innerText();
  assert.match(textoSo, /Ontem/);
  assert.match(textoSo, /Hoje/);
  assert.ok((await so.locator('.cl-dia svg').count()) >= 7, 'ícones desenhados');
  assert.equal(await so.locator('.cl-chuva').count(), 12);
  assert.match(await so.locator('.cl-horas-titulo').innerText(), /Nascer do sol 05:27 · Pôr do sol 18:44/);
  const caixaClima = await so.locator('.nt-clima').boundingBox();
  const fimHoras = await so.locator('.cl-chuvas').boundingBox();
  assert.ok(fimHoras.y + fimHoras.height > caixaClima.y + caixaClima.height - 40, 'o clima ocupa a altura toda');
  assert.match(await so.locator('.cl-hora-nome').first().innerText(), /Agora/);
  if (process.env.CAPTURAS) await so.screenshot({ path: process.env.CAPTURAS + '/clima-sozinho.png' });
  await misto.setViewportSize({ width: 600, height: 1000 });
  if (process.env.CAPTURAS) await misto.screenshot({ path: process.env.CAPTURAS + '/noticias-clima-vertical.png' });
  passo('tela mista: 3 notícias e 1 clima na mesma página');

  const diag = await contexto.newPage();
  vigiar(diag, 'diagnostico');
  const respDiag = await diag.goto(`${BASE}/diagnostico`);
  assert.match(respDiag.headers()['content-security-policy'], /frame-ancestors 'self'/);
  await diag.waitForSelector('#testeSvg svg path');
  assert.match(await diag.locator('#itens').innerText(), /Chrome versão \d+/);
  if (process.env.CAPTURAS) await diag.screenshot({ path: process.env.CAPTURAS + '/diagnostico.png' });
  passo('tela de diagnóstico mostra versão do navegador e testes de gráfico');

  // Editar os interesses de uma página de notícias sem remover o item.
  // O servidor de teste é http://localhost (o painel só aceita https público), então o salvamento é simulado e o corpo enviado é conferido.
  const enviados = [];
  await admin.route('**/api/telas/' + codigo, async (rota) => {
    const req = rota.request();
    if (req.method() !== 'PUT') return rota.continue();
    enviados.push(JSON.parse(req.postData()));
    await rota.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' });
  });
  await admin.bringToFront();
  await admin.reload();
  await admin.waitForSelector('.item[data-item="0"]');
  const antes = await admin.locator('.item').count();
  await admin.locator('.temaNoticia').nth(0).fill('varejo');
  await admin.locator('.temaNoticia').nth(1).fill('materiais elétricos');
  await admin.locator('#formNoticias button[type=submit]').click();
  await admin.waitForSelector(`.item[data-item="${antes}"] .editar-noticias`);
  const editor = admin.locator(`.item[data-item="${antes}"] .editar-noticias`);
  assert.equal(await editor.locator('.temaEditar').nth(0).inputValue(), 'varejo');
  assert.equal(await editor.locator('.temaEditar').nth(1).inputValue(), 'materiais elétricos');
  await editor.locator('.temaEditar').nth(1).fill('cabos e fios');
  await editor.locator('.temaEditar').nth(2).fill('cobre');
  await editor.locator('button[type=submit]').click();
  await admin.waitForSelector('#status.salvo:has-text("salvo às")', { timeout: 15000 });
  const itensEnviados = enviados[enviados.length - 1].itens;
  assert.equal(itensEnviados.length, antes + 1, 'o item continua (não foi removido)');
  const itemNot = itensEnviados[antes];
  assert.equal(new URL(itemNot.paginas[0].url).search, '?t=varejo&t=cabos%20e%20fios&t=cobre');
  assert.equal(itemNot.nome, 'Notícias: varejo, cabos e fios, cobre');
  assert.equal(await admin.locator(`.item[data-item="${antes}"] .temaEditar`).nth(2).inputValue(), 'cobre');
  await admin.unroute('**/api/telas/' + codigo);
  passo('interesses da página de notícias editados sem remover o item');

  // Ignora erros de rede do teste offline.
  const reais = problemas.filter((p) => !/ERR_INTERNET_DISCONNECTED|net::ERR/.test(p));
  assert.deepEqual(reais, [], 'sem erros no console nem violações de CSP');
  passo('nenhum erro no console e nenhuma violação de CSP');
  console.log('\nTudo certo.');
} catch (e) {
  console.error('\nFALHOU:', e.message);
  if (problemas.length) console.error('Console:\n' + problemas.join('\n'));
  process.exitCode = 1;
} finally {
  await navegador.close();
  servidor.close();
}
