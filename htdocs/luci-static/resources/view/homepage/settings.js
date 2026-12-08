'use strict';
'require view';
'require form';
'require uci';
'require rpc';
'require ui';
'require request';

var callStatus = rpc.declare({
	object: 'luci.homepage',
	method: 'status',
	reject: true
});

var callListAssets = rpc.declare({
	object: 'luci.homepage',
	method: 'list_assets',
	params: ['kind'],
	reject: true
});

var callImportUpload = rpc.declare({
	object: 'luci.homepage',
	method: 'import_upload',
	params: ['kind', 'filename', 'set_active'],
	reject: true
});

var callRefreshBing = rpc.declare({
	object: 'luci.homepage',
	method: 'refresh_bing',
	params: ['mkt', 'resolution'],
	reject: true
});

var callApply = rpc.declare({
	object: 'luci.homepage',
	method: 'apply',
	reject: true
});

var RESERVED = {
	'cgi-bin': true,
	'luci-static': true,
	'www': true,
	'index.html': true,
	'favicon.ico': true,
	'robots.txt': true
};

function buildAccessUrl(st) {
	var host = window.location.hostname;
	var proto = window.location.protocol;
	if (st.host_mode === 'port') {
		return 'http://' + host + ':' + (st.port || 8088) + '/';
	}
	return proto + '//' + window.location.host + '/' + (st.subpath || 'home') + '/';
}

