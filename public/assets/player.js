/* SugesconTv - reprodutor de páginas em sequência.
 * JavaScript ES5 (funciona em navegadores de TV antigos). Usado pela TV e pela prévia do painel.
 *
 * Cada página fica carregada num iframe próprio (dados já baixados), escondido e sem
 * ser desenhado, para poupar a memória de vídeo da TV. Nos últimos segundos da página
 * atual (o tempo mínimo de preparo), a seguinte passa a ser desenhada por trás dela
 * ("preparando"), para os gráficos montarem sem disputar a TV o tempo todo com a atual
 * (importante para páginas pesadas, como 3D). Ela só aparece depois desse tempo de
 * preparo (se preciso, a atual fica um pouco mais). Na troca, a atual some suavemente.
 * As páginas seguintes são pré-carregadas uma de cada vez, e a recarga a cada X minutos
 * é feita numa cópia escondida que só substitui a antiga quando estiver pronta.
 *
 * var p = new PainelPlayer(elemento, opcoes);
 * p.definirLista(itens);  // itens no formato da API
 * p.iniciar(); p.parar();
 *
 * opcoes:
 *   segundosFixos: número - ignora o tempo de cada página (prévia acelerada)
 *   maxQuadros: número - máximo de páginas mantidas carregadas (padrão 8, mínimo 2)
 *   preparoMinimo: ms - tempo mínimo desenhando escondida antes de aparecer (padrão 15000)
 *   direto: true - modo direto: abre cada página na hora, na frente, sem pré-carregar nem
 *           esconder (igual a abrir o link num navegador). Para sites que não montam escondidos.
 *   offline: function() -> true quando sem conexão (só gira entre páginas já carregadas)
 *   aoMostrar: function(pagina) - chamada quando uma página aparece
 *   aoVazio: function(vazio) - chamada quando a lista fica vazia/deixa de estar
 *   aoEvento: function(texto) - registro do que acontece (para o log da TV)
 *   mostrarLocal: function(url) - abre no app a página da rede interna ('' fecha). Sem ela
 *           (navegador, prévia, app antigo) aparece só o aviso.
 */
