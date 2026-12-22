// Painel de gestão do SugesconTv.
import { TIPOS, MODELOS, modeloCotacao, modeloNoticias, validarEndereco } from './links.js';
import { qrSvg } from './qr.js';

const $ = (id) => document.getElementById(id);

const AJUDA_PAGINA = {
  looker:
    'No Looker Studio, abra o relatório, clique na página desejada e copie o endereço da barra do navegador (ele termina com /page/…). Cole aqui.',
  powerbi:
    'Abra o relatório no Power BI (app.powerbi.com), clique na página desejada e copie o endereço da barra (termina com o nome da página, ex.: /ReportSection1a2b…). Cole aqui: o painel usa só o nome da página junto com o seu link público “Publicar na Web”.',
  planilha:
    'Na planilha, clique na aba desejada e copie o endereço da barra (termina com #gid=número). Cole aqui. A planilha precisa estar publicada inteira (Arquivo → Compartilhar → Publicar na Web → Documento inteiro).',
  site: 'Cole o endereço de outra página (começando com https://).'
};

const estado = {
  telas: [],
  tela: null,
  sel: null, // { item, pagina }
  emPe: false,
  sequencia: false,
  timerSalvar: null,
  salvando: null,
  sujo: false
};

// ---------- utilidades ----------

// Página de um programa da rede interna (só o app da TV abre; sem modo imagem).
function redeInterna(pg) {
  return validarEndereco(pg.url).local === true;
}

function h(tag, atributos = {}, ...filhos) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(atributos)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k in el && k !== 'list') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const f of filhos.flat()) if (f !== null && f !== undefined && f !== false) el.append(f instanceof Node ? f : String(f));
  return el;
}

function mensagem(el, texto, tipo = 'erro') {
  el.textContent = texto || '';
  el.className = 'msg ' + (texto ? tipo : '');
}

