/* SugesconTv - tela de notícias e clima (/noticias?t=varejo&t=clima:%20Curitiba). Até 4 quadrantes; "clima: Cidade" vira um quadrante de clima. ES5 para TVs antigas. */
(function () {
  'use strict';

  var ATUALIZAR_MS = 15 * 60000; // notícias
  var CLIMA_MS = 5 * 60000; // clima (tempo quase real)
  var DIAS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
  var slots = []; // { tipo: 'noticia'|'clima', tema|cidade, dados, falhou }
  var atualizadoEm = null;
  var atrasado = false;

  function quadrantesDoEndereco() {
    var lista = [];
    var partes = window.location.search.replace(/^\?/, '').split('&');
    for (var i = 0; i < partes.length; i++) {
      var m = /^t=(.*)$/.exec(partes[i]);
      if (!m) continue;
      var v;
      try {
        v = decodeURIComponent(m[1].replace(/\+/g, ' '));
      } catch (e) {
        continue;
      }
      v = v.replace(/\s+/g, ' ').replace(/^ | $/g, '');
      if (!v || lista.length >= 4) continue;
      var c = /^clima\s*:\s*(.+)$/i.exec(v);
      lista.push(c ? { tipo: 'clima', cidade: c[1], dados: null, falhou: false } : { tipo: 'noticia', tema: v, dados: null, falhou: false });
    }
    return lista;
  }

  function el(tag, classe, texto) {
    var e = document.createElement(tag);
    if (classe) e.className = classe;
    if (texto !== undefined) e.appendChild(document.createTextNode(texto));
    return e;
  }

  function dois(n) {
    return (n < 10 ? '0' : '') + n;
  }

  function hora(iso) {
    var d = new Date(iso);
    return dois(d.getHours()) + ':' + dois(d.getMinutes());
  }

  // "há 5 min", "há 3 h", "há 2 dias"
  function idade(iso) {
    if (!iso) return '';
    var min = Math.round((Date.now() - Date.parse(iso)) / 60000);
    if (isNaN(min)) return '';
    if (min < 2) return 'agora';
    if (min < 60) return 'há ' + min + ' min';
    if (min < 60 * 24) return 'há ' + Math.round(min / 60) + ' h';
    var dias = Math.round(min / 1440);
    return 'há ' + dias + (dias === 1 ? ' dia' : ' dias');
  }

  function limpar(no) {
    while (no.firstChild) no.removeChild(no.firstChild);
  }

  function graus(v) {
    return v === null || v === undefined ? '--' : v + '°';
  }

  // "2026-11-30" -> "seg 30/11" (sem fuso: lê os números direto)
  function diaCurto(data) {
    var p = String(data).split('-');
    var d = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
    return DIAS[d.getDay()] + ' ' + p[2] + '/' + p[1];
  }

  function quadroNoticias(slot, quantas) {
    var caixa = el('div', 'nt-caixa');
    caixa.appendChild(el('h2', 'nt-tema', slot.tema));
    var lista = el('ul', 'nt-lista');
    var itens = slot.dados ? slot.dados.itens.slice(0, quantas) : [];
    for (var j = 0; j < itens.length; j++) {
      var li = el('li', 'nt-item');
      li.appendChild(el('div', 'nt-titulo', itens[j].titulo));
      var meta = [itens[j].fonte, idade(itens[j].em)].filter(function (x) {
        return x;
      });
      if (meta.length) li.appendChild(el('div', 'nt-meta', meta.join(' · ')));
      lista.appendChild(li);
    }
    if (!itens.length) {
      var msg = slot.dados ? 'Sem notícias recentes sobre este tema.' : slot.falhou ? 'Notícias indisponíveis no momento.' : 'Carregando…';
      lista.appendChild(el('li', 'nt-vazio', msg));
    }
    caixa.appendChild(lista);
    return caixa;
  }

  var NS = 'http://www.w3.org/2000/svg';

  function svg(tag, atributos) {
    var e = document.createElementNS(NS, tag);
    for (var k in atributos) if (atributos.hasOwnProperty(k)) e.setAttribute(k, atributos[k]);
    return e;
  }

  // Ícone do tempo desenhado em SVG (códigos WMO do Open-Meteo). noite: lua em vez de sol.
  function icone(codigo, noite) {
    var raiz = svg('svg', { viewBox: '0 0 64 64', 'class': 'cl-icone' });
    var nuvem = 'M18 46a9 9 0 0 1-1-18 14 14 0 0 1 27-3 10.5 10.5 0 0 1 3 21z';
    var chuva = codigo >= 51 && codigo <= 67 || codigo >= 80 && codigo <= 82;
    var neve = codigo >= 71 && codigo <= 77 || codigo === 85 || codigo === 86;
    var raio = codigo >= 95;
    var neblina = codigo === 45 || codigo === 48;
    var nublado = codigo >= 2;
    var astro = codigo <= 2 || codigo === 80 || codigo === 81;
    var i;
    if (astro) {
      if (noite) {
        raiz.appendChild(svg('path', { d: 'M34 8a16 16 0 1 0 16 22A13 13 0 0 1 34 8z', fill: '#cdd9ff', transform: nublado ? 'translate(-6 -2)' : 'translate(0 6)' }));
      } else {
        var cx = nublado ? 24 : 32;
        var cy = nublado ? 24 : 32;
        raiz.appendChild(svg('circle', { cx: cx, cy: cy, r: nublado ? 9 : 12, fill: '#ffc83d' }));
        if (!nublado) {
          for (i = 0; i < 8; i++) {
            var ang = (i * Math.PI) / 4;
            raiz.appendChild(
              svg('line', { x1: 32 + Math.cos(ang) * 17, y1: 32 + Math.sin(ang) * 17, x2: 32 + Math.cos(ang) * 23, y2: 32 + Math.sin(ang) * 23, stroke: '#ffc83d', 'stroke-width': 3, 'stroke-linecap': 'round' })
            );
          }
        }
      }
    }
    if (nublado) {
      raiz.appendChild(svg('path', { d: nuvem, fill: codigo >= 61 || raio ? '#8d9bb0' : '#d5deea', transform: astro ? 'translate(3 3)' : '' }));
    }
    if (neblina) {
      for (i = 0; i < 3; i++) raiz.appendChild(svg('line', { x1: 14, y1: 50 + i * 5, x2: 50, y2: 50 + i * 5, stroke: '#aab6c7', 'stroke-width': 3, 'stroke-linecap': 'round' }));
    }
    if (chuva) {
      for (i = 0; i < 3; i++) raiz.appendChild(svg('line', { x1: 24 + i * 9, y1: 50, x2: 21 + i * 9, y2: 58, stroke: '#4fa8ff', 'stroke-width': 3, 'stroke-linecap': 'round' }));
    }
    if (neve) {
      for (i = 0; i < 3; i++) raiz.appendChild(svg('circle', { cx: 23 + i * 9, cy: 54, r: 2.5, fill: '#ffffff' }));
    }
    if (raio) {
      raiz.appendChild(svg('path', { d: 'M34 42l-8 13h6l-3 9 11-15h-6l4-7z', fill: '#ffd23f' }));
    }
    return raiz;
  }

  function dado(rotulo, valor) {
    var c = el('div', 'cl-dado');
    c.appendChild(el('span', 'cl-dado-rotulo', rotulo));
    c.appendChild(el('span', 'cl-dado-valor', valor));
    return c;
  }

  // Por hora: horário, ícone e temperatura; curva do calor; chance de chuva em cada horário.
  function graficoHoras(d, quantas) {
    var horas = d.horas.slice(0, quantas);
    var bloco = el('div', 'cl-horas');
    var titulo = el('div', 'cl-horas-titulo');
    titulo.appendChild(el('span', '', 'Por hora'));
    if (d.sol && d.sol.nascer && d.sol.por) {
      titulo.appendChild(el('span', 'cl-sol', 'Nascer do sol ' + d.sol.nascer + ' · Pôr do sol ' + d.sol.por));
    }
    bloco.appendChild(titulo);

    var topo = el('div', 'cl-faixa');
    var min = Infinity;
    var max = -Infinity;
    var k;
    for (k = 0; k < horas.length; k++) {
      var hh = horas[k];
      var c = el('div', 'cl-hora');
      c.appendChild(el('div', 'cl-hora-nome', k === 0 ? 'Agora' : hh.hora + ':00'));
      c.appendChild(icone(hh.codigo, hh.noite));
      c.appendChild(el('div', 'cl-hora-temp', graus(hh.temp)));
      topo.appendChild(c);
      if (hh.temp !== null) {
        if (hh.temp < min) min = hh.temp;
        if (hh.temp > max) max = hh.temp;
      }
    }
    bloco.appendChild(topo);

    // Curva da temperatura (estica para ocupar a altura que sobrar).
    var area = el('div', 'cl-curva');
    var L = 1000;
    var A = 300;
    var faixa = max - min || 1;
    var linha = '';
    for (k = 0; k < horas.length; k++) {
      var t = horas[k].temp === null ? min : horas[k].temp;
      var x = ((k + 0.5) / horas.length) * L;
      var y = A - 30 - ((t - min) / faixa) * (A - 60);
      linha += (k ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1);
    }
    var primeiroX = ((0.5 / horas.length) * L).toFixed(1);
    var ultimoX = (((horas.length - 0.5) / horas.length) * L).toFixed(1);
    var raiz = svg('svg', { viewBox: '0 0 ' + L + ' ' + A, preserveAspectRatio: 'none' });
    var defs = svg('defs', {});
    var grad = svg('linearGradient', { id: 'cl-calor', x1: '0', y1: '0', x2: '0', y2: '1' });
    grad.appendChild(svg('stop', { offset: '0', 'stop-color': '#ff8a5c', 'stop-opacity': '0.6' }));
    grad.appendChild(svg('stop', { offset: '1', 'stop-color': '#4f9cff', 'stop-opacity': '0.08' }));
    defs.appendChild(grad);
    raiz.appendChild(defs);
    for (k = 1; k < horas.length; k++) {
      var gx = ((k / horas.length) * L).toFixed(1);
      raiz.appendChild(svg('line', { x1: gx, y1: 0, x2: gx, y2: A, stroke: '#1c2633', 'stroke-width': 1, 'vector-effect': 'non-scaling-stroke' }));
    }
    raiz.appendChild(svg('path', { d: linha + 'L' + ultimoX + ' ' + A + 'L' + primeiroX + ' ' + A + 'Z', fill: 'url(#cl-calor)' }));
    raiz.appendChild(svg('path', { d: linha, fill: 'none', stroke: '#ffb07c', 'stroke-width': 3, 'vector-effect': 'non-scaling-stroke', 'stroke-linejoin': 'round' }));
    area.appendChild(raiz);
    area.appendChild(el('div', 'cl-curva-max', 'máx ' + graus(max === -Infinity ? null : max)));
    area.appendChild(el('div', 'cl-curva-min', 'mín ' + graus(min === Infinity ? null : min)));
    bloco.appendChild(area);

    // Chance de chuva por horário: quanto mais forte o azul, maior a chance.
    var chuva = el('div', 'cl-chuvas');
    for (k = 0; k < horas.length; k++) {
      var p = horas[k].chuva;
      var pil = el('div', 'cl-chuva', p === null || p === undefined ? '--' : p + '%');
      if (p !== null && p !== undefined) {
        pil.style.backgroundColor = 'rgba(79,168,255,' + (0.12 + (0.7 * p) / 100).toFixed(2) + ')';
        if (p >= 60) pil.className += ' cl-chuva-forte';
      }
      chuva.appendChild(pil);
    }
    var rot = el('div', 'cl-chuvas-titulo', 'Chance de chuva');
    bloco.appendChild(rot);
    bloco.appendChild(chuva);
    return bloco;
  }

  function quadroClima(slot, grande) {
    var caixa = el('div', 'nt-caixa nt-clima' + (grande ? ' cl-grande' : ''));
    var d = slot.dados;
    caixa.appendChild(el('h2', 'nt-tema', 'Clima · ' + (d ? d.cidade : slot.cidade)));
    if (!d) {
      caixa.appendChild(el('div', 'nt-vazio', slot.falhou ? 'Clima indisponível (confira o nome da cidade).' : 'Carregando…'));
      return caixa;
    }
    var a = d.agora;
    var topo = el('div', 'cl-atual');
    var esq = el('div', 'cl-atual-esq');
    var rotulo = a.fonte === 'estacao' && a.medidoEm
      ? 'Medido às ' + hora(a.medidoEm) + ' · ' + a.estacao + (a.distanciaKm ? ' (' + a.distanciaKm + ' km)' : '')
      : 'Clima atual · ' + hora(d.atualizadoEm) + ' (previsão)';
    esq.appendChild(el('div', 'cl-rotulo', rotulo));
    var linha = el('div', 'cl-linha');
    linha.appendChild(icone(a.codigo, a.noite));
    var temp = el('span', 'cl-temp', a.temp === null ? '--' : String(a.temp));
    temp.appendChild(el('span', 'cl-grau', '°C'));
    linha.appendChild(temp);
    esq.appendChild(linha);
    esq.appendChild(el('div', 'cl-condicao', a.texto));
    topo.appendChild(esq);
    var dados = el('div', 'cl-dados');
    dados.appendChild(dado('Vento', a.vento === null ? '--' : a.vento + ' km/h'));
    dados.appendChild(dado('Umidade', a.umidade === null ? '--' : a.umidade + '%'));
    dados.appendChild(dado('Sensação', graus(a.sensacao)));
    dados.appendChild(dado('Visibilidade', a.visibilidadeKm === null || a.visibilidadeKm === undefined ? '--' : a.visibilidadeKm + ' km'));
    dados.appendChild(dado('Índice UV', a.uv === null || a.uv === undefined ? '--' : String(a.uv)));
    dados.appendChild(dado('Pressão', a.pressao === null || a.pressao === undefined ? '--' : a.pressao + ' mb'));
    dados.appendChild(dado('Ponto de orvalho', graus(a.orvalho)));
    topo.appendChild(dados);
    caixa.appendChild(topo);

    var dias = el('div', 'cl-dias');
    for (var i = 0; i < d.dias.length; i++) {
      var dia = d.dias[i];
      var ehHoje = dia.data === d.hoje;
      var cartao = el('div', 'cl-dia' + (ehHoje ? ' cl-hoje' : ''));
      var nome = ehHoje ? 'Hoje' : i === 0 ? 'Ontem' : diaCurto(dia.data);
      cartao.appendChild(el('div', 'cl-dia-nome', nome));
      cartao.appendChild(icone(dia.codigo, false));
      var tt = el('div', 'cl-dia-temp');
      tt.appendChild(el('span', 'cl-max', graus(dia.max)));
      tt.appendChild(el('span', 'cl-min', graus(dia.min)));
      cartao.appendChild(tt);
      if (dia.chuva !== null && dia.chuva !== undefined) cartao.appendChild(el('div', 'cl-dia-chuva', 'chuva ' + dia.chuva + '%'));
      dias.appendChild(cartao);
    }
    caixa.appendChild(dias);

    var emPe = window.innerHeight > window.innerWidth;
    if (d.horas && d.horas.length) caixa.appendChild(graficoHoras(d, grande && !emPe ? 12 : grande ? 8 : 6));
    return caixa;
  }

  function desenhar() {
    var area = document.getElementById('quadros');
    limpar(area);
    var n = slots.length;
    area.className = 'nt-quadros nt-n' + n;
    var emPe = window.innerHeight > window.innerWidth;
    var quantas = emPe ? [0, 8, 6, 4, 3][n] : [0, 8, 6, 5, 5][n];
    var temNoticia = false;
    var temClima = false;
    for (var i = 0; i < n; i++) {
      var quadro = el('section', 'nt-quadro nt-q' + (i + 1));
      if (slots[i].tipo === 'clima') {
        temClima = true;
        quadro.appendChild(quadroClima(slots[i], n <= 2));
      } else {
        temNoticia = true;
        quadro.appendChild(quadroNoticias(slots[i], quantas));
      }
      area.appendChild(quadro);
    }
    var rodape = document.getElementById('rodape');
    limpar(rodape);
    var fontes = [];
    if (temNoticia) fontes.push('notícias: Google Notícias (últimos 7 dias)');
    if (temClima) fontes.push('clima: Open-Meteo');
    rodape.appendChild(document.createTextNode('Fonte ' + fontes.join(' · ') + (atualizadoEm ? ' · atualizado às ' + hora(atualizadoEm) : '')));
    if (atrasado) rodape.appendChild(el('span', 'nt-aviso', ' · últimos dados disponíveis'));
  }

  function pedir(url, fim) {
    var xhr = new XMLHttpRequest();
    xhr.open('GET', url, true);
    xhr.timeout = 20000;
    xhr.onreadystatechange = function () {
      if (xhr.readyState !== 4) return;
      if (xhr.status === 200) {
        try {
          fim(JSON.parse(xhr.responseText));
          return;
        } catch (e) {
          /* resposta inválida */
        }
      }
      fim(null);
    };
    xhr.send();
  }

  function marcar(dados) {
    if (dados) {
      atualizadoEm = dados.atualizadoEm;
      if (dados.atrasado) atrasado = true;
    }
  }

  function carregarNoticias() {
    var consulta = '';
    var indices = [];
    for (var i = 0; i < slots.length; i++) {
      if (slots[i].tipo !== 'noticia') continue;
      consulta += (consulta ? '&' : '') + 't=' + encodeURIComponent(slots[i].tema);
      indices.push(i);
    }
    if (!indices.length) return;
    pedir('/api/noticias?' + consulta, function (dados) {
      for (var k = 0; k < indices.length; k++) {
        var s = slots[indices[k]];
        var achado = null;
        if (dados) {
          for (var m = 0; m < dados.temas.length; m++) {
            if (dados.temas[m].tema.toLowerCase() === s.tema.toLowerCase()) achado = dados.temas[m];
          }
        }
        if (achado) {
          s.dados = achado;
          s.falhou = false;
        } else if (!s.dados) {
          s.falhou = true;
        }
      }
      marcar(dados);
      desenhar();
      if (!dados) setTimeout(carregarNoticias, 60000);
    });
  }

  function carregarClima() {
    for (var i = 0; i < slots.length; i++) {
      (function (s) {
        if (s.tipo !== 'clima') return;
        pedir('/api/clima?v=2&c=' + encodeURIComponent(s.cidade), function (dados) {
          if (dados) {
            s.dados = dados;
            s.falhou = false;
          } else if (!s.dados) {
            s.falhou = true;
          }
          marcar(dados);
          desenhar();
          if (!dados) setTimeout(carregarClima, 60000);
        });
      })(slots[i]);
    }
  }

  slots = quadrantesDoEndereco();
  if (!slots.length) {
    limpar(document.getElementById('rodape'));
    document.getElementById('rodape').appendChild(el('span', 'nt-aviso', 'Nenhum interesse informado. Use o painel para escolher.'));
  } else {
    desenhar();
    carregarNoticias();
    carregarClima();
    setInterval(carregarNoticias, ATUALIZAR_MS);
    setInterval(carregarClima, CLIMA_MS);
    setInterval(desenhar, 60000); // mantém "há X min" e o relógio em dia
  }
})();
