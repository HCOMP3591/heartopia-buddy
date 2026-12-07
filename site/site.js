(function () {
  'use strict';
  var LANGS = ['en', 'ko', 'zh', 'ja'];
  var dict = window.HB_I18N;
  var repo = (window.HB_SITE && window.HB_SITE.repo) || '';
  var hasRepo = repo && repo.indexOf('OWNER') === -1;
  var release = null;

  function pick() {
    var q = new URLSearchParams(location.search).get('lang');
    var saved = null;
    try { saved = localStorage.getItem('hb-lang'); } catch (e) { /* storage may be blocked */ }
    return [q, saved].filter(function (l) { return LANGS.indexOf(l) >= 0; })[0] || 'en';
  }

  function apply(lang) {
    var d = dict[lang];
    document.documentElement.lang = lang === 'zh' ? 'zh-CN' : lang;
    document.title = d['meta.title'];
    document.querySelectorAll('[data-i18n]').forEach(function (el) {
      var v = d[el.getAttribute('data-i18n')] || dict.en[el.getAttribute('data-i18n')];
      if (v != null) el.textContent = v;
    });
    document.querySelectorAll('.langs button').forEach(function (b) { b.classList.toggle('on', b.dataset.lang === lang); });
    document.getElementById('shot-hero').src = 'img/' + lang + '-tasks.png';
    curLang = lang;
    renderTour();
    renderVersion(lang);
  }

  // ---- feature tour (tour.js) ----
  var curLang = 'en', curTab = 'piano';
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function renderTour() {
    var T = (window.HB_TOUR || {})[curLang] || (window.HB_TOUR || {}).en;
    if (!T) return;
    document.getElementById('tour-title').textContent = T.title;
    document.getElementById('tour-sub').textContent = T.sub;
    var tabs = document.getElementById('tour-tabs');
    tabs.textContent = '';
    T.tabs.forEach(function (t) {
      var b = el('button', 'tt t-' + t.id + (t.id === curTab ? ' on' : ''));
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', t.id === curTab ? 'true' : 'false');
      b.appendChild(el('span', 'tti', t.icon));
      b.appendChild(el('span', null, t.name));
      b.addEventListener('click', function () { curTab = t.id; renderTour(); });
      tabs.appendChild(b);
    });
    var tab = T.tabs.filter(function (t) { return t.id === curTab; })[0] || T.tabs[0];
    var panel = document.getElementById('tour-panel');
    panel.textContent = '';
    panel.className = 'tour-panel p-' + tab.id;
    var side = el('div', 'tour-side');
    if (tab.img) {
      var f = el('div', 'frame');
      var img = el('img');
      img.src = 'img/' + curLang + '-' + tab.img + '.png';
      img.alt = tab.name;
      img.loading = 'lazy';
      f.appendChild(img);
      side.appendChild(f);
    } else {
      var mock = el('div', 'mock');
      mock.appendChild(el('img', 'mock-pill')).src = 'icon.png';
      mock.appendChild(el('div', 'mock-win'));
      side.appendChild(mock);
    }
    var list = el('ul', 'flist');
    tab.items.forEach(function (it, i) {
      var li = el('li');
      li.style.animationDelay = (i * 45) + 'ms';
      li.appendChild(el('span', 'fe', it[0]));
      var d = el('div');
      d.appendChild(el('b', null, it[1]));
      d.appendChild(el('p', null, it[2]));
      li.appendChild(d);
      list.appendChild(li);
    });
    panel.appendChild(side);
    panel.appendChild(list);
    var keys = document.getElementById('tour-keys');
    keys.textContent = '';
    T.keys.forEach(function (k) {
      var s = el('span', 'k');
      s.appendChild(el('kbd', null, k[0]));
      s.appendChild(document.createTextNode(' ' + k[1]));
      keys.appendChild(s);
    });
  }

  function renderVersion(lang) {
    var ver = document.getElementById('ver');
    if (!release) { ver.hidden = true; return; }
    ver.hidden = false;
    document.getElementById('vtxt').textContent = (dict[lang]['hero.version'] || dict.en['hero.version']).replace('{v}', release.tag);
  }

  function setLang(lang) {
    try { localStorage.setItem('hb-lang', lang); } catch (e) { /* ignore */ }
    apply(lang);
  }

  document.querySelectorAll('.langs button').forEach(function (b) { b.addEventListener('click', function () { setLang(b.dataset.lang); }); });

  var dl = document.getElementById('dl');
  var all = document.getElementById('all');
  var src = document.getElementById('src');
  if (hasRepo) {
    dl.href = 'https://github.com/' + repo + '/releases/latest';
    all.href = 'https://github.com/' + repo + '/releases';
    src.href = 'https://github.com/' + repo;
    fetch('https://api.github.com/repos/' + repo + '/releases/latest')
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) {
        if (!j) return;
        var exe = (j.assets || []).filter(function (a) { return /\.exe$/i.test(a.name); })[0];
        release = { tag: j.tag_name };
        if (exe) dl.href = exe.browser_download_url;
        renderVersion(pick() === document.documentElement.lang ? pick() : document.documentElement.lang === 'zh-CN' ? 'zh' : document.documentElement.lang);
      })
      .catch(function () { /* the plain releases link still works */ });
  } else {
    document.getElementById('srcwrap').hidden = true;
  }
  apply(pick());
})();