return view.extend({
	load: function() {
		return Promise.all([
			uci.load('homepage'),
			callStatus().catch(function() { return {}; }),
			callListAssets('bg').catch(function() { return { files: [] }; }),
			callListAssets('icons').catch(function() { return { files: [] }; })
		]);
	},

	render: function(data) {
		var st = data[1] || {};
		var bgFiles = (data[2] && data[2].files) || [];
		var iconFiles = (data[3] && data[3].files) || [];
		var url = buildAccessUrl(st);
		var m, s, o;

		m = new form.Map('homepage', _('Homepage'),
			_('Lightweight pure-static Homepage-style dashboard supporting subpath or dedicated port hosting, YAML editing (built-in textarea with optional external Monaco CDN), and offline solid-color, local upload, external URL, or optional Bing daily wallpapers.'));

		/* Status banner */
		var statusSection = m.section(form.NamedSection, 'main', 'homepage');
		statusSection.anonymous = true;
		statusSection.render = function() {
			var running = st.enabled && st.active;
			var badgeStyle = running
				? 'display:inline-block;padding:2px 9px;border-radius:999px;background:#10b981;color:#fff;font-size:12px;font-weight:600;margin-right:10px;'
				: 'display:inline-block;padding:2px 9px;border-radius:999px;background:#64748b;color:#fff;font-size:12px;font-weight:600;margin-right:10px;';

			return E('div', {
				class: 'cbi-section',
				style: 'display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px;padding:14px 16px;'
			}, [
				E('div', { style: 'display:flex;align-items:center;flex-wrap:wrap;gap:6px;' }, [
					E('span', { style: badgeStyle }, running ? _('Running') : _('Disabled')),
					E('span', { style: 'font-size:13px;' }, [
						_('Mode:') + ' ',
						E('strong', {}, st.host_mode === 'port' ? (_('Dedicated Port') + ' :' + st.port) : (_('Subpath') + ' /' + (st.subpath || 'home') + '/')),
						' · ' + _('URL:') + ' ',
						E('a', { href: url, target: '_blank', rel: 'noopener', style: 'font-weight:600;' }, url)
					])
				]),
				E('div', { style: 'display:flex;gap:8px;' }, [
					E('a', {
						class: 'btn cbi-button cbi-button-action',
						href: url,
						target: '_blank',
						rel: 'noopener'
					}, _('Open Dashboard'))
				])
			]);
		};

		s = m.section(form.NamedSection, 'main', 'homepage', _('Configuration'));
		s.addremove = false;
		s.anonymous = true;

		s.tab('hosting', _('Hosting'));
		s.tab('appearance', _('Appearance'));
		s.tab('background', _('Background'));

		/* Tab 1: Hosting */
		o = s.taboption('hosting', form.Flag, 'enabled', _('Enable Homepage'));
		o.rmempty = false;

		o = s.taboption('hosting', form.ListValue, 'host_mode', _('Hosting Mode'),
			_('Subpath mode reuses the primary uHTTPd server with zero extra background processes; Dedicated Port mode spawns a lightweight procd-managed uHTTPd instance.'));
		o.value('subpath', _('Subpath (reuse main uHTTPd)'));
		o.value('port', _('Dedicated Port (standalone uHTTPd)'));
		o.default = 'subpath';

		o = s.taboption('hosting', form.Value, 'subpath', _('Subpath'),
			_('Alphanumeric characters, hyphens, and underscores only (e.g. "home" serves at http://<router-ip>/home/).'));
		o.depends('host_mode', 'subpath');
		o.default = 'home';
		o.placeholder = 'home';
		o.validate = function(section_id, value) {
			var v = String(value || '').trim().replace(/^\/+|\/+$/g, '');
			if (!v) return _('Subpath cannot be empty');
			if (!/^[A-Za-z0-9_-]+$/.test(v)) return _('Only letters, digits, "-" and "_" are allowed');
			if (RESERVED[v]) return _('Reserved path is not allowed: %s').format(v);
			return true;
		};

		o = s.taboption('hosting', form.Value, 'port', _('Listen Port'),
			_('TCP port for the dedicated uHTTPd instance (1024-65535). Avoid conflicts with LuCI or other services.'));
		o.depends('host_mode', 'port');
		o.datatype = 'range(1024,65535)';
		o.default = '8088';
		o.placeholder = '8088';

		o = s.taboption('hosting', form.Value, 'monaco_cdn', _('Monaco Editor CDN'),
			_('Optional external base URL to load Monaco Editor on the YAML Config page (disabled by default for offline use and to avoid loading third-party scripts in the LuCI admin context). Leave empty to use the built-in plain textarea.'));
		o.default = '';
		o.placeholder = 'https://cdn.jsdelivr.net/npm/monaco-editor@0.52.2/min/vs';

		/* Tab 2: Appearance */
		o = s.taboption('appearance', form.Value, 'title', _('Page Title'));
		o.default = 'HomeLab';

		o = s.taboption('appearance', form.ListValue, 'favicon_mode', _('Favicon Source'),
			_('Browser tab icon for the dashboard. Uses the built-in offline SVG icon by default.'));
		o.value('default', _('Built-in Default'));
		o.value('upload', _('Uploaded Custom Icon'));
		o.value('url', _('External Icon URL'));
		o.default = 'default';

		o = s.taboption('appearance', form.DummyValue, '_favicon_preview', _('Current Favicon'));
		o.rawhtml = true;
		o.cfgvalue = function() {
			var defaultSrc = '/luci-static/resources/homepage/favicon.svg';
			var previewSrc = defaultSrc;
			var label = _('Built-in Default');
			if (st.favicon_mode === 'upload' && st.favicon_upload) {
				var matched = iconFiles.filter(function(f) { return f.name === st.favicon_upload; })[0];
				if (matched) {
					previewSrc = matched.url;
					label = matched.name;
				}
			} else if (st.favicon_mode === 'url' && st.favicon_url) {
				var rawFav = String(st.favicon_url).trim();
				if (/^(https?:\/\/|\/(?!\/)|data:image\/)/i.test(rawFav)) {
					previewSrc = rawFav;
					label = rawFav;
				}
			}
			var img = E('img', {
				src: previewSrc,
				alt: 'favicon',
				referrerpolicy: 'no-referrer',
				style: 'width:32px;height:32px;object-fit:contain;border-radius:6px;border:1px solid rgba(128,128,128,.3);background:rgba(128,128,128,.1);padding:3px;flex:none;'
			});
			img.addEventListener('error', function() {
				if (img.getAttribute('src') !== defaultSrc) img.setAttribute('src', defaultSrc);
			});
			return E('div', { style: 'display:flex;align-items:center;gap:10px;' }, [
				img,
				E('span', { style: 'font-size:12px;opacity:.85;word-break:break-all;' }, label)
			]);
		};

		o = s.taboption('appearance', form.ListValue, 'favicon_upload', _('Uploaded Favicon'),
			_('Select an uploaded icon from /etc/homepage/assets/icons/ or upload one below.'));
		o.depends('favicon_mode', 'upload');
		o.value('', _('-- Select --'));
		iconFiles.forEach(function(f) {
			o.value(f.name, f.name + ' (' + Math.max(1, Math.round(f.size / 1024)) + ' KB)');
		});

		o = s.taboption('appearance', form.DummyValue, '_quick_favicon_upload', _('Quick Upload Favicon'));
		o.depends('favicon_mode', 'upload');
		o.rawhtml = true;
		o.cfgvalue = function() {
			var input = E('input', {
				type: 'file',
				accept: '.svg,.png,.ico,.webp,.gif,.jpg,.jpeg',
				style: 'display:none;'
			});
			var statusSpan = E('span', { style: 'margin-left:10px;font-size:12px;opacity:.8;' }, '');
			input.addEventListener('change', function() {
				var file = input.files && input.files[0];
				if (!file) return;
				if (file.size > 5 * 1024 * 1024) {
					ui.addNotification(null, E('p', {}, _('Image must be 5 MB or smaller (under 500 KB is recommended to save router flash).')), 'error');
					return;
				}
				statusSpan.textContent = _('Uploading...');
				var fd = new FormData();
				fd.append('sessionid', rpc.getSessionID());
				fd.append('filename', '/tmp/homepage_upload.tmp');
				fd.append('filedata', file);
				request.post(L.env.cgi_base + '/cgi-upload', fd, { timeout: 0 }).then(function(res) {
					if (!res.ok) throw new Error('HTTP ' + res.status);
					return callImportUpload('icons', file.name, true);
				}).then(function(r) {
					if (!r || !r.ok) throw new Error((r && r.error) || _('Import failed'));
					statusSpan.textContent = _('Uploaded and set as favicon: %s').format(r.name);
					ui.addNotification(null, E('p', {}, _('Favicon uploaded. Reloading list...')), 'info');
					window.setTimeout(function() { window.location.reload(); }, 600);
				}).catch(function(err) {
					statusSpan.textContent = '';
					ui.addNotification(null, E('p', {}, _('Upload failed: %s').format(err.message || err)), 'error');
				});
			});
			return E('div', {}, [
				input,
				E('button', {
					type: 'button',
					class: 'btn cbi-button cbi-button-add',
					click: function() { input.value = ''; input.click(); }
				}, _('Upload Icon (SVG/PNG/ICO)')),
				statusSpan
			]);
		};

		o = s.taboption('appearance', form.Value, 'favicon_url', _('External Favicon URL'),
			_('Direct https://, http://, /path, or data:image/ URL for the browser tab icon.'));
		o.depends('favicon_mode', 'url');
		o.placeholder = 'https://example.com/favicon.svg';
		o.validate = function(section_id, value) {
			var v = String(value || '').trim();
			if (!v) return true;
			if (!/^(https?:\/\/|\/(?!\/)|data:image\/)/i.test(v))
				return _('URL must start with https://, http://, /, or data:image/');
			return true;
		};

		o = s.taboption('appearance', form.ListValue, 'theme', _('Default Theme'));
		o.value('dark', _('Dark'));
		o.value('light', _('Light'));
		o.value('auto', _('Follow Browser'));
		o.default = 'dark';

		o = s.taboption('appearance', form.ListValue, 'layout_columns', _('Default Row Columns'),
			_('Used when a group sets "style: row" in YAML without specifying "columns".'));
		['2', '3', '4', '5', '6'].forEach(function(n) { o.value(n, _('%s columns').format(n)); });
		o.default = '4';

		o = s.taboption('appearance', form.Flag, 'icon_cdn', _('Resolve Icon Shorthands via CDN'),
			_('Allow the dashboard page to fetch shorthand icons (such as "openwrt" or "sh-fnos") from cdn.jsdelivr.net. When disabled (default), shorthands render as local colored monograms with zero external requests; uploaded /icons/* files, Emoji, and explicit URLs always work.'));
		o.default = '0';
		o.rmempty = false;

		o = s.taboption('appearance', form.Flag, 'open_new_tab', _('Open Links in New Tab'));
		o.default = '1';
		o.rmempty = false;

		o = s.taboption('appearance', form.Flag, 'search_enabled', _('Show Search Bar'),
			_('Type to filter services and bookmarks live, or press Enter to search the web. Press "/" to focus and "Esc" to clear.'));
		o.default = '1';
		o.rmempty = false;

		o = s.taboption('appearance', form.ListValue, 'search_provider', _('Search Engine'));
		o.depends('search_enabled', '1');
		o.value('google', 'Google');
		o.value('bing', 'Bing');
		o.value('baidu', 'Baidu');
		o.value('duckduckgo', 'DuckDuckGo');
		o.value('custom', _('Custom URL'));
		o.default = 'google';

		o = s.taboption('appearance', form.Value, 'search_url', _('Custom Search URL'),
			_('Use %s as the query placeholder, e.g. https://kagi.com/search?q=%s'));
		o.depends('search_provider', 'custom');
		o.placeholder = 'https://www.google.com/search?q=%s';

		/* Tab 3: Background */
		o = s.taboption('background', form.ListValue, 'bg_mode', _('Background Source'));
		o.value('color', _('Solid Color'));
		o.value('upload', _('Uploaded Local Wallpaper'));
		o.value('url', _('External Image URL'));
		o.value('bing', _('Automatic Bing Daily Wallpaper (cached in RAM)'));
		o.default = 'color';

		/* Bing options */
		o = s.taboption('background', form.ListValue, 'bing_mkt', _('Bing Market'));
		o.depends('bg_mode', 'bing');
		o.value('en-US', 'United States (en-US)');
		o.value('zh-CN', 'China (zh-CN)');
		o.value('ja-JP', 'Japan (ja-JP)');
		o.value('en-GB', 'United Kingdom (en-GB)');
		o.default = 'en-US';

		o = s.taboption('background', form.ListValue, 'bing_resolution', _('Bing Resolution'));
		o.depends('bg_mode', 'bing');
		o.value('1920x1080', '1920x1080 (FHD)');
		o.value('UHD', '4K UHD');
		o.value('1366x768', '1366x768');
		o.default = '1920x1080';

		o = s.taboption('background', form.Flag, 'bing_auto_update', _('Auto-Refresh Daily'),
			_('Automatically refreshes /tmp/homepage/bing/bing.jpg daily at 06:15 via cron (stored in RAM, zero flash wear).'));
		o.depends('bg_mode', 'bing');
		o.default = '0';
		o.rmempty = false;

		o = s.taboption('background', form.DummyValue, '_bing_preview', _('Today\'s Bing Wallpaper'));
		o.depends('bg_mode', 'bing');
		o.rawhtml = true;
		o.cfgvalue = function() {
			var bing = st.bing || {};
			var previewBox = E('div', { id: 'hp-bing-box', style: 'display:flex;flex-direction:column;gap:8px;max-width:380px;' }, [
				bing.has_image
					? E('img', {
						id: 'hp-bing-img',
						src: '/luci-static/resources/homepage/bing/bing.jpg?v=' + (bing.mtime || 0),
						style: 'width:100%;max-height:180px;object-fit:cover;border-radius:8px;border:1px solid rgba(128,128,128,.3);'
					})
					: E('div', { id: 'hp-bing-empty', style: 'font-size:12px;opacity:.75;' }, _('Not cached yet. Click the button below to fetch today\'s Bing wallpaper.')),
				E('div', { id: 'hp-bing-copy', style: 'font-size:12px;opacity:.8;' }, bing.copyright || ''),
				E('div', {}, [
					E('button', {
						type: 'button',
						class: 'btn cbi-button cbi-button-action',
						click: ui.createHandlerFn(this, function(ev) {
							var btn = ev.currentTarget;
							btn.disabled = true;
							var mktEl = document.querySelector('[id$=".bing_mkt"] select, select[id$=".bing_mkt"]');
							var resEl = document.querySelector('[id$=".bing_resolution"] select, select[id$=".bing_resolution"]');
							var mkt = (mktEl && mktEl.value) || 'en-US';
							var res = (resEl && resEl.value) || '1920x1080';
							return callRefreshBing(mkt, res).then(function(r) {
								btn.disabled = false;
								if (!r || !r.ok) {
									ui.addNotification(null, E('p', {}, _('Failed to fetch Bing wallpaper: %s').format((r && r.error) || _('Unknown error'))), 'error');
									return;
								}
								var box = document.getElementById('hp-bing-box');
								var img = document.getElementById('hp-bing-img');
								var empty = document.getElementById('hp-bing-empty');
								if (empty) empty.remove();
								if (!img && box) {
									img = E('img', {
										id: 'hp-bing-img',
										style: 'width:100%;max-height:180px;object-fit:cover;border-radius:8px;border:1px solid rgba(128,128,128,.3);'
									});
									box.insertBefore(img, box.firstChild);
								}
								if (img) img.src = r.bing.preview;
								var cp = document.getElementById('hp-bing-copy');
								if (cp) cp.textContent = r.bing.copyright || '';
								ui.addNotification(null, E('p', {}, _('Bing daily wallpaper updated.')), 'info');
							}).catch(function(err) {
								btn.disabled = false;
								ui.addNotification(null, E('p', {}, _('Failed to fetch Bing wallpaper: %s').format(err.message || err)), 'error');
							});
						})
					}, _('Fetch Bing Wallpaper Now'))
				])
			]);
			return previewBox;
		};

		/* Upload options */
		o = s.taboption('background', form.ListValue, 'bg_upload', _('Uploaded Wallpaper'),
			_('Upload below or manage all wallpapers and icons on the "Wallpapers & Icons" tab.'));
		o.depends('bg_mode', 'upload');
		o.value('', _('-- Select --'));
		bgFiles.forEach(function(f) {
			o.value(f.name, f.name + ' (' + Math.max(1, Math.round(f.size / 1024)) + ' KB)');
		});

		o = s.taboption('background', form.DummyValue, '_quick_upload', _('Quick Upload'));
		o.depends('bg_mode', 'upload');
		o.rawhtml = true;
		o.cfgvalue = function() {
			var input = E('input', {
				type: 'file',
				accept: '.png,.jpg,.jpeg,.webp,.gif',
				style: 'display:none;'
			});
			var statusSpan = E('span', { style: 'margin-left:10px;font-size:12px;opacity:.8;' }, '');
			input.addEventListener('change', function() {
				var file = input.files && input.files[0];
				if (!file) return;
				if (file.size > 5 * 1024 * 1024) {
					ui.addNotification(null, E('p', {}, _('Image must be 5 MB or smaller (under 500 KB is recommended to save router flash).')), 'error');
					return;
				}
				statusSpan.textContent = _('Uploading...');
				var fd = new FormData();
				fd.append('sessionid', rpc.getSessionID());
				fd.append('filename', '/tmp/homepage_upload.tmp');
				fd.append('filedata', file);
				request.post(L.env.cgi_base + '/cgi-upload', fd, { timeout: 0 }).then(function(res) {
					if (!res.ok) throw new Error('HTTP ' + res.status);
					return callImportUpload('bg', file.name, true);
				}).then(function(r) {
					if (!r || !r.ok) throw new Error((r && r.error) || _('Import failed'));
					statusSpan.textContent = _('Uploaded and activated: %s').format(r.name);
					ui.addNotification(null, E('p', {}, _('Wallpaper uploaded. Reloading list...')), 'info');
					window.setTimeout(function() { window.location.reload(); }, 600);
				}).catch(function(err) {
					statusSpan.textContent = '';
					ui.addNotification(null, E('p', {}, _('Upload failed: %s').format(err.message || err)), 'error');
				});
			});
			return E('div', {}, [
				input,
				E('button', {
					type: 'button',
					class: 'btn cbi-button cbi-button-add',
					click: function() { input.value = ''; input.click(); }
				}, _('Upload Image')),
				statusSpan
			]);
		};

		/* External URL */
		o = s.taboption('background', form.Value, 'bg_url', _('External Image URL'),
			_('Any direct https:// image URL or random wallpaper endpoint.'));
		o.depends('bg_mode', 'url');
		o.placeholder = 'https://images.unsplash.com/photo-...';

		/* Background filter parameters */
		o = s.taboption('background', form.Value, 'bg_color', _('Backdrop Color'));
		o.default = '#0f172a';
		o.placeholder = '#0f172a';

		o = s.taboption('background', form.Value, 'bg_blur', _('Background Blur (px)'), _('0-24, 0 disables blur.'));
		o.datatype = 'range(0,24)';
		o.default = '0';

		o = s.taboption('background', form.Value, 'bg_brightness', _('Background Brightness (%)'), _('10-150, default 65.'));
		o.datatype = 'range(10,150)';
		o.default = '65';

		o = s.taboption('background', form.Value, 'bg_saturate', _('Background Saturation (%)'), _('0-200, default 85.'));
		o.datatype = 'range(0,200)';
		o.default = '85';

		o = s.taboption('background', form.Value, 'bg_opacity', _('Background Visibility (%)'), _('0-100, lower values darken the overlay for better text contrast (default 65).'));
		o.datatype = 'range(0,100)';
		o.default = '65';

		return m.render();
	},

	handleSaveApply: function(ev, mode) {
		return this.handleSave(ev).then(function() {
			return ui.changes.apply(mode == '0');
		}).then(function() {
			return callApply().catch(function() {});
		}).then(function() {
			window.setTimeout(function() { window.location.reload(); }, 400);
		});
	}
});