(function (global) {
  'use strict';

  var TEMPO_CARGA_MS = 25000;
  var TRANSICAO_MS = 900;
  var VERIFICAR_RECARGA_MS = 30000;
  var LIMITE_PADRAO = 8;
  var PREPARO_PADRAO_MS = 15000; // tempo mínimo desenhando escondida antes de aparecer
  var PREPARO_INICIAL_MAX_MS = 8000; // primeira página (tela coberta por "Carregando…")
  var PREPARO_RECARGA_MIN_MS = 20000; // cópia nova da página que está na tela
  var TEMPO_RECARGA_MS = 120000; // a cópia escondida pode demorar (TV lenta); não há pressa
  var RECARGA_MINIMA_MS = 5 * 60000; // recarregar mais que isso só sobrecarrega a TV

  function agora() {
    return new Date().getTime();
  }

  // Cria o iframe já com o endereço, antes de entrar na página (evita o "load" do about:blank).
  function novoIframe(palco, url, aoCarregar, sonda) {
    var el = document.createElement('iframe');
    el.className = 'pnt-quadro';
    el.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-popups-to-escape-sandbox');
    // O YouTube recusa a incorporação (erro 153) se não receber a origem; só ele recebe.
    el.setAttribute('referrerpolicy', /^https:\/\/www\.youtube\.com\/embed\//.test(url) ? 'strict-origin-when-cross-origin' : 'no-referrer');
    el.setAttribute('allow', 'autoplay; fullscreen');
    el.setAttribute('scrolling', 'no');
    el.setAttribute('frameborder', '0');
    el.setAttribute('tabindex', '-1');
    el.setAttribute('aria-hidden', 'true');
    el.onload = function () {
      el.onload = null;
      aoCarregar(el);
    };
    // Com o registro ligado, o YouTube passa a informar a qualidade do vídeo (vai para o log da TV).
    var yt = /^https:\/\/www\.youtube\.com\/embed\//.test(url);
    el.src = yt && sonda ? url + '&enablejsapi=1&origin=' + encodeURIComponent(window.location.origin) : url;
    palco.appendChild(el);
    return el;
  }

  // Páginas da rede interna (IP 10.x, 172.16–31.x ou 192.168.x) não cabem num iframe do site (http
  // ou certificado próprio são bloqueados): o app da TV as abre numa janela própria por cima. O quadro aqui é só o aviso que fica por baixo.
  function ehLocal(url) {
    return /^https?:\/\/(10(\.\d+){3}|192\.168(\.\d+){2}|172\.(1[6-9]|2\d|3[01])(\.\d+){2})(:\d+)?([\/?#]|$)/i.test(url);
  }

  function novoAvisoLocal(palco, url, noApp) {
    var el = document.createElement('div');
    el.className = 'pnt-quadro';
    var s = document.createElement('span');
    s.appendChild(
      document.createTextNode(
        noApp
          ? 'Abrindo ' + url + ' — se não aparecer, confira se o programa está ligado e se a TV está na mesma rede.'
          : 'Página da rede interna (' + url + '): aparece só no app SugesconTv atualizado, na mesma rede.'
      )
    );
    el.appendChild(s);
    palco.appendChild(el);
    return el;
  }

  function removerIframe(el) {
    if (!el) return;
    el.onload = null;
    try {
      el.src = 'about:blank';
    } catch (e) {
      /* ignora */
    }
    if (el.parentNode) el.parentNode.removeChild(el);
  }

  function montarSequencia(itens, segundosFixos) {
    var seq = [];
    var i, j, item, pg;
    for (i = 0; itens && i < itens.length; i++) {
      item = itens[i];
      if (!item || item.pausado || !item.paginas) continue;
      for (j = 0; j < item.paginas.length; j++) {
        pg = item.paginas[j];
        if (!pg || !pg.url) continue;
        seq.push({
          // Modo imagem: mostra a foto da página (tirada de tempos em tempos), não o site ao vivo.
          url: pg.foto ? '/foto?c=' + pg.foto + '&u=' + encodeURIComponent(pg.url) : pg.url,
          segundos: segundosFixos || pg.segundos || 30,
          recarregarMs: (item.recarregarMin || 10) * 60000,
          item: i,
          pagina: j,
          nome: item.nome
        });
      }
    }
    return seq;
  }

  function assinatura(seq) {
    var partes = [];
    for (var i = 0; i < seq.length; i++) partes.push(seq[i].url + '|' + seq[i].segundos + '|' + seq[i].recarregarMs);
    return partes.join('\n');
  }

  function PainelPlayer(palco, opcoes) {
    this.palco = palco;
    this.op = opcoes || {};
    this.limite = Math.max(2, this.op.maxQuadros || LIMITE_PADRAO);
    this.preparoMin = this.op.preparoMinimo >= 0 ? this.op.preparoMinimo : PREPARO_PADRAO_MS;
    this.direto = !!this.op.direto;
    if (this.direto) this.limite = 2;
    this.seq = [];
    this.pendente = null;
    this.pos = -1;
    this.rodando = false;
    this.quadros = {}; // url -> { url, el, pronto, inicioCarga, carregadoEm, mostradoEm, recarregarMs, novo }
    this.visivel = null;
    this.esperando = null;
    this.timerPagina = null;
    this.timerEspera = null;
    this.timerRecarga = null;
    this.timerPreparo = null;
  }

  PainelPlayer.montarSequencia = montarSequencia;

  // Novas listas são aplicadas ao fim da página atual.
  PainelPlayer.prototype.definirLista = function (itens) {
    var seq = montarSequencia(itens, this.op.segundosFixos);
    if (!this.rodando || this.pos < 0) {
      this.seq = seq;
      this.pendente = null;
      if (this.rodando) this._agendar(0);
      return;
    }
    if (assinatura(seq) !== assinatura(this.seq)) this.pendente = seq;
  };

  PainelPlayer.prototype.iniciar = function () {
    var self = this;
    this.rodando = true;
    this.pos = -1;
    this._agendar(0);
    clearInterval(this.timerRecarga);
    this.timerRecarga = setInterval(function () {
      self._verificarRecargas();
    }, VERIFICAR_RECARGA_MS);
  };

  PainelPlayer.prototype.parar = function () {
    this.rodando = false;
    clearTimeout(this.timerPagina);
    clearTimeout(this.timerEspera);
    clearInterval(this.timerRecarga);
    clearTimeout(this.timerPreparo);
    for (var url in this.quadros) {
      if (this.quadros.hasOwnProperty(url)) this._descartar(this.quadros[url]);
    }
    this.quadros = {};
    this.visivel = null;
    this.esperando = null;
    this.pos = -1;
    this._local('');
  };

  // Vídeos do YouTube congelam quando a TV desliga/liga com o app aberto (a página fica oculta e o
  // vídeo pausa, sem controles para retomar). Ao voltar, recarrega só os iframes do YouTube.
  PainelPlayer.prototype.reanimarVideos = function () {
    for (var url in this.quadros) {
      if (!this.quadros.hasOwnProperty(url) || !/^https:\/\/www\.youtube\.com\/embed\//.test(url)) continue;
      var q = this.quadros[url];
      if (!q.el || q.novo) continue;
      this._ev('video-reanimado', url);
      try {
        q.el.src = url;
      } catch (e) {}
    }
  };

  PainelPlayer.prototype._local = function (url) {
    if (this.op.mostrarLocal) this.op.mostrarLocal(url);
  };

  PainelPlayer.prototype._ev = function (tipo, url, extra) {
    if (this.op.aoEvento) this.op.aoEvento(tipo + ' ' + (url || '').slice(0, 120) + (extra ? ' ' + extra : ''));
  };

  PainelPlayer.prototype._agendar = function (ms) {
    var self = this;
    clearTimeout(this.timerPagina);
    this.timerPagina = setTimeout(function () {
      self._avancar();
    }, ms);
  };

  PainelPlayer.prototype._offline = function () {
    return !!(this.op.offline && this.op.offline());
  };

  PainelPlayer.prototype._naSequencia = function (url) {
    for (var i = 0; i < this.seq.length; i++) if (this.seq[i].url === url) return true;
    return false;
  };

  PainelPlayer.prototype._contar = function () {
    var n = 0;
    for (var url in this.quadros) if (this.quadros.hasOwnProperty(url)) n++;
    return n;
  };

  PainelPlayer.prototype._descartar = function (q) {
    this._ev('descartada', q.url);
    if (this.visivel === q && ehLocal(q.url)) this._local('');
    removerIframe(q.el);
    removerIframe(q.novo);
    q.el = null;
    q.novo = null;
    q.pronto = false;
    if (this.quadros[q.url] === q) delete this.quadros[q.url];
  };

  // Libera a página carregada há mais tempo sem aparecer (para respeitar o limite de memória).
  PainelPlayer.prototype._liberarUma = function () {
    var escolhido = null;
    for (var url in this.quadros) {
      if (!this.quadros.hasOwnProperty(url)) continue;
      var q = this.quadros[url];
      if (q === this.visivel || q === this.esperando) continue;
      if (!escolhido || q.mostradoEm < escolhido.mostradoEm) escolhido = q;
    }
    if (escolhido) this._descartar(escolhido);
  };

  PainelPlayer.prototype._carregar = function (q) {
    var self = this;
    q.pronto = false;
    q.inicioCarga = agora();
    this._ev('carregando', q.url);
    if (ehLocal(q.url)) {
      q.el = novoAvisoLocal(this.palco, q.url, !!this.op.mostrarLocal);
      q.el.className += ' pnt-local';
      q.pronto = true;
      q.carregadoEm = agora();
      return;
    }
    q.el = novoIframe(this.palco, q.url, function (el) {
      if (q.el !== el || !self.rodando) return;
      q.pronto = true;
      q.carregadoEm = agora();
      self._ev('carregou', q.url, 'em ' + ((q.carregadoEm - q.inicioCarga) / 1000).toFixed(1) + ' s');
      if (self.esperando === q) self._mostrarPreparada(q, self.posEsperada);
      else if (self._ehProxima(q) && self.prepararJa) self._preparar(q); // já está na hora de preparar
      self._preaquecer();
    }, this.op.sondaYoutube && this.op.sondaYoutube());
  };

  // Obtém (ou começa a carregar) o quadro de uma página da sequência.
  PainelPlayer.prototype._quadro = function (pg) {
    var q = this.quadros[pg.url];
    if (!q) {
      if (this._contar() >= this.limite) this._liberarUma();
      q = { url: pg.url, el: null, novo: null, pronto: false, inicioCarga: 0, carregadoEm: 0, mostradoEm: 0, recarregarMs: pg.recarregarMs };
      this.quadros[pg.url] = q;
      this._carregar(q);
    }
    q.recarregarMs = pg.recarregarMs;
    return q;
  };

  // Pré-carrega a próxima página ainda não carregada, uma de cada vez.
  PainelPlayer.prototype._preaquecer = function () {
    if (this.direto || !this.rodando || this._offline() || !this.seq.length) return;
    var url, i, pg;
    for (url in this.quadros) {
      if (this.quadros.hasOwnProperty(url) && !this.quadros[url].pronto) return; // já há uma carregando
    }
    if (this._contar() >= this.limite) return;
    for (i = 1; i <= this.seq.length; i++) {
      pg = this.seq[(Math.max(this.pos, 0) + i) % this.seq.length];
      if (!this.quadros[pg.url]) {
        this._quadro(pg);
        return;
      }
    }
  };

  // Recarga em segundo plano: carrega uma cópia escondida e troca quando estiver pronta.
  PainelPlayer.prototype._recarregar = function (q) {
    var self = this;
    if (q.novo || !q.el) return;
    if (ehLocal(q.url)) {
      q.ultimaRecarga = agora();
      // Escondida não precisa: o app abre de novo a cada exibição.
      if (this.visivel === q) this._local(q.url);
      return;
    }
    this._ev('recarregando', q.url);
    q.ultimaRecarga = agora();
    var limiteTempo = setTimeout(function () {
      if (q.novo === novo) {
        // Não deu: mantém a cópia atual e só tenta de novo no próximo intervalo.
        self._ev('recarga-desistiu', q.url, 'depois de ' + TEMPO_RECARGA_MS / 1000 + ' s');
        removerIframe(novo);
        q.novo = null;
      }
    }, TEMPO_RECARGA_MS);
    function trocar(el) {
      if (q.novo !== el || !self.rodando) return;
      var antigo = q.el;
      q.el = el;
      q.novo = null;
      q.carregadoEm = agora();
      self._ev('recarregada', q.url);
      if (self.visivel === q) {
        el.className = 'pnt-quadro pnt-visivel';
        antigo.className = 'pnt-quadro pnt-saindo';
        setTimeout(function () {
          removerIframe(antigo);
        }, TRANSICAO_MS + 100);
      } else {
        el.className = antigo.className;
        if (/pnt-preparando/.test(el.className)) q.preparadoDesde = agora();
        removerIframe(antigo);
      }
    }
    var novo = novoIframe(this.palco, q.url, function (el) {
      clearTimeout(limiteTempo);
      if (q.novo !== el || !self.rodando) return;
      if (self.visivel === q) {
        // Na tela: desenha a cópia por trás e troca quando os gráficos já montaram.
        el.className = 'pnt-quadro pnt-preparando';
        setTimeout(function () {
          trocar(el);
        }, Math.max(self.preparoMin, PREPARO_RECARGA_MIN_MS));
      } else {
        trocar(el);
      }
    }, this.op.sondaYoutube && this.op.sondaYoutube());
    q.novo = novo;
  };

  PainelPlayer.prototype._verificarRecargas = function () {
    if (this.direto || !this.rodando || this._offline()) return; // no modo direto cada vez já abre de novo
    var maisAtrasado = null;
    var t = agora();
    for (var url in this.quadros) {
      if (!this.quadros.hasOwnProperty(url)) continue;
      var q = this.quadros[url];
      if (q.novo || !q.pronto) return; // uma carga/recarga de cada vez
      var intervalo = Math.max(q.recarregarMs, RECARGA_MINIMA_MS);
      var desde = Math.max(q.carregadoEm, q.ultimaRecarga || 0);
      if (t - desde < intervalo) continue;
      if (!maisAtrasado || desde < Math.max(maisAtrasado.carregadoEm, maisAtrasado.ultimaRecarga || 0)) maisAtrasado = q;
    }
    if (maisAtrasado) this._recarregar(maisAtrasado);
  };

  PainelPlayer.prototype._avancar = function () {
    if (!this.rodando) return;
    var url;
    if (this.pendente) {
      this.seq = this.pendente;
      this.pendente = null;
      for (url in this.quadros) {
        if (this.quadros.hasOwnProperty(url) && this.quadros[url] !== this.visivel && !this._naSequencia(url)) {
          this._descartar(this.quadros[url]);
        }
      }
    }
    if (this.op.aoVazio) this.op.aoVazio(this.seq.length === 0);
    var n = this.seq.length;
    if (!n) {
      if (this.visivel) this._descartar(this.visivel);
      this.visivel = null;
      this.pos = -1;
      this._agendar(5000);
      return;
    }
    var offline = this._offline();
    for (var t = 1; t <= n; t++) {
      var p = this.pos < 0 ? t - 1 : (this.pos + t) % n;
      var q = this.quadros[this.seq[p].url];
      // Sem conexão: só gira entre as páginas que já estão carregadas.
      if (offline && !ehLocal(this.seq[p].url) && !(q && q.pronto)) continue;
      this._mostrarQuandoPronta(p, 0);
      return;
    }
    this._agendar(10000);
  };

  PainelPlayer.prototype._mostrarQuandoPronta = function (p, tentativas) {
    var self = this;
    var n = this.seq.length;
    var q = this._quadro(this.seq[p]);
    if (ehLocal(q.url)) {
      this._exibir(q, p);
      return;
    }
    if (this.direto) {
      // Modo direto: mostra já, carregando na frente de quem olha.
      this._exibir(q, p);
      return;
    }
    if (q.pronto) {
      this._mostrarPreparada(q, p);
      return;
    }
    // Ainda carregando: a página atual continua na tela até a próxima ficar pronta.
    this.esperando = q;
    this.posEsperada = p;
    clearTimeout(this.timerEspera);
    this.timerEspera = setTimeout(function () {
      if (self.esperando !== q) return;
      self.esperando = null;
      // Não carregou em 25 s: descarta e pula para a próxima.
      self._ev('NAO-CARREGOU-25s', q.url);
      self._descartar(q);
      if (tentativas + 1 < n) self._mostrarQuandoPronta((p + 1) % n, tentativas + 1);
      else self._agendar(10000);
    }, Math.max(1000, TEMPO_CARGA_MS - (agora() - q.inicioCarga)));
  };

  PainelPlayer.prototype._ehProxima = function (q) {
    var seq = this.pendente || this.seq;
    if (!seq.length || !this.visivel) return false;
    var pg = seq[(this.pos + 1) % seq.length];
    return !!pg && pg.url === q.url && q !== this.visivel;
  };

  // Começa a desenhar a página por trás da atual (sem aparecer).
  PainelPlayer.prototype._preparar = function (q) {
    if (!q || !q.pronto || !q.el || q === this.visivel) return;
    if (ehLocal(q.url) || /pnt-preparando/.test(q.el.className)) return;
    q.el.className = 'pnt-quadro pnt-preparando';
    q.preparadoDesde = agora();
    this._ev('preparando', q.url);
  };

  // Só mostra a página depois do tempo mínimo desenhando por trás (gráficos já montados).
  // Enquanto isso, a página atual continua na tela.
  PainelPlayer.prototype._mostrarPreparada = function (q, p) {
    var self = this;
    if (q === this.visivel) {
      this._exibir(q, p);
      return;
    }
    this._preparar(q);
    var minimo = this.visivel ? this.preparoMin : Math.min(this.preparoMin, PREPARO_INICIAL_MAX_MS);
    var falta = minimo - (agora() - (q.preparadoDesde || agora()));
    if (falta <= 0) {
      this._exibir(q, p);
      return;
    }
    this.esperando = q;
    this.posEsperada = p;
    clearTimeout(this.timerEspera);
    this.timerEspera = setTimeout(function () {
      if (self.esperando === q && q.el) self._exibir(q, p);
    }, falta);
  };

  // Nos últimos segundos da atual, a seguinte começa a ser desenhada por trás.
  PainelPlayer.prototype._prepararProxima = function () {
    if (!this.rodando) return;
    if (this.direto) return;
    this.prepararJa = true;
    var seq = this.pendente || this.seq;
    if (!seq.length) return;
    var pg = seq[(this.pos + 1) % seq.length];
    var q = pg && this.quadros[pg.url];
    if (q) this._preparar(q);
  };

  PainelPlayer.prototype._exibir = function (q, p) {
    var self = this;
    clearTimeout(this.timerEspera);
    clearTimeout(this.timerPreparo);
    this.esperando = null;
    // Páginas que estavam sendo preparadas e não vão aparecer voltam a ficar escondidas.
    for (var url in this.quadros) {
      if (!this.quadros.hasOwnProperty(url)) continue;
      var outro = this.quadros[url];
      if (outro !== q && outro !== this.visivel && outro.el && /pnt-preparando/.test(outro.el.className)) {
        outro.el.className = 'pnt-quadro';
        outro.preparadoDesde = 0;
      }
    }
    var anterior = this.visivel;
    var pg = this.seq[p];
    this.pos = p;
    if (anterior !== q) {
      q.el.className = 'pnt-quadro pnt-visivel' + (ehLocal(q.url) ? ' pnt-local' : '');
      q.preparadoDesde = 0;
      this.visivel = q;
      this._local(ehLocal(q.url) ? q.url : '');
      if (anterior && anterior.el) {
        var el = anterior.el;
        var local = ehLocal(anterior.url) ? ' pnt-local' : '';
        el.className = 'pnt-quadro pnt-saindo' + local;
        setTimeout(function () {
          if (self.visivel === anterior || anterior.el !== el) return;
          if (!self.direto && self.quadros[anterior.url] === anterior && self._naSequencia(anterior.url)) {
            el.className = 'pnt-quadro' + local;
            if (self.prepararJa && self._ehProxima(anterior)) self._preparar(anterior);
          } else self._descartar(anterior);
        }, TRANSICAO_MS + 100);
      }
    }
    q.mostradoEm = agora();
    this._ev('exibindo', q.url, (this.direto ? '(direto) ' : '') + pg.segundos + ' s');
    if (this.op.aoMostrar) this.op.aoMostrar(pg);
    this._agendar(pg.segundos * 1000);
    // A próxima começa a ser desenhada por trás só nos últimos segundos desta.
    this.prepararJa = false;
    this.timerPreparo = setTimeout(function () {
      self._prepararProxima();
    }, Math.max(TRANSICAO_MS + 200, pg.segundos * 1000 - this.preparoMin));
    this._preaquecer();
  };

  global.PainelPlayer = PainelPlayer;
})(window);
