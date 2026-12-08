'use strict';
'require view';
'require rpc';
'require ui';

var callStatus = rpc.declare({
	object: 'luci.homepage',
	method: 'status',
	reject: true
});

var callGetYaml = rpc.declare({
	object: 'luci.homepage',
	method: 'get_yaml',
	reject: true
});

var callSaveYaml = rpc.declare({
	object: 'luci.homepage',
	method: 'save_yaml',
	params: ['content'],
	reject: true
});

var SAMPLE_YAML = [
	'layout:',
	'  General:',
	'    style: row',
	'    columns: 4',
	'',
	'services:',
	'  - General:',
	'      - OpenWrt:',
	'          icon: openwrt',
	'          href: http://192.168.1.1/',
	'          description: Router Administration',
	'      - NAS:',
	'          icon: synology',
	'          href: http://192.168.1.2:5000',
	'          description: Network Storage',
	'',
	'bookmarks:',
	'  - Developer:',
	'      - GitHub:',
	'          - icon: github',
	'            href: https://github.com/',
	''
].join('\n');

function buildAccessUrl(st) {
	if (st.host_mode === 'port') {
		return 'http://' + window.location.hostname + ':' + (st.port || 8088) + '/';
	}
	return window.location.protocol + '//' + window.location.host + '/' + (st.subpath || 'home') + '/';
}

function loadScriptOnce(src, timeoutMs) {
	return new Promise(function(resolve, reject) {
		var done = false;
		var timer = window.setTimeout(function() {
			if (!done) { done = true; reject(new Error('timeout')); }
		}, timeoutMs || 6000);

		var s = document.createElement('script');
		s.src = src;
		s.async = true;
		s.onload = function() {
			if (!done) { done = true; window.clearTimeout(timer); resolve(); }
		};
		s.onerror = function() {
			if (!done) { done = true; window.clearTimeout(timer); reject(new Error('load error')); }
		};
		document.head.appendChild(s);
	});
}

function loadMiniYaml() {
	if (window.MiniYaml) return Promise.resolve(window.MiniYaml);
	return loadScriptOnce('/luci-static/resources/homepage/yaml.js', 3000)
		.then(function() { return window.MiniYaml || null; })
		.catch(function() { return null; });
}

function loadMonaco(cdnBase) {
	if (!cdnBase) return Promise.reject(new Error('disabled'));
	if (window.monaco && window.monaco.editor) return Promise.resolve(window.monaco);

	var base = String(cdnBase).replace(/\/+$/, '');
	return new Promise(function(resolve, reject) {
		var done = false;
		var timer = window.setTimeout(function() {
			if (!done) { done = true; reject(new Error('Monaco CDN timeout')); }
		}, 6500);

		function finish(err, monacoObj) {
			if (done) return;
			done = true;
			window.clearTimeout(timer);
			if (err) reject(err);
			else resolve(monacoObj);
		}

		function initAmd() {
			if (typeof window.require !== 'function' || !window.require.config) {
				finish(new Error('AMD loader missing'));
				return;
			}
			window.MonacoEnvironment = {
				getWorkerUrl: function() {
					return 'data:text/javascript;charset=utf-8,' + encodeURIComponent(
						'self.MonacoEnvironment={baseUrl:"' + base + '/"};importScripts("' + base + '/base/worker/workerMain.js");'
					);
				}
			};
			window.require.config({ paths: { vs: base } });
			window.require(['vs/editor/editor.main'], function() {
				if (window.monaco && window.monaco.editor) finish(null, window.monaco);
				else finish(new Error('monaco missing'));
			}, function(err) {
				finish(err || new Error('require failed'));
			});
		}

		if (typeof window.require === 'function' && window.require.config) {
			initAmd();
		} else {
			loadScriptOnce(base + '/loader.js', 5500).then(initAmd).catch(function(err) {
				finish(err);
			});
		}
	});
}