async function api(metodo, caminho, corpo) {
  const op = { method: metodo, headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin' };
  if (metodo !== 'GET') op.body = JSON.stringify(corpo || {});
  let r;
  try {
    r = await fetch(caminho, op);
  } catch {
    throw new Error('Sem conexão com o servidor. Verifique a internet.');
  }
  let dados = {};
  try {
    dados = await r.json();
  } catch {
    /* sem corpo */
  }
  if (r.status === 401 && caminho !== '/api/login') {
    mostrar('telaLogin');
    throw new Error(dados.erro || 'Faça login novamente.');
  }
  if (!r.ok) throw new Error(dados.erro || 'Erro ' + r.status);
  return dados;
}

function linkTv(codigo) {
  return `${location.origin}/tv?tela=${codigo}`;
}

function novoId() {
  return Math.random().toString(36).slice(2, 10);
}

function mostrar(id) {
  for (const s of ['telaCarregando', 'telaLogin', 'telaLista', 'telaEditor']) $(s).hidden = s !== id;
  $('sair').hidden = id === 'telaLogin' || id === 'telaCarregando';
  if (id !== 'telaEditor') pararPrevia();
  if (id === 'telaLogin') setTimeout(() => $('senha').focus(), 0);
}

// ---------- login ----------

$('formLogin').addEventListener('submit', async (e) => {
  e.preventDefault();
  mensagem($('erroLogin'), '');
  try {
    await api('POST', '/api/login', { senha: $('senha').value });
    $('senha').value = '';
    await abrirLista();
  } catch (err) {
    mensagem($('erroLogin'), err.message);
  }
});

$('sair').addEventListener('click', async () => {
  await salvarAgora();
  try {
    await api('POST', '/api/logout');
  } finally {
    mostrar('telaLogin');
  }
});

// ---------- lista de telas ----------

async function abrirLista() {
  await salvarAgora();
  mensagem($('msgLista'), '');
  mostrar('telaLista');
  try {
    estado.telas = (await api('GET', '/api/telas')).telas;
  } catch (err) {
    mensagem($('msgLista'), err.message);
    return;
  }
  desenharLista();
  mostrarInstalacao();
  if (location.hash.startsWith('#tela=')) history.replaceState(null, '', location.pathname);
}

// Endereço curto para baixar o app na TV (redireciona para /app/sugescontv.apk).
async function mostrarInstalacao() {
  const link = location.origin + '/apk';
  $('linkApk').textContent = link;
  if (!$('qrApk').firstChild) $('qrApk').append(qrSvg(link, 120));
  try {
    const v = await (await fetch('/app/version.json', { cache: 'no-store' })).json();
    $('versaoApp').textContent = v.versionName ? `(versão ${v.versionName})` : '';
  } catch {
    $('versaoApp').textContent = '';
  }
}

$('copiarApk').addEventListener('click', async () => {
  const botao = $('copiarApk');
  try {
    await navigator.clipboard.writeText($('linkApk').textContent);
    botao.textContent = 'Copiado ✓';
  } catch {
    botao.textContent = 'Selecione e copie';
  }
  setTimeout(() => (botao.textContent = 'Copiar'), 2000);
});

// Chave do robô das fotos (modo imagem), para cadastrar no GitHub uma vez só.
$('mostrarTokenFotos').addEventListener('click', async (e) => {
  const botao = e.currentTarget;
  try {
    const { token } = await api('GET', '/api/fotos/token');
    $('tokenFotos').textContent = token;
    $('tokenFotos').hidden = false;
    $('copiarTokenFotos').hidden = false;
    botao.hidden = true;
  } catch (err) {
    mensagem($('msgLista'), err.message);
  }
});
$('copiarTokenFotos').addEventListener('click', (e) => copiar($('tokenFotos').textContent, e.currentTarget));

function desenharLista() {
  const lista = $('listaTelas');
  lista.replaceChildren();
  if (!estado.telas.length) {
    lista.append(h('p', { class: 'vazio' }, 'Nenhuma tela ainda. Crie a primeira acima.'));
    return;
  }
  for (const t of estado.telas) {
    const link = linkTv(t.codigo);
    lista.append(
      h(
        'div',
        { class: 'cartao tela' },
        h(
          'div',
          { class: 'info' },
          h('h3', {}, t.nome),
          h('div', {}, 'Código: ', h('span', { class: 'codigo' }, t.codigo)),
          h('a', { class: 'link-tv', href: link, target: '_blank', rel: 'noopener noreferrer' }, link),
          h(
            'div',
            { class: 'acoes' },
            h('button', { class: 'botao principal pequeno', type: 'button', onclick: () => abrirEditor(t.codigo) }, 'Editar'),
            h('button', { class: 'botao pequeno', type: 'button', onclick: (e) => copiar(link, e.currentTarget) }, 'Copiar link'),
            h('button', { class: 'botao pequeno', type: 'button', onclick: () => renomear(t) }, 'Renomear'),
            h('button', { class: 'botao pequeno perigo', type: 'button', onclick: () => excluir(t) }, 'Excluir')
          )
        ),
        h('div', { class: 'qr', title: 'Aponte a câmera do celular para abrir o link' }, qrSvg(link, 120))
      )
    );
  }
}

async function copiar(texto, botao) {
  try {
    await navigator.clipboard.writeText(texto);
    const antes = botao.textContent;
    botao.textContent = 'Copiado!';
    setTimeout(() => (botao.textContent = antes), 1500);
  } catch {
    prompt('Copie o link:', texto);
  }
}

$('formNova').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const t = await api('POST', '/api/telas', { nome: $('nomeNova').value });
    $('nomeNova').value = '';
    await abrirEditor(t.codigo);
  } catch (err) {
    mensagem($('msgLista'), err.message);
  }
});

async function renomear(t) {
  const nome = prompt('Novo nome da tela:', t.nome);
  if (!nome || !nome.trim()) return;
  try {
    await api('PUT', '/api/telas/' + t.codigo, { nome });
    await abrirLista();
  } catch (err) {
    mensagem($('msgLista'), err.message);
  }
}

async function excluir(t) {
  if (!confirm(`Excluir a tela "${t.nome}"? As TVs com o código ${t.codigo} deixarão de exibir.`)) return;
  try {
    await api('DELETE', '/api/telas/' + t.codigo);
    await abrirLista();
  } catch (err) {
    mensagem($('msgLista'), err.message);
  }
}

// ---------- editor ----------

