/* SugesconTv - tela de notícias (/noticias?t=varejo&t=materiais%20elétricos). Até 4 temas, um por quadrante. ES5 para TVs antigas. */
(function () {
  'use strict';

  var ATUALIZAR_MS = 15 * 60000;
  var ultimo = null;

  function temasDoEndereco() {
    var temas = [];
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
      if (v && temas.length < 4) temas.push(v);
    }
    return temas;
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

  function desenhar(dados) {
    var area = document.getElementById('quadros');
    limpar(area);
    var n = dados.temas.length;
    area.className = 'nt-quadros nt-n' + n;
    var emPe = window.innerHeight > window.innerWidth;
    var quantas = emPe ? [0, 8, 6, 4, 3][n] : [0, 8, 6, 5, 5][n];
    for (var i = 0; i < n; i++) {
      var t = dados.temas[i];
      var quadro = el('section', 'nt-quadro nt-q' + (i + 1));
      var caixa = el('div', 'nt-caixa');
      caixa.appendChild(el('h2', 'nt-tema', t.tema));
      var lista = el('ul', 'nt-lista');
      var itens = t.itens.slice(0, quantas);
      for (var j = 0; j < itens.length; j++) {
        var li = el('li', 'nt-item');
        li.appendChild(el('div', 'nt-titulo', itens[j].titulo));
        var meta = [itens[j].fonte, idade(itens[j].em)].filter(function (x) {
          return x;
        });
        if (meta.length) li.appendChild(el('div', 'nt-meta', meta.join(' · ')));
        lista.appendChild(li);
      }
      if (!itens.length) lista.appendChild(el('li', 'nt-vazio', 'Sem notícias recentes sobre este tema.'));
      caixa.appendChild(lista);
      quadro.appendChild(caixa);
      area.appendChild(quadro);
    }
    var rodape = document.getElementById('rodape');
    limpar(rodape);
    rodape.appendChild(document.createTextNode('Fonte: Google Notícias · últimos 7 dias · atualizado às ' + hora(dados.atualizadoEm)));
    if (dados.atrasado) rodape.appendChild(el('span', 'nt-aviso', ' · últimas notícias disponíveis'));
  }

  function aviso(texto) {
    if (ultimo) return;
    var rodape = document.getElementById('rodape');
    limpar(rodape);
    rodape.appendChild(el('span', 'nt-aviso', texto));
  }

  function buscar() {
    var temas = temasDoEndereco();
    if (!temas.length) {
      aviso('Nenhum tema informado. Use o painel para escolher os interesses.');
      return;
    }
    var consulta = '';
    for (var i = 0; i < temas.length; i++) consulta += (i ? '&' : '') + 't=' + encodeURIComponent(temas[i]);
    var xhr = new XMLHttpRequest();
    xhr.open('GET', '/api/noticias?' + consulta, true);
    xhr.timeout = 20000;
    xhr.onreadystatechange = function () {
      if (xhr.readyState !== 4) return;
      if (xhr.status === 200) {
        try {
          ultimo = JSON.parse(xhr.responseText);
          desenhar(ultimo);
          return;
        } catch (e) {
          /* resposta inválida */
        }
      }
      aviso('Notícias indisponíveis no momento. Tentando de novo…');
      setTimeout(buscar, 60000);
    };
    xhr.send();
  }

  buscar();
  setInterval(buscar, ATUALIZAR_MS);
})();
