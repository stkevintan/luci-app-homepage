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

		var modeBadge = E('span', {
			style: 'display:inline-block;padding:2px 8px;border-radius:999px;background:#475569;color:#fff;font-size:12px;'
		}, _('Loading Monaco...'));

		var validBadge = E('span', {
			style: 'font-size:12px;margin-left:8px;'
		}, '');

		var hostBox = E('div', {
			id: 'hp-editor-host',
			style: 'width:100%;height:560px;border:1px solid rgba(128,128,128,.35);border-radius:8px;overflow:hidden;position:relative;background:#1e1e1e;'
		});

		textareaEl = E('textarea', {
			id: 'hp-yaml-fallback',
			spellcheck: 'false',
			style: 'width:100%;height:100%;box-sizing:border-box;padding:12px 14px;border:0;outline:0;resize:none;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:13px;line-height:1.55;tab-size:2;background:#1e1e1e;color:#e2e8f0;'
		});
		textareaEl.value = initialContent;
		hostBox.appendChild(textareaEl);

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
			_('Homepage-compatible schema (layout / services / bookmarks). Icons support dashboard-icons shorthand (e.g. openwrt), selfh.st shorthand (e.g. sh-fnos), uploaded icons (e.g. /icons/custom.svg), direct URLs, or Emoji.')
		]);

		validateNow();

		/* Try external Monaco CDN, fallback silently to textarea */
		var cdn = (st.monaco_cdn !== undefined) ? st.monaco_cdn : 'https://cdn.jsdelivr.net/npm/monaco-editor@0.52.2/min/vs';
		if (!cdn) {
			modeBadge.textContent = _('Plain Text Mode');
		} else {
			loadMonaco(cdn).then(function(monaco) {
				var curVal = textareaEl.value;
				textareaEl.style.display = 'none';
				var monacoDiv = E('div', { style: 'width:100%;height:100%;' });
				hostBox.appendChild(monacoDiv);

				monacoEditor = monaco.editor.create(monacoDiv, {
					value: curVal,
					language: 'yaml',
					theme: 'vs-dark',
					automaticLayout: true,
					tabSize: 2,
					insertSpaces: true,
					minimap: { enabled: false },
					fontSize: 13,
					lineNumbers: 'on',
					wordWrap: 'on',
					scrollBeyondLastLine: false,
					renderWhitespace: 'boundary'
				});

				monacoEditor.onDidChangeModelContent(function() {
					validateNow();
				});

				monacoEditor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, function() {
					doSave();
				});

				modeBadge.style.background = '#2563eb';
				modeBadge.textContent = 'Monaco Editor';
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