async function abrirEditor(codigo) {
  try {
    estado.tela = await api('GET', '/api/telas/' + codigo);
  } catch (err) {
    mensagem($('msgLista'), err.message);
    return;
  }
  // Telas antigas: a marcação do item vale para todas as páginas.
  for (const item of estado.tela.itens) {
    if (item.imagem) for (const p of item.paginas) if (p.imagem === undefined) p.imagem = true;
    delete item.imagem;
  }
  estado.fotos = {};
  history.replaceState(null, '', '#tela=' + codigo);
  estado.sel = estado.tela.itens.length ? { item: 0, pagina: 0 } : null;
  $('editorNome').textContent = estado.tela.nome;
  preencherAjustes();
  status('✓ Tudo salvo', 'salvo');
  mostrar('telaEditor');
  desenharItens();
  atualizarPrevia();
  atualizarFotos();
}

// Horário da última foto de cada página em modo imagem (atualiza a cada minuto com o editor aberto).
async function atualizarFotos() {
  clearTimeout(estado.timerFotos);
  if (!estado.tela || $('telaEditor').hidden) return;
  const codigo = estado.tela.codigo;
  try {
    const { fotos } = await api('GET', '/api/telas/' + codigo + '/fotos');
    if (estado.tela && estado.tela.codigo === codigo) {
      estado.fotos = fotos;
      for (const el of document.querySelectorAll('.situacao-foto')) el.replaceWith(situacaoFoto(el.dataset.url));
    }
  } catch {
    // sem conexão: tenta de novo no próximo minuto
  }
  estado.timerFotos = setTimeout(atualizarFotos, 60000);
}

function situacaoFoto(url) {
  const em = estado.fotos && estado.fotos[url];
  let texto = '';
  let titulo = '';
  if (em) {
    const d = new Date(em);
    const hoje = d.toDateString() === new Date().toDateString();
    texto = '📷 ' + (hoje ? '' : d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) + ' ') + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    titulo = 'Horário da foto que a TV está mostrando.';
  } else if (estado.fotos && url in estado.fotos) {
    texto = '⏳ aguardando 1ª foto';
    titulo = 'O robô tira a foto em até 10 min (seg–sex, 7h–19h). Até lá, a TV mostra a página ao vivo.';
  }
  return h('span', { class: 'situacao-foto', 'data-url': url, title: titulo }, texto);
}

$('voltar').addEventListener('click', () => abrirLista());

$('reiniciarTvs').addEventListener('click', async () => {
  if (!confirm('Recarregar a página em todas as TVs desta tela? Elas reiniciam em até 1 minuto.')) return;
  await salvarAgora();
  try {
    await api('PUT', '/api/telas/' + estado.tela.codigo, { reiniciar: true });
    status('↻ Pedido enviado: as TVs reiniciam em até 1 minuto.', 'salvo');
  } catch (err) {
    status('✕ Não foi possível reiniciar: ' + err.message, 'erro');
  }
});

// Situação do salvamento, sempre visível no topo do editor.
function status(texto, tipo = '') {
  $('status').textContent = texto;
  $('status').className = 'status ' + tipo;
  $('salvarAgora').hidden = !(tipo === 'pendente' || tipo === 'erro');
}

