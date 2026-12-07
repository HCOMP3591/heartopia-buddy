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
    document.getElementById('shot-tasks').src = 'img/' + lang + '-tasks.png';
    document.getElementById('shot-piano').src = 'img/' + lang + '-piano.png';
    document.getElementById('shot-pixel').src = 'img/' + lang + '-pixel.png';
    renderVersion(lang);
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
