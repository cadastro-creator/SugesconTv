/* SugesconTv - tela de notícias e clima (/noticias?t=varejo&t=clima:%20Curitiba). Até 4 quadrantes; "clima: Cidade" vira um quadrante de clima. ES5 para TVs antigas. */
(function () {
  'use strict';

  var ATUALIZAR_MS = 15 * 60000;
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

  function quadroClima(slot) {
    var caixa = el('div', 'nt-caixa nt-clima');
    var d = slot.dados;
    caixa.appendChild(el('h2', 'nt-tema', 'Clima · ' + (d ? d.cidade : slot.cidade)));
    if (!d) {
      caixa.appendChild(el('div', 'nt-vazio', slot.falhou ? 'Clima indisponível (confira o nome da cidade).' : 'Carregando…'));
      return caixa;
    }
    var agora = el('div', 'nt-agora');
    agora.appendChild(el('span', 'nt-temp', graus(d.agora.temp)));
    var info = el('span', 'nt-agora-info');
    info.appendChild(el('span', 'nt-condicao', d.agora.texto));
    var detalhes = [];
    if (d.agora.sensacao !== null) detalhes.push('Sensação ' + graus(d.agora.sensacao));
    if (d.agora.umidade !== null) detalhes.push('Umidade ' + d.agora.umidade + '%');
    if (d.agora.vento !== null) detalhes.push('Vento ' + d.agora.vento + ' km/h');
    info.appendChild(el('span', 'nt-detalhes', detalhes.join(' · ')));
    agora.appendChild(info);
    caixa.appendChild(agora);
    var lista = el('ul', 'nt-lista');
    for (var i = 0; i < d.dias.length; i++) {
      var dia = d.dias[i];
      var li = el('li', 'nt-item nt-dia');
      li.appendChild(el('span', 'nt-dia-nome', i === 0 ? 'Hoje' : diaCurto(dia.data)));
      li.appendChild(el('span', 'nt-dia-texto', dia.texto));
      li.appendChild(el('span', 'nt-dia-temp', graus(dia.min) + ' / ' + graus(dia.max)));
      li.appendChild(el('span', 'nt-dia-chuva', dia.chuva === null ? '' : 'chuva ' + dia.chuva + '%'));
      lista.appendChild(li);
    }
    caixa.appendChild(lista);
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
        quadro.appendChild(quadroClima(slots[i]));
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

  function carregar() {
    atrasado = false;
    var consulta = '';
    var indices = [];
    var i;
    for (i = 0; i < slots.length; i++) {
      if (slots[i].tipo !== 'noticia') continue;
      consulta += (consulta ? '&' : '') + 't=' + encodeURIComponent(slots[i].tema);
      indices.push(i);
    }
    if (indices.length) {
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
        if (!dados) setTimeout(carregar, 60000);
      });
    }
    for (i = 0; i < slots.length; i++) {
      (function (s) {
        if (s.tipo !== 'clima') return;
        pedir('/api/clima?c=' + encodeURIComponent(s.cidade), function (dados) {
          if (dados) {
            s.dados = dados;
            s.falhou = false;
          } else if (!s.dados) {
            s.falhou = true;
          }
          marcar(dados);
          desenhar();
          if (!dados) setTimeout(carregar, 60000);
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
    carregar();
    setInterval(carregar, ATUALIZAR_MS);
  }
})();