function horaAgora() {
  return new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

function alterado() {
  estado.sujo = true;
  status('● Alterações ainda não salvas…', 'pendente');
  clearTimeout(estado.timerSalvar);
  estado.timerSalvar = setTimeout(salvarAgora, 800);
}

// Salva uma vez por vez; se algo mudou durante o envio, salva de novo em seguida.
async function salvarAgora() {
  clearTimeout(estado.timerSalvar);
  estado.timerSalvar = null;
  while (estado.salvando) await estado.salvando;
  if (!estado.sujo || !estado.tela) return true;
  estado.sujo = false;
  const { codigo, itens } = estado.tela;
  const opcoes = estado.tela.opcoes || {};
  status('⟳ Salvando…', 'pendente');
  let ok = true;
  estado.salvando = api('PUT', '/api/telas/' + codigo, { itens, opcoes })
    .then(() => {
      if (!estado.sujo) status(`✓ Tudo salvo às ${horaAgora()} · as TVs mostram em até 1 minuto`, 'salvo');
    })
    .catch((err) => {
      ok = false;
      estado.sujo = true;
      status('✕ Não foi salvo: ' + err.message + ' Tentando de novo…', 'erro');
      estado.timerSalvar = setTimeout(salvarAgora, 10000);
    });
  await estado.salvando;
  estado.salvando = null;
  if (ok && estado.sujo) return salvarAgora();
  return ok;
}

$('salvarAgora').addEventListener('click', () => salvarAgora());

window.addEventListener('beforeunload', (e) => {
  if (estado.sujo || estado.salvando) {
    salvarAgora();
    e.preventDefault();
  }
});

function selecionar(item, pagina) {
  estado.sel = { item, pagina };
  if (estado.sequencia) pararPrevia();
  desenharItens();
  atualizarPrevia();
}

function mover(i, delta) {
  const itens = estado.tela.itens;
  const j = i + delta;
  if (j < 0 || j >= itens.length) return;
  [itens[i], itens[j]] = [itens[j], itens[i]];
  if (estado.sel && estado.sel.item === i) estado.sel.item = j;
  else if (estado.sel && estado.sel.item === j) estado.sel.item = i;
  alterado();
  desenharItens();
}

function removerItem(i) {
  const item = estado.tela.itens[i];
  if (!confirm(`Remover "${item.nome}" desta tela?`)) return;
  estado.tela.itens.splice(i, 1);
  estado.sel = estado.tela.itens.length ? { item: Math.min(i, estado.tela.itens.length - 1), pagina: 0 } : null;
  alterado();
  desenharItens();
  atualizarPrevia();
}

function removerPagina(i, j) {
  estado.tela.itens[i].paginas.splice(j, 1);
  estado.sel = { item: i, pagina: Math.max(0, j - 1) };
  alterado();
  desenharItens();
  atualizarPrevia();
}

function numero(valor, padrao, min, max) {
  const n = Math.round(Number(valor));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : padrao;
}

function encurtar(url) {
  try {
    const u = new URL(url);
    return u.host + u.pathname; // host inclui a porta
  } catch {
    return url;
  }
}

// Interesses (temas) de uma página de notícias deste site: [] se a página não for de notícias.
function temasDaPagina(url) {
  try {
    const u = new URL(url);
    return u.pathname === '/noticias' ? u.searchParams.getAll('t') : null;
  } catch {
    return null;
  }
}

// Um editor de interesses por página de notícias: muda os temas sem precisar remover e criar de novo.
function editoresNoticias(item, i) {
  const editores = [];
  item.paginas.forEach((pg, j) => {
    const temas = temasDaPagina(pg.url);
    if (!temas) return;
    const campos = [0, 1, 2, 3].map((k) =>
      h('input', { class: 'temaEditar', type: 'text', maxLength: 60, value: temas[k] || '', placeholder: `Interesse ${k + 1}${k ? ' (opcional)' : ''}`, 'aria-label': `Interesse ${k + 1} da página ${j + 1}` })
    );
    const msg = h('p', { class: 'msg', role: 'alert' });
    editores.push(
      h(
        'form',
        {
          class: 'noticias-livre editar-noticias',
          onsubmit: (e) => {
            e.preventDefault();
            const caminho = modeloNoticias(campos.map((c) => c.value));
            if (!caminho) return mensagem(msg, 'Digite ao menos um interesse.');
            const novos = new URLSearchParams(caminho.split('?')[1]).getAll('t');
            if (item.nome.startsWith('Notícias: ')) item.nome = ('Notícias: ' + novos.join(', ')).slice(0, 80);
            pg.url = new URL(pg.url).origin + caminho;
            alterado();
            desenharItens();
            atualizarPrevia();
          }
        },
        h('span', { class: 'noticias-titulo' }, `Interesses da página ${j + 1} (até 4 quadrantes; clima: digite “clima: cidade”):`),
        h('div', { class: 'em-linha' }, campos[0], campos[1]),
        h('div', { class: 'em-linha' }, campos[2], campos[3], h('button', { class: 'botao pequeno', type: 'submit' }, 'Salvar interesses')),
        msg
      )
    );
  });
  return editores;
}

function desenharItens() {
  const lista = $('itens');
  lista.replaceChildren();
  const itens = estado.tela.itens;
  if (!itens.length) {
    lista.append(h('p', { class: 'cartao vazio' }, 'Esta tela ainda não tem dashboards. Cole um link abaixo para começar.'));
  }
  itens.forEach((item, i) => {
    const sel = estado.sel && estado.sel.item === i;
    const msgPagina = h('p', { class: 'msg', role: 'alert' });
    const entradaPagina = h('input', { type: 'url', placeholder: 'Cole o link de outra página do mesmo relatório', required: true });
    lista.append(
      h(
        'div',
        { class: 'cartao item' + (item.pausado ? ' pausado' : '') + (sel ? ' selecionado' : ''), 'data-item': i },
        h(
          'div',
          { class: 'item-topo' },
          h('span', { class: 'etiqueta ' + item.tipo }, TIPOS[item.tipo] || item.tipo),
          h('input', {
            class: 'nome',
            type: 'text',
            maxLength: 80,
            value: item.nome,
            'aria-label': 'Nome do item',
            oninput: (e) => {
              item.nome = e.target.value;
              alterado();
            }
          }),
          h('button', { class: 'botao icone', type: 'button', title: 'Subir', 'aria-label': 'Subir', disabled: i === 0, onclick: () => mover(i, -1) }, '↑'),
          h('button', { class: 'botao icone', type: 'button', title: 'Descer', 'aria-label': 'Descer', disabled: i === itens.length - 1, onclick: () => mover(i, 1) }, '↓'),
          h(
            'button',
            {
              class: 'botao pequeno',
              type: 'button',
              onclick: () => {
                item.pausado = !item.pausado;
                alterado();
                desenharItens();
              }
            },
            item.pausado ? '▶ Retomar' : '⏸ Pausar'
          ),
          h('button', { class: 'botao pequeno perigo', type: 'button', onclick: () => removerItem(i) }, 'Remover')
        ),
        h(
          'div',
          { class: 'item-opcoes' },
          item.pausado ? h('strong', {}, 'Pausado: não aparece na TV.') : null,
          item.paginas.every(redeInterna) ? null : h(
            'label',
            { class: 'modo-imagem', title: 'A TV mostra uma foto da página, tirada a cada 10 min (seg–sex, 7h–19h). Mais leve; sem tempo real.' },
            h('input', {
              type: 'checkbox',
              checked: item.paginas.every((p) => p.imagem),
              indeterminate: item.paginas.some((p) => p.imagem) && !item.paginas.every((p) => p.imagem),
              onchange: (e) => {
                for (const p of item.paginas) p.imagem = e.target.checked;
                alterado();
                desenharItens();
                salvarAgora().then(atualizarFotos);
              }
            }),
            ' Modo imagem em todas as páginas'
          ),
          h(
            'label',
            {},
            'Recarregar a cada ',
            h('input', {
              type: 'number',
              min: 5,
              max: 1440,
              value: item.recarregarMin,
              oninput: (e) => {
                if (e.target.value === '') return;
                item.recarregarMin = numero(e.target.value, 10, 5, 1440);
                alterado();
              },
              onchange: (e) => (e.target.value = item.recarregarMin)
            }),
            ' min'
          )
        ),
        h(
          'ol',
          { class: 'paginas' },
          item.paginas.map((pg, j) =>
            h(
              'li',
              { class: 'pagina' },
              h(
                'button',
                {
                  class: 'botao pequeno' + (sel && estado.sel.pagina === j ? ' ativo' : ''),
                  type: 'button',
                  title: 'Ver na prévia',
                  onclick: () => selecionar(i, j)
                },
                `Página ${j + 1}`
              ),
              h(
                'label',
                {},
                h('input', {
                  type: 'number',
                  min: 5,
                  max: 3600,
                  value: pg.segundos,
                  'aria-label': `Segundos na tela da página ${j + 1}`,
                  oninput: (e) => {
                    if (e.target.value === '') return;
                    pg.segundos = numero(e.target.value, 30, 5, 3600);
                    alterado();
                  },
                  onchange: (e) => (e.target.value = pg.segundos)
                }),
                ' s'
              ),
              redeInterna(pg) ? h('span', {}, 'Rede interna') : h(
                'label',
                { class: 'modo-imagem', title: 'Modo imagem: a TV mostra uma foto desta página, tirada a cada 10 min.' },
                h('input', {
                  type: 'checkbox',
                  checked: pg.imagem === true,
                  'aria-label': `Modo imagem da página ${j + 1}`,
                  onchange: (e) => {
                    pg.imagem = e.target.checked;
                    alterado();
                    desenharItens();
                    salvarAgora().then(atualizarFotos);
                  }
                }),
                ' Imagem'
              ),
              pg.imagem ? situacaoFoto(pg.url) : null,
              h('span', { class: 'url', title: pg.url }, encurtar(pg.url)),
              h(
                'button',
                {
                  class: 'botao icone perigo',
                  type: 'button',
                  title: 'Remover página',
                  'aria-label': `Remover página ${j + 1}`,
                  disabled: item.paginas.length === 1,
                  onclick: () => removerPagina(i, j)
                },
                '✕'
              )
            )
          )
        ),
        ...editoresNoticias(item, i),
        h(
          'form',
          {
            class: 'adicionar-pagina em-linha',
            onsubmit: (e) => {
              e.preventDefault();
              adicionarPagina(i, entradaPagina, msgPagina);
            }
          },
          entradaPagina,
          h('button', { class: 'botao pequeno', type: 'submit' }, 'Adicionar página')
        ),
        msgPagina,
        h('details', {}, h('summary', {}, 'Como copiar o link de cada página'), h('p', {}, AJUDA_PAGINA[item.tipo]))
      )
    );
  });
}

async function verificar(url, base) {
  return api('POST', '/api/verificar', { url, base });
}

$('formItem').addEventListener('submit', async (e) => {
  e.preventDefault();
  const entrada = $('linkItem');
  const msg = $('msgItem');
  mensagem(msg, 'Verificando o link…', 'aviso');
  try {
    const r = await verificar(entrada.value);
    if (!r.ok) return mensagem(msg, r.erro);
    estado.tela.itens.push({
      id: novoId(),
      tipo: r.tipo,
      nome: r.nome || TIPOS[r.tipo],
      recarregarMin: 10,
      pausado: false,
      paginas: [{ url: r.url, segundos: 30 }]
    });
    entrada.value = '';
    mensagem(msg, r.aviso || `✓ ${TIPOS[r.tipo]} adicionado. Para mostrar mais páginas, use “Adicionar página” no item.`, r.aviso ? 'aviso' : 'ok');
    alterado();
    selecionar(estado.tela.itens.length - 1, 0);
  } catch (err) {
    mensagem(msg, err.message);
  }
});

async function adicionarPagina(i, entrada, msg) {
  const item = estado.tela.itens[i];
  mensagem(msg, 'Verificando o link…', 'aviso');
  try {
    const r = await verificar(entrada.value, { tipo: item.tipo, url: item.paginas[0].url });
    if (!r.ok) return mensagem(msg, r.erro);
    if (r.tipo !== item.tipo) {
      return mensagem(msg, `Este link é de ${TIPOS[r.tipo]}, e este item é de ${TIPOS[item.tipo]}. Use “Adicionar dashboard”.`);
    }
    if (item.paginas.length >= 30) return mensagem(msg, 'Máximo de 30 páginas por item.');
    // Página nova entra em modo imagem quando todas as outras do item já estão.
    const imagem = item.paginas.every((p) => p.imagem) || undefined;
    item.paginas.push({ url: r.url, segundos: item.paginas[item.paginas.length - 1].segundos || 30, imagem });
    if (imagem) salvarAgora().then(atualizarFotos);
    alterado();
    selecionar(i, item.paginas.length - 1);
    const novoMsg = document.querySelector(`[data-item="${i}"] .msg`);
    if (novoMsg) mensagem(novoMsg, r.aviso || '✓ Página adicionada.', r.aviso ? 'aviso' : 'ok');
  } catch (err) {
    mensagem(msg, err.message);
  }
}

for (const m of MODELOS) {
  $('modelos').append(
    h(
      'button',
      {
        class: 'botao pequeno',
        type: 'button',
        onclick: () => {
          const url = m.url || location.origin + m.caminho; // modelos próprios ficam neste site
          estado.tela.itens.push({ id: novoId(), tipo: 'site', nome: m.nome, recarregarMin: 30, pausado: false, paginas: [{ url, segundos: 30 }] });
          mensagem($('msgItem'), `✓ ${m.nome} adicionado.`, 'ok');
          alterado();
          selecionar(estado.tela.itens.length - 1, 0);
        }
      },
      m.nome
    )
  );
}

// ---------- prévia ----------

const player = new window.PainelPlayer($('previaPalco'), {
  preparoMinimo: 1500, // prévia: troca rápida
  aoMostrar: (pg) => {
    if (estado.sequencia) {
      $('previaLegenda').textContent = `Sequência: ${pg.nome} – página ${pg.pagina + 1}`;
      document.querySelectorAll('.item').forEach((el) => el.classList.toggle('selecionado', Number(el.dataset.item) === pg.item));
    }
  },
  aoVazio: (vazio) => {
    $('previaVazia').hidden = !vazio;
    if (vazio) $('previaVazia').textContent = 'Nenhum item ativo para mostrar.';
  }
});

function ajustarEscala() {
  const moldura = $('previaMoldura');
  const largura = estado.emPe ? 1080 : 1920;
  const escala = moldura.clientWidth / largura;
  $('previaPalco').style.transform = `scale(${escala})`;
}
new ResizeObserver(ajustarEscala).observe($('previaMoldura'));

function pararPrevia() {
  player.parar();
  estado.sequencia = false;
  $('previaSequencia').textContent = '▶ Prévia da sequência';
}

function atualizarPrevia() {
  pararPrevia();
  const tela = estado.tela;
  const item = tela && estado.sel && tela.itens[estado.sel.item];
  const pg = item && item.paginas[estado.sel.pagina];
  $('previaVazia').hidden = !!pg;
  $('previaVazia').textContent = 'Selecione uma página para ver como fica na TV.';
  if (!pg) {
    $('previaLegenda').textContent = '';
    return;
  }
  $('previaLegenda').textContent = `${item.nome} – página ${estado.sel.pagina + 1}${item.pausado ? ' (pausado)' : ''}`;
  player.op.segundosFixos = null;
  player.definirLista([{ nome: item.nome, recarregarMin: item.recarregarMin, paginas: [pg] }]);
  player.iniciar();
}

$('previaSequencia').addEventListener('click', () => {
  if (estado.sequencia) {
    atualizarPrevia();
    desenharItens();
    return;
  }
  player.parar();
  estado.sequencia = true;
  $('previaSequencia').textContent = '■ Parar sequência';
  $('previaVazia').hidden = true;
  $('previaLegenda').textContent = 'Sequência: carregando…';
  player.op.segundosFixos = 5;
  player.definirLista(estado.tela.itens);
  player.iniciar();
});

function definirFormato(emPe) {
  estado.emPe = emPe;
  $('previaMoldura').classList.toggle('em-pe', emPe);
  $('formatoDeitada').classList.toggle('ativo', !emPe);
  $('formatoEmPe').classList.toggle('ativo', emPe);
  ajustarEscala();
}
$('formatoDeitada').addEventListener('click', () => definirFormato(false));
$('formatoEmPe').addEventListener('click', () => definirFormato(true));

// ---------- início ----------

(async () => {
  try {
    await api('GET', '/api/sessao');
  } catch {
    return; // api() já mostrou o login
  }
  const m = location.hash.match(/^#tela=([A-Z0-9]+)$/);
  if (m) await abrirEditor(m[1]);
  else await abrirLista();
})();

$('formCotacao').addEventListener('submit', (e) => {
  e.preventDefault();
  const r = modeloCotacao($('simboloCotacao').value, $('nomeCotacao').value);
  if (!r.ok) return mensagem($('msgItem'), r.erro);
  estado.tela.itens.push({ id: novoId(), tipo: 'site', nome: r.nome, recarregarMin: 30, pausado: false, paginas: [{ url: r.url, segundos: 30 }] });
  $('simboloCotacao').value = '';
  $('nomeCotacao').value = '';
  mensagem($('msgItem'), `✓ ${r.nome} adicionado. Confira na prévia se a cotação aparece.`, 'ok');
  alterado();
  selecionar(estado.tela.itens.length - 1, 0);
});

$('formNoticias').addEventListener('submit', (e) => {
  e.preventDefault();
  const caminho = modeloNoticias([...document.querySelectorAll('.temaNoticia')].map((i) => i.value));
  if (!caminho) return mensagem($('msgItem'), 'Digite ao menos um interesse.');
  const temas = [...new URLSearchParams(caminho.split('?')[1]).getAll('t')];
  const nome = 'Notícias: ' + temas.join(', ');
  estado.tela.itens.push({ id: novoId(), tipo: 'site', nome: nome.slice(0, 80), recarregarMin: 30, pausado: false, paginas: [{ url: location.origin + caminho, segundos: 30 }] });
  document.querySelectorAll('.temaNoticia').forEach((i) => (i.value = ''));
  mensagem($('msgItem'), `✓ ${nome} adicionado. Confira na prévia.`, 'ok');
  alterado();
  selecionar(estado.tela.itens.length - 1, 0);
});

// ---------- ajustes da TV (por tela) ----------

function preencherAjustes() {
  const o = estado.tela.opcoes || {};
  mostrarEstadoRegistro();
  $('textoRegistro').hidden = true;
  $('copiarRegistro').hidden = true;
  $('limparRegistro').hidden = true;
  $('opDireto').checked = o.direto === true;
  $('opPreparo').value = o.preparo ?? '';
  $('opQuadros').value = o.quadros ?? '';
  $('opLargura').value = o.largura ? String(o.largura) : '';
  $('ajustesTv').open = !!(o.direto || o.preparo !== undefined || o.quadros !== undefined || o.largura);
}

function lerAjustes() {
  const o = {};
  const atual = estado.tela.opcoes || {};
  if (atual.registroAte > Date.now()) o.registroAte = atual.registroAte;
  if ($('opDireto').checked) o.direto = true;
  if ($('opPreparo').value !== '') o.preparo = numero($('opPreparo').value, 15, 0, 120);
  if ($('opQuadros').value !== '') o.quadros = numero($('opQuadros').value, 8, 2, 12);
  if ($('opLargura').value) o.largura = Number($('opLargura').value);
  estado.tela.opcoes = o;
  alterado();
}

for (const id of ['opDireto', 'opPreparo', 'opQuadros', 'opLargura']) $(id).addEventListener('change', lerAjustes);

// ---------- registro (log) da TV ----------

function mostrarEstadoRegistro() {
  const ate = (estado.tela.opcoes || {}).registroAte;
  if (ate > Date.now()) {
    const hora = new Date(ate).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    mensagem($('estadoRegistro'), `● Gravando até ${hora}. As TVs começam a enviar em até 1 minuto (a cada 30 s).`, 'ok');
    $('gravarRegistro').textContent = 'Parar de gravar';
  } else {
    mensagem($('estadoRegistro'), '');
    $('gravarRegistro').textContent = 'Gravar registro por 1 hora';
  }
}

$('gravarRegistro').addEventListener('click', () => {
  const o = { ...(estado.tela.opcoes || {}) };
  if (o.registroAte > Date.now()) delete o.registroAte;
  else o.registroAte = Date.now() + 3600000;
  estado.tela.opcoes = o;
  alterado();
  mostrarEstadoRegistro();
});

async function carregarRegistro() {
  try {
    const { linhas } = await api('GET', '/api/registro/' + estado.tela.codigo);
    $('textoRegistro').textContent = linhas.length ? linhas.join('\n') : 'Nada gravado ainda. Ligue a gravação e espere 1 ou 2 minutos.';
    $('textoRegistro').hidden = false;
    $('copiarRegistro').hidden = !linhas.length;
    $('limparRegistro').hidden = !linhas.length;
    $('textoRegistro').scrollTop = $('textoRegistro').scrollHeight;
  } catch (err) {
    mensagem($('estadoRegistro'), err.message);
  }
}

$('verRegistro').addEventListener('click', carregarRegistro);
$('copiarRegistro').addEventListener('click', (e) => copiar($('textoRegistro').textContent, e.currentTarget));
$('limparRegistro').addEventListener('click', async () => {
  if (!confirm('Apagar o registro gravado desta tela?')) return;
  await api('DELETE', '/api/registro/' + estado.tela.codigo);
  await carregarRegistro();
});