function ensureEditorStyles() {
	if (document.getElementById('hp-monaco-isolation'))
		return;
	var style = document.createElement('style');
	style.id = 'hp-monaco-isolation';
	style.textContent = [
		'#view #hp-editor-host div[style] > svg,',
		'#hp-editor-host .monaco-editor div[style] > svg,',
		'#hp-editor-host .monaco-editor svg {',
		'  background-color: transparent !important;',
		'}',
		'#hp-editor-host .monaco-editor textarea.inputarea,',
		'#hp-editor-host .monaco-editor textarea.inputarea:focus {',
		'  min-width: 0; min-height: 0; padding: 0; margin: 0; border: 0; border-radius: 0;',
		'  outline: 0; box-shadow: none; background: transparent;',
		'}',
		'#hp-editor-host .monaco-editor .monaco-inputbox input,',
		'#hp-editor-host .monaco-editor .monaco-inputbox textarea,',
		'#hp-editor-host .monaco-editor .monaco-inputbox input:focus,',
		'#hp-editor-host .monaco-editor .monaco-inputbox textarea:focus {',
		'  width: 100%; height: auto; min-width: 0; padding: 2px 4px; margin: 0;',
		'  border: 0; border-radius: 0; outline: 0; box-shadow: none;',
		'  background: transparent; color: inherit; line-height: inherit;',
		'}',
		'#hp-editor-host .monaco-editor ul,',
		'#hp-editor-host .monaco-editor ol {',
		'  margin: 0; padding: 0; list-style: none;',
		'}',
		'#hp-yaml-fallback:focus {',
		'  box-shadow: none;',
		'}'
	].join('\n');
	document.head.appendChild(style);
}

function parseRgbLuminance(colorStr) {
	if (!colorStr || typeof colorStr !== 'string')
		return null;
	var m = colorStr.match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+)%?)?\s*\)$/i);
	if (!m)
		return null;
	if (m[4] !== undefined && parseFloat(m[4]) === 0)
		return null;
	return (0.299 * parseFloat(m[1]) + 0.587 * parseFloat(m[2]) + 0.114 * parseFloat(m[3])) / 255;
}

