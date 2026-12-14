/* SEEDMAX — troca rápida entre módulos (Home / TSI / RASTREL).
 * Mantém TSI e RASTREL vivos em iframes (mesma origem) após a 1ª abertura;
 * trocar de módulo só mostra/oculta. Não toca em Firebase, ponte, regras ou dados.
 * Incluir com <script defer src="/portal/shell-modulos.js"></script> em /, /tsi/ e /rastrel/.
 * Versão versionada no repo (portal/shell-modulos.js), adaptada ao portal atual
 * (#portal-modulos, cartões .card.q/.t/.r filtrados por perfil via hidden).
 * Sem Navigation API (navegadores antigos) → não faz nada: comportamento atual.
 */
(function () {
  'use strict';
  if (!('navigation' in window)) return;

  var MODS = { '/tsi/': 'tsi', '/rastrel/': 'rastrel' };
  function modDe(p) { return MODS[p] || null; }
  function semParametros(u) { return !u.search; }
  function logadoEmAlgumApp() {
    try {
      var apps = (window.firebase && firebase.apps) || [];
      if (!apps.length) return true; // sem Firebase na página: a saída é sinalizada por "seedmax:sair"
      return apps.some(function (a) { try { return !!a.auth().currentUser; } catch (x) { return false; } });
    } catch (x) { return true; }
  }

  var dentroDoShell = false;
  try { dentroDoShell = window.top !== window && !!window.top.__smxShell; } catch (e) {}

  /* ---------- Papel 1: módulo carregado dentro do shell ---------- */
  if (dentroDoShell) {
    var shell = window.top.__smxShell;
    var meu = modDe(location.pathname);
    window.navigation.addEventListener('navigate', function (e) {
      if (e.navigationType === 'traverse' || e.destination.sameDocument || !e.cancelable) return;
      var u = new URL(e.destination.url);
      if (u.origin !== location.origin || !semParametros(u)) return;
      // Logout / sessão expirada: deixa seguir; o shell recarrega a página inteira
      // e a Home trata a saída como sempre (marca "seedmax:sair" → smSair()).
      try { if (sessionStorage.getItem('seedmax:sair')) return; } catch (x) { return; }
      // Usuário deslogado em todos os apps Firebase da página (o RASTREL usa app nomeado, não o [DEFAULT]).
      if (!logadoEmAlgumApp()) return;
      var alvo = modDe(u.pathname);
      if (u.pathname === '/' || (alvo && alvo !== meu)) {
        e.preventDefault();
        shell.ir(u.pathname === '/' ? '/' + u.hash : u.pathname);
      }
    });
    return;
  }

  /* ---------- Papel 2: shell na Home (topo, rota "/") ---------- */
  if (window.top !== window || location.pathname !== '/') return;

  var frames = {};
  var recusado = {};
  var atual = null;
  var caixa = null;

  function garantirCaixa() {
    if (caixa) return caixa;
    caixa = document.createElement('div');
    caixa.id = 'smx-shell';
    caixa.style.cssText = 'position:fixed;inset:0;z-index:2147483000;display:none;background:#0b1220';
    document.body.appendChild(caixa);
    return caixa;
  }

  function criarFrame(path) {
    var f = document.createElement('iframe');
    f.src = path;
    f.title = 'SEEDMAX ' + modDe(path).toUpperCase();
    f.setAttribute('allow', 'nfc; clipboard-read; clipboard-write; camera');
    f.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;border:0;display:none;background:#0b1220';
    f.addEventListener('load', function () {
      var p;
      try { p = f.contentWindow.location.pathname; } catch (x) { p = null; }
      if (p !== path && f.dataset.pre === '1') {
        // Pré-carga que saiu do módulo (sessão/ponte recusou): descarta em silêncio, sem tocar na Home.
        f.remove(); delete frames[path]; recusado[path] = true;
        return;
      }
      // Qualquer navegação para fora do próprio módulo (logout, login expirado, erro): recarga completa.
      if (p !== path) {
        var dest = '/';
        try { var l = f.contentWindow.location; dest = l.pathname + l.search + l.hash; } catch (x) {}
        location.replace(dest);
      }
    });
    garantirCaixa().appendChild(f);
    frames[path] = f;
    return f;
  }

  /* ---------- Só exibe o módulo depois que a ponte terminou ---------- */
  // A ponte (ponte-entrada.js) cobre o módulo com uma capa role="alert" (z-index máximo)
  // com "Entrando pelo SEEDMAX…" e a oculta (display:none) ao concluir. Aqui só observamos.
  var esperando = null, timerEspera = null, aviso = null;

  function capaDaPonte(f) {
    var d = f.contentDocument;
    if (!d || !d.body) return null;
    for (var i = 0; i < d.body.children.length; i++) {
      var e = d.body.children[i];
      if (e.getAttribute('role') === 'alert' && e.style.zIndex === '2147483647') return e;
    }
    return null;
  }
  function situacao(f) {
    var d;
    try { d = f.contentDocument; } catch (x) { return 'erro'; }
    // Iframe recém-criado ainda está em about:blank (já "complete" e sem capa): não conta.
    if (!d || d.location.pathname !== f.getAttribute('src') || d.readyState !== 'complete') return 'carregando';
    var c;
    try { c = capaDaPonte(f); } catch (x) { return 'erro'; }
    if (!c) return 'pronto';                       // módulo sem capa da ponte
    if (c.style.display === 'none') return 'pronto'; // ponte concluiu
    if (c.querySelector('a')) return 'erro';         // ponte mostrou erro: exibe como hoje
    return 'carregando';                             // "Entrando pelo SEEDMAX…"
  }
  function mostrarAviso(texto) {
    if (!aviso) {
      aviso = document.createElement('div');
      aviso.setAttribute('role', 'status');
      aviso.style.cssText = 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:2147483001;'
        + 'padding:8px 16px;border-radius:999px;background:rgba(11,18,32,.92);color:#e7eef8;'
        + 'font:500 14px/1.4 system-ui,sans-serif;box-shadow:0 4px 16px rgba(0,0,0,.35);pointer-events:none';
      document.body.appendChild(aviso);
    }
    aviso.textContent = texto;
    aviso.style.display = 'block';
  }
  function pararEspera() {
    esperando = null;
    if (timerEspera) { clearInterval(timerEspera); timerEspera = null; }
    if (aviso) aviso.style.display = 'none';
  }
  function aguardar(path) {
    pararEspera();
    esperando = path;
    mostrarAviso('Abrindo ' + modDe(path).toUpperCase() + '…');
    var t0 = Date.now();
    timerEspera = setInterval(function () {
      if (esperando !== path) return;
      var f = frames[path];
      if (!f) { pararEspera(); return; }
      if (situacao(f) !== 'carregando' || Date.now() - t0 > 20000) exibir(path);
    }, 50);
  }

  function mostrar(path) {
    if (path && modDe(path)) {
      var f = frames[path] || criarFrame(path);
      delete f.dataset.pre; // a partir daqui é um módulo aberto pelo usuário
      if (situacao(f) === 'carregando') { aguardar(path); return; } // tela atual continua visível
      exibir(path);
    } else {
      pararEspera();
      if (caixa) caixa.style.display = 'none';
      Object.keys(frames).forEach(function (k) { frames[k].style.display = 'none'; });
      document.documentElement.style.overflow = '';
      atual = null;
    }
  }

  function exibir(path) {
    pararEspera();
    var f = frames[path];
    if (!f) return;
    Object.keys(frames).forEach(function (k) { frames[k].style.display = (k === path) ? 'block' : 'none'; });
    garantirCaixa().style.display = 'block';
    document.documentElement.style.overflow = 'hidden';
    atual = path;
    try { f.contentWindow.focus(); } catch (x) {}
  }

  function ir(dest) {
    var u = new URL(dest, location.origin);
    var path = modDe(u.pathname) ? u.pathname : null;
    if (path === atual && !(path === null && esperando)) return; // já está aí (Home cancela uma espera)
    if (path && path === esperando) return;                     // já está abrindo esse módulo
    history.pushState({ smx: path }, '', path || ('/' + u.hash));
    mostrar(path);
    if (!path && u.hash) window.dispatchEvent(new HashChangeEvent('hashchange'));
  }

  window.__smxShell = { ir: ir };

  // Navegação saindo da Home para /tsi/ ou /rastrel/ (após a checagem de permissão já existente).
  window.navigation.addEventListener('navigate', function (e) {
    if (e.navigationType === 'traverse' || e.destination.sameDocument || !e.cancelable) return;
    var u = new URL(e.destination.url);
    if (u.origin !== location.origin || !semParametros(u) || !modDe(u.pathname)) return;
    e.preventDefault();
    ir(u.pathname);
  });

  // Voltar/avançar do navegador.
  window.addEventListener('popstate', function () {
    mostrar(modDe(location.pathname) ? location.pathname : null);
  });

  /* ---------- Pré-carga em segundo plano (oculta) ---------- */
  // Só depois do login validado e dos cards da Home montados: os cards já saem
  // filtrados pelo perfil (smxPermitidos), então módulo sem card = sem acesso = sem pré-carga.
  function usuarioHome() {
    try { return firebase.auth().currentUser; } catch (x) { return null; }
  }
  function liberados() {
    var c = document.getElementById('portal-modulos');
    // Só pré-carrega depois que o portal validou o perfil e mostrou os cartões:
    // cartão oculto (hidden) = sem acesso = sem pré-carga.
    if (!c || c.hidden) return [];
    // TSI fora da pré-carga (cota de leituras do projeto estoquetsi): abre só no clique e,
    // depois de aberto, continua em memória como os demais.
    var cartao = c.querySelector('.card.r');
    return (cartao && !cartao.hidden) ? ['/rastrel/'] : [];
  }
  var fila = null;
  function proximo() {
    if (!usuarioHome()) { fila = null; return; }
    var path = (fila || []).shift();
    if (!path) { fila = null; return; }
    if (frames[path] || recusado[path]) return proximo();
    var f = criarFrame(path);
    f.dataset.pre = '1';
    // Um módulo por vez, para não disputar rede/CPU com a Home.
    f.addEventListener('load', function () { ocioso(proximo); }, { once: true });
  }
  function ocioso(fn) { (window.requestIdleCallback || function (g) { return setTimeout(g, 300); })(fn, { timeout: 3000 }); }
  function tentarPreCarga() {
    if (fila || document.readyState !== 'complete' || !usuarioHome()) return;
    var c = navigator.connection;
    if (c && (c.saveData || /2g/.test(c.effectiveType || ''))) return;
    var l = liberados().filter(function (p) { return !frames[p] && !recusado[p]; });
    if (!l.length) return;
    fila = l;
    ocioso(proximo);
  }
  function descartarTudo() {
    mostrar(null);
    Object.keys(frames).forEach(function (k) { frames[k].remove(); delete frames[k]; });
    fila = null;
  }
  function vigiar() {
    var c = document.getElementById('portal-modulos');
    // O portal filtra os cartões por perfil mexendo em hidden: observar atributos.
    if (c) new MutationObserver(tentarPreCarga).observe(c, { attributes: true, attributeFilter: ['hidden'], subtree: true });
    try {
      firebase.auth().onAuthStateChanged(function (u) { if (u) tentarPreCarga(); else descartarTudo(); });
    } catch (x) {}
    tentarPreCarga();
  }
  if (document.readyState === 'complete') vigiar();
  else window.addEventListener('load', vigiar, { once: true });
})();
