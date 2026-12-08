(function () {
  'use strict';

  var IS_ZH = /^zh\b/i.test((navigator.language || (navigator.languages && navigator.languages[0]) || ''));

  var STRINGS = IS_ZH ? {
    lang: 'zh-CN',
    searchPlaceholder: '搜索或筛选…',
    toggleTheme: '切换深浅主题',
    luciSettings: 'LuCI 设置',
    emptyConfig: '配置中还没有服务或书签，请前往 LuCI → 服务 → Homepage 编辑 YAML。',
    matchHint: function (n) { return n + ' 项 · Enter 搜索'; },
    webSearchHint: 'Enter 网页搜索',
    fetchConfigErr: function (s) { return '无法加载 config.yaml (HTTP ' + s + ')'; },
    yamlParseErr: function (m) { return 'YAML 解析失败：' + m; },
    loadErr: function (m) { return '加载失败：' + m; }
  } : {
    lang: 'en',
    searchPlaceholder: 'Search or filter...',
    toggleTheme: 'Toggle light/dark theme',
    luciSettings: 'LuCI Settings',
    emptyConfig: 'No services or bookmarks configured yet. Open LuCI -> Services -> Homepage to edit YAML.',
    matchHint: function (n) { return n + (n === 1 ? ' match' : ' matches') + ' · Enter to search'; },
    webSearchHint: 'Enter for web search',
    fetchConfigErr: function (s) { return 'Failed to load config.yaml (HTTP ' + s + ')'; },
    yamlParseErr: function (m) { return 'YAML parse error: ' + m; },
    loadErr: function (m) { return 'Load error: ' + m; }
  };

  var MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  var SEARCH_PROVIDERS = {
    google: 'https://www.google.com/search?q=%s',
    bing: 'https://www.bing.com/search?q=%s',
    baidu: 'https://www.baidu.com/s?wd=%s',
    duckduckgo: 'https://duckduckgo.com/?q=%s'
  };

  var BADGE_COLORS = [
    '#3b82f6', '#6366f1', '#8b5cf6', '#ec4899',
    '#ef4444', '#f97316', '#10b981', '#06b6d4', '#0ea5e9'
  ];

  function hashColor(str) {
    var h = 0;
    for (var i = 0; i < str.length; i++) {
      h = ((h << 5) - h + str.charCodeAt(i)) | 0;
    }
    return BADGE_COLORS[Math.abs(h) % BADGE_COLORS.length];
  }

  function badgeText(name, abbr) {
    if (abbr) return String(abbr).slice(0, 3).toUpperCase();
    var clean = String(name || '?').trim();
    if (/^[A-Za-z0-9]/.test(clean)) {
      var parts = clean.split(/[\s_-]+/).filter(Boolean);
      if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
      return clean.slice(0, 2).toUpperCase();
    }
    return clean.slice(0, 2);
  }

  function makeBadge(name, abbr) {
    var span = document.createElement('span');
    span.className = 'icon-badge';
    span.style.background = hashColor(name || '?');
    span.textContent = badgeText(name, abbr);
    return span;
  }

  function resolveIconCandidates(icon, allowCdn) {
    if (!icon) return { type: 'none' };
    var raw = String(icon).trim();
    if (!raw) return { type: 'none' };
    if (/^https?:\/\//i.test(raw) || raw.indexOf('data:') === 0) {
      return { type: 'img', urls: [raw] };
    }
    if (raw.indexOf('/icons/') === 0) {
      return { type: 'img', urls: ['assets/icons/' + raw.slice('/icons/'.length)] };
    }
    if (raw.indexOf('/images/') === 0) {
      return { type: 'img', urls: ['assets/bg/' + raw.slice('/images/'.length)] };
    }
    if (raw.indexOf('/') >= 0) {
      return { type: 'img', urls: [raw.replace(/^\/+/, '')] };
    }
    if (/^sh-[A-Za-z0-9._-]+$/.test(raw)) {
      if (!allowCdn) return { type: 'none' };
      var shName = raw.slice(3).replace(/\.(svg|png|webp)$/i, '');
      return {
        type: 'img',
        urls: [
          'https://cdn.jsdelivr.net/gh/selfhst/icons/svg/' + shName + '.svg',
          'https://cdn.jsdelivr.net/gh/selfhst/icons/png/' + shName + '.png'
        ]
      };
    }
    if (/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(raw)) {
      if (!allowCdn) return { type: 'none' };
      var dashName = raw.replace(/\.(svg|png|webp)$/i, '');
      return {
        type: 'img',
        urls: [
          'https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/svg/' + dashName + '.svg',
          'https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/png/' + dashName + '.png',
          'https://cdn.jsdelivr.net/gh/selfhst/icons/svg/' + dashName + '.svg'
        ]
      };
    }
    return { type: 'emoji', text: raw };
  }

  function renderIcon(container, icon, name, abbr, allowCdn) {
    var spec = resolveIconCandidates(icon, allowCdn);
    if (spec.type === 'emoji') {
      container.textContent = spec.text;
      return;
    }
    if (spec.type === 'none') {
      container.appendChild(makeBadge(name, abbr));
      return;
    }
    var idx = 0;
    var img = document.createElement('img');
    img.alt = name || '';
    img.loading = 'lazy';
    img.decoding = 'async';
    img.onerror = function () {
      idx++;
      if (idx < spec.urls.length) {
        img.src = spec.urls[idx];
      } else {
        img.replaceWith(makeBadge(name, abbr));
      }
    };
    img.src = spec.urls[0];
    container.appendChild(img);
  }

  function shortHost(href) {
    try {
      var u = new URL(href);
      return u.host;
    } catch (e) {
      return String(href || '').replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
    }
  }

  function clamp(val, lo, hi, fallback) {
    var n = parseFloat(val);
    if (isNaN(n)) return fallback;
    return Math.min(hi, Math.max(lo, n));
  }

  function initLocale() {
    document.documentElement.lang = STRINGS.lang;
    var input = document.getElementById('search-input');
    if (input) input.placeholder = STRINGS.searchPlaceholder;
    var themeBtn = document.getElementById('theme-btn');
    if (themeBtn) themeBtn.title = STRINGS.toggleTheme;
    var luciBtn = document.getElementById('luci-btn');
    if (luciBtn) luciBtn.title = STRINGS.luciSettings;
  }

  function initClock() {
    var el = document.getElementById('site-clock');
    if (!el) return;
    function tick() {
      var d = new Date();
      var pad = function (n) { return n < 10 ? '0' + n : String(n); };
      var hhmm = pad(d.getHours()) + ':' + pad(d.getMinutes());
      el.textContent = IS_ZH
        ? ((d.getMonth() + 1) + '月' + d.getDate() + '日 ' + hhmm)
        : (MONTHS_EN[d.getMonth()] + ' ' + d.getDate() + ', ' + hhmm);
    }
    tick();
    setInterval(tick, 15000);
  }

  function applyTheme(themePref) {
    var stored = null;
    try { stored = localStorage.getItem('homepage_theme'); } catch (e) {}
    var mode = stored || themePref || 'dark';
    if (mode === 'auto') {
      mode = (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches) ? 'light' : 'dark';
    }
    document.documentElement.setAttribute('data-theme', mode === 'light' ? 'light' : 'dark');
  }

  var FAVICON_MIME = {
    svg: 'image/svg+xml',
    png: 'image/png',
    ico: 'image/x-icon',
    webp: 'image/webp',
    gif: 'image/gif',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg'
  };

  function resolveFavicon(s) {
    if (s.favicon_mode === 'upload' && s.favicon_upload && s.favicon_local !== false) {
      return 'assets/icons/' + encodeURIComponent(s.favicon_upload) + (s.favicon_v ? ('?v=' + encodeURIComponent(s.favicon_v)) : '');
    }
    if (s.favicon_mode === 'url' && s.favicon_url) {
      var raw = String(s.favicon_url).trim();
      if (/^(https?:\/\/|\/(?!\/)|data:image\/)/i.test(raw)) {
        return raw;
      }
    }
    return 'favicon.svg';
  }

  function guessFaviconType(href) {
    var dm = String(href || '').match(/^data:(image\/[A-Za-z0-9.+-]+)[;,]/i);
    if (dm) return dm[1].toLowerCase();
    var clean = String(href || '').split(/[?#]/)[0];
    var m = clean.match(/\.([A-Za-z0-9]+)$/);
    return m ? (FAVICON_MIME[m[1].toLowerCase()] || '') : '';
  }

  function applyFavicon(s) {
    var href = resolveFavicon(s);
    var mime = guessFaviconType(href);
    var link = document.getElementById('site-favicon') || document.querySelector('link[rel~="icon"]');
    if (!link) {
      link = document.createElement('link');
      link.id = 'site-favicon';
      link.rel = 'icon';
      document.head.appendChild(link);
    }
    if (mime) {
      link.setAttribute('type', mime);
    } else {
      link.removeAttribute('type');
    }
    if (link.getAttribute('href') !== href) {
      link.setAttribute('href', href);
    }
  }

  function applySettings(s) {
    var root = document.documentElement.style;
    var title = s.title || 'HomeLab';
    document.title = title;
    var titleEl = document.getElementById('site-title');
    if (titleEl) titleEl.textContent = title;

    applyFavicon(s);
    applyTheme(s.theme);

    root.setProperty('--bg-color', s.bg_color || '#0f172a');
    root.setProperty('--bg-blur', clamp(s.bg_blur, 0, 24, 0) + 'px');
    root.setProperty('--bg-brightness', String(clamp(s.bg_brightness, 10, 150, 60) / 100));
    root.setProperty('--bg-saturate', String(clamp(s.bg_saturate, 0, 200, 80) / 100));

    var opacity = clamp(s.bg_opacity, 0, 100, 65);
    root.setProperty('--bg-veil', String(((100 - opacity) * 0.75) / 100));

    var bgUrl = '';
    if (s.bg_mode === 'upload' && s.bg_upload) {
      bgUrl = 'assets/bg/' + encodeURIComponent(s.bg_upload) + (s.bg_v ? ('?v=' + encodeURIComponent(s.bg_v)) : '');
    } else if (s.bg_mode === 'url' && s.bg_url) {
      bgUrl = s.bg_url;
    } else if (s.bg_mode === 'bing') {
      if (s.bing_local) {
        bgUrl = 'bing/bing.jpg' + (s.bing_v ? ('?v=' + encodeURIComponent(s.bing_v)) : '');
      } else if (s.bing_url) {
        bgUrl = s.bing_url;
      }
      if (s.bing_copyright) {
        var credit = document.getElementById('bing-credit');
        if (credit) {
          credit.hidden = false;
          if (s.bing_link) {
            var a = document.createElement('a');
            a.href = s.bing_link;
            a.target = '_blank';
            a.rel = 'noopener';
            a.textContent = 'Bing · ' + s.bing_copyright;
            credit.appendChild(a);
          } else {
            credit.textContent = 'Bing · ' + s.bing_copyright;
          }
        }
      }
    }

    if (bgUrl) {
      root.setProperty('--bg-image', 'url("' + bgUrl.replace(/"/g, '\\"') + '")');
    }

    var luciBtn = document.getElementById('luci-btn');
    if (luciBtn && s.host_mode === 'port') {
      luciBtn.href = window.location.protocol + '//' + window.location.hostname + '/cgi-bin/luci/admin/services/homepage';
    }
  }

  function normalizeGroupList(raw) {
    if (!Array.isArray(raw)) return [];
    var groups = [];
    raw.forEach(function (entry) {
      if (!entry || typeof entry !== 'object') return;
      Object.keys(entry).forEach(function (gName) {
        var itemsRaw = entry[gName];
        if (!Array.isArray(itemsRaw)) return;
        var items = [];
        itemsRaw.forEach(function (itemEntry) {
          if (!itemEntry || typeof itemEntry !== 'object') return;
          Object.keys(itemEntry).forEach(function (iName) {
            var meta = itemEntry[iName];
            if (Array.isArray(meta)) meta = meta[0] || {};
            if (!meta || typeof meta !== 'object') return;
            var href = meta.href || meta.url || '';
            if (!href) return;
            items.push({
              name: iName,
              href: String(href),
              icon: meta.icon || '',
              abbr: meta.abbr || '',
              description: meta.description || ''
            });
          });
        });
        if (items.length) groups.push({ name: gName, items: items });
      });
    });
    return groups;
  }

  function buildServiceGroupEl(group, layoutCfg, defaultCols, newTab, allowCdn) {
    var cfg = (layoutCfg && layoutCfg[group.name]) || {};
    var isRow = cfg.style === 'row';
    var cols = clamp(cfg.columns, 1, 6, clamp(defaultCols, 1, 6, 4));

    var section = document.createElement('section');
    section.className = 'service-group';
    section.dataset.group = group.name;

    if (cfg.header !== false) {
      var h = document.createElement('h2');
      h.className = 'group-header';
      h.textContent = group.name;
      section.appendChild(h);
    }

    var grid = document.createElement('div');
    grid.className = 'group-grid ' + (isRow ? 'style-row' : 'style-column');
    if (isRow) grid.style.setProperty('--cols', String(cols));

    group.items.forEach(function (item) {
      var a = document.createElement('a');
      a.className = 'svc-card filterable';
      a.href = item.href;
      if (newTab) {
        a.target = '_blank';
        a.rel = 'noopener';
      }
      a.dataset.search = (group.name + ' ' + item.name + ' ' + item.description + ' ' + item.href).toLowerCase();

      var ico = document.createElement('div');
      ico.className = 'svc-icon';
      renderIcon(ico, item.icon, item.name, item.abbr, allowCdn);

      var body = document.createElement('div');
      body.className = 'svc-body';

      var nm = document.createElement('div');
      nm.className = 'svc-name';
      nm.textContent = item.name;
      body.appendChild(nm);

      if (item.description) {
        var desc = document.createElement('div');
        desc.className = 'svc-desc';
        desc.textContent = item.description;
        body.appendChild(desc);
      }

      a.appendChild(ico);
      a.appendChild(body);
      grid.appendChild(a);
    });

    section.appendChild(grid);
    return { el: section, isRow: isRow };
  }

  function renderDashboard(doc, settings) {
    var servicesRoot = document.getElementById('services-root');
    var bookmarksRoot = document.getElementById('bookmarks-root');
    var empty = document.getElementById('empty-state');
    servicesRoot.innerHTML = '';
    bookmarksRoot.innerHTML = '';
    empty.hidden = true;

    var layoutCfg = (doc && !Array.isArray(doc) && doc.layout) || {};
    var servicesRaw = Array.isArray(doc) ? doc : (doc && doc.services);
    var bookmarksRaw = (!Array.isArray(doc) && doc && doc.bookmarks) || [];

    var serviceGroups = normalizeGroupList(servicesRaw);
    var bookmarkGroups = normalizeGroupList(bookmarksRaw);
    var newTab = settings.open_new_tab !== false;
    var defaultCols = settings.layout_columns || 4;
    var allowCdn = settings.icon_cdn === true;

    if (!serviceGroups.length && !bookmarkGroups.length) {
      empty.hidden = false;
      empty.textContent = STRINGS.emptyConfig;
      return;
    }

    var pendingColGroups = [];
    function flushColGroups() {
      if (!pendingColGroups.length) return;
      var wrap = document.createElement('div');
      wrap.className = 'group-columns-wrap';
      wrap.style.setProperty('--col-groups', String(Math.min(pendingColGroups.length, 4)));
      pendingColGroups.forEach(function (el) { wrap.appendChild(el); });
      servicesRoot.appendChild(wrap);
      pendingColGroups = [];
    }

    serviceGroups.forEach(function (group) {
      var built = buildServiceGroupEl(group, layoutCfg, defaultCols, newTab, allowCdn);
      if (built.isRow) {
        flushColGroups();
        built.el.classList.add('services-block');
        servicesRoot.appendChild(built.el);
      } else {
        pendingColGroups.push(built.el);
      }
    });
    flushColGroups();

    if (bookmarkGroups.length) {
      var bmWrap = document.createElement('section');
      bmWrap.className = 'bookmarks-section';
      bmWrap.style.setProperty('--bm-cols', String(Math.min(bookmarkGroups.length, 4)));

      bookmarkGroups.forEach(function (group) {
        var grp = document.createElement('div');
        grp.className = 'bm-group';

        var h = document.createElement('h2');
        h.className = 'group-header';
        h.textContent = group.name;
        grp.appendChild(h);

        var list = document.createElement('div');
        list.className = 'bm-list';

        group.items.forEach(function (item) {
          var a = document.createElement('a');
          a.className = 'bm-card filterable';
          a.href = item.href;
          if (newTab) {
            a.target = '_blank';
            a.rel = 'noopener';
          }
          a.dataset.search = (group.name + ' ' + item.name + ' ' + item.href).toLowerCase();

          var ico = document.createElement('div');
          ico.className = 'bm-icon';
          renderIcon(ico, item.icon, item.name, item.abbr, allowCdn);

          var body = document.createElement('div');
          body.className = 'bm-body';

          var nm = document.createElement('div');
          nm.className = 'bm-name';
          nm.textContent = item.name;

          var host = document.createElement('div');
          host.className = 'bm-host';
          host.textContent = item.description || shortHost(item.href);

          body.appendChild(nm);
          body.appendChild(host);
          a.appendChild(ico);
          a.appendChild(body);
          list.appendChild(a);
        });

        grp.appendChild(list);
        bmWrap.appendChild(grp);
      });

      bookmarksRoot.appendChild(bmWrap);
    }
  }

  function setupSearch(settings) {
    var form = document.getElementById('search-form');
    var input = document.getElementById('search-input');
    var hint = document.getElementById('search-hint');
    if (!form || !input) return;

    if (settings.search_enabled === false) {
      form.hidden = true;
      return;
    }

    var provider = settings.search_provider || 'google';
    var template = (provider === 'custom' && settings.search_url)
      ? settings.search_url
      : (SEARCH_PROVIDERS[provider] || SEARCH_PROVIDERS.google);

    function applyFilter() {
      var q = input.value.trim().toLowerCase();
      var cards = document.querySelectorAll('.filterable');
      var visibleCount = 0;

      cards.forEach(function (card) {
        var match = !q || (card.dataset.search || '').indexOf(q) >= 0;
        card.classList.toggle('is-hidden', !match);
        if (match) visibleCount++;
      });

      document.querySelectorAll('.service-group, .bm-group').forEach(function (grp) {
        var anyVisible = grp.querySelector('.filterable:not(.is-hidden)') != null;
        grp.classList.toggle('is-hidden', !anyVisible);
      });

      var bmSec = document.querySelector('.bookmarks-section');
      if (bmSec) {
        bmSec.classList.toggle('is-hidden', bmSec.querySelector('.bm-group:not(.is-hidden)') == null);
      }

      if (hint) {
        hint.textContent = q ? (visibleCount ? STRINGS.matchHint(visibleCount) : STRINGS.webSearchHint) : '/';
      }
    }

    input.addEventListener('input', applyFilter);

    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var q = input.value.trim();
      if (!q) return;
      var url = template.replace('%s', encodeURIComponent(q));
      window.open(url, '_blank', 'noopener');
    });

    document.addEventListener('keydown', function (ev) {
      if (ev.isComposing || ev.ctrlKey || ev.metaKey || ev.altKey) return;
      if (ev.key === 'Escape' && document.activeElement === input) {
        input.value = '';
        applyFilter();
        input.blur();
        return;
      }
      if (ev.key === '/' && document.activeElement !== input) {
        var t = ev.target;
        if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
        ev.preventDefault();
        input.focus();
      }
    });
  }

  function setupThemeToggle() {
    var btn = document.getElementById('theme-btn');
    if (!btn) return;
    btn.addEventListener('click', function () {
      var cur = document.documentElement.getAttribute('data-theme') || 'dark';
      var next = cur === 'dark' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', next);
      try { localStorage.setItem('homepage_theme', next); } catch (e) {}
    });
  }

  function showError(msg) {
    var empty = document.getElementById('empty-state');
    if (empty) {
      empty.hidden = false;
      empty.textContent = msg;
    }
  }

  initLocale();
  initClock();
  setupThemeToggle();

  Promise.all([
    fetch('settings.json', { cache: 'no-store' }).then(function (r) {
      return r.ok ? r.json() : {};
    }).catch(function () { return {}; }),
    fetch('config.yaml', { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error(STRINGS.fetchConfigErr(r.status));
      return r.text();
    })
  ]).then(function (results) {
    var settings = results[0] || {};
    var yamlText = results[1] || '';
    applySettings(settings);
    setupSearch(settings);
    try {
      var doc = window.MiniYaml.parse(yamlText);
      renderDashboard(doc, settings);
    } catch (err) {
      showError(STRINGS.yamlParseErr(err.message || err));
    }
  }).catch(function (err) {
    showError(STRINGS.loadErr(err.message || err));
  });
})();