function detectLuciDarkMode() {
	var root = document.documentElement;
	if (root && root.getAttribute) {
		var dm = root.getAttribute('data-darkmode');
		if (dm === 'true') return true;
		if (dm === 'false') return false;
	}
	if (typeof window.getComputedStyle === 'function') {
		var targets = [document.body, root];
		for (var i = 0; i < targets.length; i++) {
			if (!targets[i]) continue;
			var lum = parseRgbLuminance(window.getComputedStyle(targets[i]).backgroundColor);
			if (lum !== null)
				return lum < 0.5;
		}
	}
	return Boolean(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
}

function defineMonacoThemes(monaco) {
	if (!monaco || !monaco.editor || typeof monaco.editor.defineTheme !== 'function')
		return;

	monaco.editor.defineTheme('homepage-light', {
		base: 'vs',
		inherit: true,
		rules: [
			{ token: 'comment', foreground: '6e7781', fontStyle: 'italic' },
			{ token: 'type', foreground: '0550ae' },
			{ token: 'string', foreground: '116329' },
			{ token: 'number', foreground: '953800' },
			{ token: 'keyword', foreground: '8250df' },
			{ token: 'operators', foreground: '57606a' },
			{ token: 'delimiter', foreground: '57606a' }
		],
		colors: {
			'editor.background': '#ffffff',
			'editor.foreground': '#24292f',
			'editorGutter.background': '#f6f8fa',
			'editorLineNumber.foreground': '#8c959f',
			'editorLineNumber.activeForeground': '#24292f',
			'editor.lineHighlightBackground': '#f6f8fa',
			'editor.lineHighlightBorder': '#00000000',
			'editor.selectionBackground': '#ddf4ff',
			'editor.inactiveSelectionBackground': '#eaf5ff',
			'editorIndentGuide.background': '#eaeef2',
			'editorIndentGuide.activeBackground': '#afb8c1',
			'editorIndentGuide.background1': '#eaeef2',
			'editorIndentGuide.activeBackground1': '#afb8c1',
			'editorWhitespace.foreground': '#cbd5e1',
			'editorCursor.foreground': '#0969da'
		}
	});

	monaco.editor.defineTheme('homepage-dark', {
		base: 'vs-dark',
		inherit: true,
		rules: [
			{ token: 'comment', foreground: '8b949e', fontStyle: 'italic' },
			{ token: 'type', foreground: '7ee787' },
			{ token: 'string', foreground: 'a5d6ff' },
			{ token: 'number', foreground: 'ffa657' },
			{ token: 'keyword', foreground: 'ff7b72' },
			{ token: 'operators', foreground: '8b949e' },
			{ token: 'delimiter', foreground: '8b949e' }
		],
		colors: {
			'editor.background': '#161b22',
			'editor.foreground': '#e6edf3',
			'editorGutter.background': '#161b22',
			'editorLineNumber.foreground': '#6e7681',
			'editorLineNumber.activeForeground': '#e6edf3',
			'editor.lineHighlightBackground': '#1f2630',
			'editor.lineHighlightBorder': '#00000000',
			'editor.selectionBackground': '#264f78',
			'editor.inactiveSelectionBackground': '#1d3552',
			'editorIndentGuide.background': '#2b313a',
			'editorIndentGuide.activeBackground': '#57606a',
			'editorIndentGuide.background1': '#2b313a',
			'editorIndentGuide.activeBackground1': '#57606a',
			'editorWhitespace.foreground': '#484f58',
			'editorCursor.foreground': '#58a6ff'
		}
	});
}

function summarizeYaml(doc) {
	var svcCount = 0, bmCount = 0;
	function countGroups(list) {
		var n = 0;
		if (!Array.isArray(list)) return 0;
		list.forEach(function(g) {
			if (!g || typeof g !== 'object') return;
			Object.keys(g).forEach(function(k) {
				if (Array.isArray(g[k])) n += g[k].length;
			});
		});
		return n;
	}
	if (Array.isArray(doc)) svcCount = countGroups(doc);
	else if (doc && typeof doc === 'object') {
		svcCount = countGroups(doc.services);
		bmCount = countGroups(doc.bookmarks);
	}
	return { services: svcCount, bookmarks: bmCount };
}

return view.extend({
	handleSave: null,
	handleSaveApply: null,
	handleReset: null,

	load: function() {
		return Promise.all([
			callStatus().catch(function() { return {}; }),
			callGetYaml().catch(function() { return { content: '' }; }),
			loadMiniYaml()
		]);
	},

	render: function(data) {
		var st = data[0] || {};
		var yamlData = data[1] || { content: '' };
		var initialContent = yamlData.content || '';
		var accessUrl = buildAccessUrl(st);
		var monacoEditor = null;
		var textareaEl = null;
		var lastError = null;
		var saveBtn = null;

		var cdn = (st.monaco_cdn !== undefined) ? st.monaco_cdn : '';
		ensureEditorStyles();

		var modeBadge = E('span', {
			style: 'display:inline-block;padding:2px 8px;border-radius:999px;background:#475569;color:#fff;font-size:12px;'
		}, cdn ? _('Loading Monaco...') : _('Plain Text Mode'));

		var validBadge = E('span', {
			style: 'font-size:12px;margin-left:8px;'
		}, '');

		var hostBox = E('div', {
			id: 'hp-editor-host',
			style: 'width:100%;height:560px;border:1px solid rgba(128,128,128,.35);border-radius:8px;overflow:hidden;position:relative;'
		});

		textareaEl = E('textarea', {
			id: 'hp-yaml-fallback',
			spellcheck: 'false',
			style: 'width:100%;height:100%;box-sizing:border-box;padding:12px 14px;border:0;outline:0;resize:none;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:13px;line-height:1.55;tab-size:2;'
		});
		textareaEl.value = initialContent;
		hostBox.appendChild(textareaEl);

		function applyEditorTheme() {
			var dark = detectLuciDarkMode();
			hostBox.style.background = dark ? '#161b22' : '#ffffff';
			hostBox.style.borderColor = dark ? 'rgba(148,163,184,.28)' : 'rgba(15,23,42,.16)';
			textareaEl.style.background = dark ? '#161b22' : '#ffffff';
			textareaEl.style.color = dark ? '#e6edf3' : '#24292f';
			if (monacoEditor && window.monaco && window.monaco.editor) {
				window.monaco.editor.setTheme(dark ? 'homepage-dark' : 'homepage-light');
			}
			return dark;
		}

		applyEditorTheme();

		var wasConnected = Boolean(hostBox.isConnected);
		function isHostDetached() {
			if (hostBox.isConnected) {
				wasConnected = true;
				return false;
			}
			return wasConnected && hostBox.isConnected === false;
		}

		if (typeof MutationObserver === 'function' && document.documentElement) {
			var themeObserver = new MutationObserver(function() {
				if (isHostDetached()) {
					themeObserver.disconnect();
					return;
				}
				applyEditorTheme();
			});
			themeObserver.observe(document.documentElement, {
				attributes: true,
				attributeFilter: ['data-darkmode', 'class']
			});
		}

		if (window.matchMedia) {
			var mql = window.matchMedia('(prefers-color-scheme: dark)');
			var onSchemeChange = function() {
				if (isHostDetached()) {
					if (mql.removeEventListener) mql.removeEventListener('change', onSchemeChange);
					else if (mql.removeListener) mql.removeListener(onSchemeChange);
					return;
				}
				applyEditorTheme();
			};
			if (mql.addEventListener) mql.addEventListener('change', onSchemeChange);
			else if (mql.addListener) mql.addListener(onSchemeChange);
		}

		function getValue() {
			return monacoEditor ? monacoEditor.getValue() : textareaEl.value;
		}

		function setValue(val) {
			if (monacoEditor) monacoEditor.setValue(val);
			textareaEl.value = val;
			validateNow();
		}

		function validateNow() {
			var text = getValue();
			lastError = null;
			if (!window.MiniYaml) {
				validBadge.textContent = '';
				return true;
			}
			try {
				var doc = window.MiniYaml.parse(text);
				var sum = summarizeYaml(doc);
				validBadge.style.color = '#10b981';
				validBadge.textContent = _('Valid YAML (%d services, %d bookmarks)').format(sum.services, sum.bookmarks);
				if (monacoEditor && window.monaco) {
					window.monaco.editor.setModelMarkers(monacoEditor.getModel(), 'miniyaml', []);
				}
				return true;
			} catch (err) {
				lastError = err;
				validBadge.style.color = '#ef4444';
				validBadge.textContent = '✕ ' + (err.message || err);
				if (monacoEditor && window.monaco) {
					var line = err.line || 1;
					var model = monacoEditor.getModel();
					var maxCol = model ? model.getLineMaxColumn(Math.min(line, model.getLineCount())) : 1;
					window.monaco.editor.setModelMarkers(model, 'miniyaml', [{
						startLineNumber: line,
						endLineNumber: line,
						startColumn: 1,
						endColumn: Math.max(2, maxCol),
						message: err.message || String(err),
						severity: window.monaco.MarkerSeverity.Error
					}]);
				}
				return false;
			}
		}

		function doSave() {
			var valid = validateNow();
			if (!valid && !window.confirm(_('YAML syntax error detected:\n%s\n\nSave anyway?').format(lastError && lastError.message))) {
				return Promise.resolve();
			}
			if (saveBtn) saveBtn.disabled = true;
			return callSaveYaml(getValue()).then(function(r) {
				if (saveBtn) saveBtn.disabled = false;
				if (!r || !r.ok) {
					ui.addNotification(null, E('p', {}, _('Save failed: %s').format((r && r.error) || _('Unknown error'))), 'error');
					return;
				}
				ui.addNotification(null, E('p', {}, _('Saved (%d bytes). Reload the dashboard page to view changes.').format(r.size)), 'info');
			}).catch(function(err) {
				if (saveBtn) saveBtn.disabled = false;
				ui.addNotification(null, E('p', {}, _('Save failed: %s').format(err.message || err)), 'error');
			});
		}

		/* Textarea UX: Tab -> 2 spaces, Ctrl/Cmd+S -> Save */
		textareaEl.addEventListener('input', validateNow);
		textareaEl.addEventListener('keydown', function(ev) {
			if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 's') {
				ev.preventDefault();
				doSave();
				return;
			}
			if (ev.key === 'Tab') {
				ev.preventDefault();
				var start = textareaEl.selectionStart;
				var end = textareaEl.selectionEnd;
				textareaEl.value = textareaEl.value.slice(0, start) + '  ' + textareaEl.value.slice(end);
				textareaEl.selectionStart = textareaEl.selectionEnd = start + 2;
				validateNow();
			}
		});

		saveBtn = E('button', {
			type: 'button',
			class: 'btn cbi-button cbi-button-save',
			click: doSave
		}, _('Save Config (Ctrl+S)'));

		var reloadBtn = E('button', {
			type: 'button',
			class: 'btn cbi-button',
			click: function() {
				callGetYaml().then(function(r) {
					setValue((r && r.content) || '');
					ui.addNotification(null, E('p', {}, _('Reloaded configuration from router.')), 'info');
				});
			}
		}, _('Reload'));

		var sampleBtn = E('button', {
			type: 'button',
			class: 'btn cbi-button',
			click: function() {
				if (!getValue().trim() || window.confirm(_('Replace editor content with the sample template? (Disk file is not modified until you save.)'))) {
					setValue(SAMPLE_YAML);
				}
			}
		}, _('Load Sample'));

		var openLink = E('a', {
			class: 'btn cbi-button cbi-button-action',
			href: accessUrl,
			target: '_blank',
			rel: 'noopener'
		}, _('Open Dashboard'));

		var toolbar = E('div', {
			style: 'display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;margin:10px 0 12px;'
		}, [
			E('div', { style: 'display:flex;align-items:center;flex-wrap:wrap;gap:6px;' }, [modeBadge, validBadge]),
			E('div', { style: 'display:flex;align-items:center;flex-wrap:wrap;gap:8px;' }, [saveBtn, reloadBtn, sampleBtn, openLink])
		]);

		var helpBox = E('div', {
			style: 'margin-top:10px;font-size:12px;opacity:.8;line-height:1.6;'
		}, [
			E('strong', {}, _('Format hint:') + ' '),
			_('Homepage-compatible schema (layout / services / bookmarks). Icons support uploaded icons (e.g. /icons/custom.svg), direct URLs, Emoji, or optional CDN shorthands (e.g. openwrt, sh-fnos) when enabled in Settings.')
		]);

		validateNow();

		/* Try external Monaco CDN if configured, fallback silently to textarea */
		if (cdn) {
			loadMonaco(cdn).then(function(monaco) {
				var curVal = textareaEl.value;
				textareaEl.style.display = 'none';
				var monacoDiv = E('div', { style: 'width:100%;height:100%;' });
				hostBox.appendChild(monacoDiv);

				defineMonacoThemes(monaco);
				var dark = detectLuciDarkMode();

				monacoEditor = monaco.editor.create(monacoDiv, {
					value: curVal,
					language: 'yaml',
					theme: dark ? 'homepage-dark' : 'homepage-light',
					automaticLayout: true,
					tabSize: 2,
					insertSpaces: true,
					minimap: { enabled: false },
					fontSize: 13,
					lineHeight: 20,
					padding: { top: 10, bottom: 10 },
					lineNumbers: 'on',
					wordWrap: 'on',
					scrollBeyondLastLine: false,
					smoothScrolling: true,
					renderWhitespace: 'selection',
					guides: {
						indentation: true,
						highlightActiveIndentation: true
					}
				});

				monacoEditor.onDidChangeModelContent(function() {
					validateNow();
				});

				monacoEditor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, function() {
					doSave();
				});

				modeBadge.style.background = '#2563eb';
				modeBadge.textContent = 'Monaco Editor';
				applyEditorTheme();
				validateNow();
			}).catch(function() {
				modeBadge.style.background = '#d97706';
				modeBadge.textContent = _('Plain Text Mode (Monaco unavailable)');
			});
		}

		return E('div', { class: 'cbi-map' }, [
			E('h2', {}, _('YAML Configuration')),
			E('div', { class: 'cbi-map-descr' }, _('Stored at /etc/homepage/config.yaml and parsed client-side by the static dashboard.')),
			toolbar,
			hostBox,
			helpBox
		]);
	}
});
