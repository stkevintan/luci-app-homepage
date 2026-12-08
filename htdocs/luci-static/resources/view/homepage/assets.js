'use strict';
'require view';
'require rpc';
'require ui';
'require uci';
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

var callRenameAsset = rpc.declare({
	object: 'luci.homepage',
	method: 'rename_asset',
	params: ['kind', 'old_name', 'new_name', 'update_yaml'],
	reject: true
});

var callDeleteAsset = rpc.declare({
	object: 'luci.homepage',
	method: 'delete_asset',
	params: ['kind', 'name'],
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

var ALL_ALLOWED_EXTS = {
	png: true,
	jpg: true,
	jpeg: true,
	webp: true,
	gif: true,
	svg: true,
	ico: true
};

var ALLOWED_EXTS_BY_KIND = {
	bg: { png: true, jpg: true, jpeg: true, webp: true, gif: true },
	icons: ALL_ALLOWED_EXTS
};

function fmtSize(bytes) {
	if (bytes < 1024) return bytes + ' B';
	if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
	return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
}

function splitFilename(name) {
	var base = String(name || '').replace(/\\/g, '/').split('/').pop() || '';
	var dot = base.lastIndexOf('.');
	if (dot <= 0 || dot === base.length - 1) {
		return { stem: base, ext: '' };
	}
	return {
		stem: base.slice(0, dot),
		ext: base.slice(dot + 1).toLowerCase()
	};
}

function suggestAssetStem(rawName, kind) {
	var parsed = splitFilename(rawName);
	var ext = parsed.ext;
	var stem = parsed.stem
		.replace(/[^A-Za-z0-9._-]+/g, '_')
		.replace(/\.{2,}/g, '.')
		.replace(/^[._]+|[._]+$/g, '');
	if (!stem) stem = (kind === 'bg') ? 'wallpaper' : 'icon';
	var maxStem = Math.max(1, 96 - (ext ? ext.length + 1 : 0));
	if (stem.length > maxStem) {
		stem = stem.slice(0, maxStem).replace(/\.+$/, '');
		if (!stem) stem = (kind === 'bg') ? 'wallpaper' : 'icon';
	}
	return stem;
}

function validateAssetStem(rawInput, origExt) {
	var s = String(rawInput || '').trim();
	if (!s) {
		return { ok: false, error: _('File name cannot be empty') };
	}
	if (s.indexOf('/') >= 0 || s.indexOf('\\') >= 0) {
		return { ok: false, error: _('File name must not contain path separators') };
	}
	var suffix = '.' + origExt;
	var stem = s;
	if (s.length > suffix.length && s.slice(s.length - suffix.length).toLowerCase() === suffix) {
		stem = s.slice(0, s.length - suffix.length);
	} else {
		var dot = s.lastIndexOf('.');
		if (dot > 0) {
			var maybeExt = s.slice(dot + 1).toLowerCase();
			if (ALL_ALLOWED_EXTS[maybeExt] && maybeExt !== origExt) {
				return { ok: false, error: _('File extension must remain .%s').format(origExt) };
			}
		}
	}
	if (!stem || stem.charAt(0) === '.' || stem.charAt(stem.length - 1) === '.' || stem.indexOf('..') >= 0) {
		return { ok: false, error: _('Invalid file name') };
	}
	if (!/^[A-Za-z0-9._-]+$/.test(stem)) {
		return { ok: false, error: _('Use only letters, numbers, dots, hyphens, and underscores') };
	}
	var finalName = stem + suffix;
	if (finalName.length > 96) {
		return { ok: false, error: _('File name must not exceed 96 characters') };
	}
	return { ok: true, stem: stem, name: finalName };
}

function uploadFile(file, kind, setActive, targetFilename) {
	if (file.size > 5 * 1024 * 1024) {
		return Promise.reject(new Error(_('File size must not exceed 5 MB')));
	}
	var fd = new FormData();
	fd.append('sessionid', rpc.getSessionID());
	fd.append('filename', '/tmp/homepage_upload.tmp');
	fd.append('filedata', file);
	return request.post(L.env.cgi_base + '/cgi-upload', fd, { timeout: 0 }).then(function(res) {
		if (!res.ok) throw new Error(_('Upload failed (HTTP %d)').format(res.status));
		return callImportUpload(kind, targetFilename || file.name, !!setActive);
	}).then(function(r) {
		if (!r || !r.ok) throw new Error((r && r.error) || _('Import failed'));
		return r;
	});
}

function copyText(text) {
	if (navigator.clipboard && navigator.clipboard.writeText) {
		return navigator.clipboard.writeText(text).catch(function() {});
	}
	var ta = document.createElement('textarea');
	ta.value = text;
	document.body.appendChild(ta);
	ta.select();
	try { document.execCommand('copy'); } catch (e) {}
	ta.remove();
	return Promise.resolve();
}

return view.extend({
	handleSave: null,
	handleSaveApply: null,
	handleReset: null,

	load: function() {
		return Promise.all([
			callStatus().catch(function() { return {}; }),
			callListAssets('bg').catch(function() { return { files: [] }; }),
			callListAssets('icons').catch(function() { return { files: [] }; }),
			uci.load('homepage')
		]);
	},

	render: function(data) {
		var st = data[0] || {};
		var bgList = (data[1] && data[1].files) || [];
		var iconList = (data[2] && data[2].files) || [];
		var bgNames = bgList.map(function(f) { return f.name; });
		var iconNames = iconList.map(function(f) { return f.name; });
		var bing = st.bing || {};

		function openUploadModal(file, kind, setActive, existingNames) {
			var parsed = splitFilename(file.name);
			var origExt = parsed.ext;
			var previewUrl = (typeof URL !== 'undefined' && URL.createObjectURL) ? URL.createObjectURL(file) : '';
			var busy = false;

			function cleanup() {
				if (previewUrl && typeof URL !== 'undefined' && URL.revokeObjectURL) {
					try { URL.revokeObjectURL(previewUrl); } catch (e) {}
					previewUrl = '';
				}
			}

			var nameInput = E('input', {
				type: 'text',
				class: 'cbi-input-text',
				value: suggestAssetStem(file.name, kind),
				style: 'flex:1;min-width:140px;'
			});
			var statusEl = E('div', { style: 'font-size:12px;margin-top:6px;min-height:18px;' });
			var cancelBtn = E('button', {
				type: 'button',
				class: 'btn cbi-button',
				click: function() {
					if (busy) return;
					cleanup();
					ui.hideModal();
				}
			}, _('Cancel'));
			var submitBtn = E('button', {
				type: 'button',
				class: 'btn cbi-button cbi-button-action'
			}, _('Upload'));

			function refreshValidation() {
				var res = validateAssetStem(nameInput.value, origExt);
				if (!res.ok) {
					statusEl.style.color = '#ef4444';
					statusEl.style.opacity = '1';
					statusEl.textContent = res.error;
					submitBtn.disabled = true;
					return null;
				}
				submitBtn.disabled = false;
				if (existingNames.indexOf(res.name) >= 0) {
					statusEl.style.color = '#d97706';
					statusEl.style.opacity = '1';
					statusEl.textContent = _('A file with this name already exists and will be overwritten.');
				} else {
					statusEl.style.color = '';
					statusEl.style.opacity = '.8';
					statusEl.textContent = (kind === 'icons')
						? _('YAML reference: %s').format('/icons/' + res.name)
						: _('Target file: %s').format(res.name);
				}
				return res;
			}

			function doUpload() {
				if (busy) return;
				var res = refreshValidation();
				if (!res) return;
				busy = true;
				nameInput.disabled = true;
				submitBtn.disabled = true;
				cancelBtn.disabled = true;
				submitBtn.textContent = _('Uploading...');
				uploadFile(file, kind, setActive, res.name).then(function(r) {
					cleanup();
					ui.hideModal();
					ui.addNotification(null, E('p', {}, _('Uploaded: %s (%s)').format(r.name, fmtSize(r.size))), 'info');
					window.location.reload();
				}).catch(function(err) {
					busy = false;
					nameInput.disabled = false;
					cancelBtn.disabled = false;
					submitBtn.textContent = _('Upload');
					refreshValidation();
					statusEl.style.color = '#ef4444';
					statusEl.style.opacity = '1';
					statusEl.textContent = _('Upload failed: %s').format(err.message || err);
				});
			}

			nameInput.addEventListener('input', refreshValidation);
			nameInput.addEventListener('keydown', function(ev) {
				if (ev.key === 'Enter') {
					ev.preventDefault();
					doUpload();
				} else if (ev.key === 'Escape' && !busy) {
					ev.preventDefault();
					cleanup();
					ui.hideModal();
				}
			});
			submitBtn.addEventListener('click', doUpload);
			refreshValidation();

			var previewChildren = [];
			if (previewUrl) {
				previewChildren.push(E('img', {
					src: previewUrl,
					alt: file.name,
					style: kind === 'bg'
						? 'width:112px;height:64px;object-fit:cover;border-radius:6px;background:#111;flex:none;'
						: 'width:48px;height:48px;object-fit:contain;border-radius:6px;background:rgba(128,128,128,.12);padding:4px;flex:none;'
				}));
			}
			previewChildren.push(E('div', { style: 'min-width:0;font-size:12px;opacity:.8;word-break:break-all;' }, [
				E('div', { style: 'font-weight:600;' }, file.name),
				E('div', {}, fmtSize(file.size))
			]));

			ui.showModal(kind === 'icons' ? _('Upload Icon') : _('Upload Wallpaper'), [
				E('div', { style: 'display:flex;align-items:center;gap:12px;margin-bottom:12px;' }, previewChildren),
				E('label', { style: 'display:block;font-size:12px;font-weight:600;margin-bottom:6px;' }, _('File name')),
				E('div', { style: 'display:flex;align-items:center;gap:6px;' }, [
					nameInput,
					E('code', { style: 'padding:4px 8px;border-radius:4px;font-size:12px;flex:none;' }, '.' + origExt)
				]),
				statusEl,
				E('div', { class: 'right', style: 'margin-top:16px;display:flex;justify-content:flex-end;gap:8px;' }, [
					cancelBtn,
					submitBtn
				])
			]);

			window.setTimeout(function() {
				try {
					nameInput.focus();
					nameInput.select();
				} catch (e) {}
			}, 20);
		}

		function openRenameModal(kind, file, existingNames) {
			var parsed = splitFilename(file.name);
			var origExt = parsed.ext;
			if (!origExt) {
				ui.addNotification(null, E('p', {}, _('Invalid file name')), 'error');
				return;
			}
			var busy = false;
			var renamedNeedsReload = false;

			var nameInput = E('input', {
				type: 'text',
				class: 'cbi-input-text',
				value: parsed.stem,
				style: 'flex:1;min-width:140px;'
			});
			var updateYamlCb = (kind === 'icons')
				? E('input', { type: 'checkbox', checked: '', style: 'margin-right:6px;' })
				: null;
			var statusEl = E('div', { style: 'font-size:12px;margin-top:6px;min-height:18px;' });
			var cancelBtn = E('button', {
				type: 'button',
				class: 'btn cbi-button',
				click: function() {
					if (busy) return;
					ui.hideModal();
					if (renamedNeedsReload) window.location.reload();
				}
			}, _('Cancel'));
			var submitBtn = E('button', {
				type: 'button',
				class: 'btn cbi-button cbi-button-action'
			}, _('Rename'));

			function refreshValidation() {
				var res = validateAssetStem(nameInput.value, origExt);
				if (!res.ok) {
					statusEl.style.color = '#ef4444';
					statusEl.style.opacity = '1';
					statusEl.textContent = res.error;
					submitBtn.disabled = true;
					return null;
				}
				if (res.name !== file.name && existingNames.indexOf(res.name) >= 0) {
					statusEl.style.color = '#ef4444';
					statusEl.style.opacity = '1';
					statusEl.textContent = _('A file with this name already exists');
					submitBtn.disabled = true;
					return null;
				}
				submitBtn.disabled = false;
				statusEl.style.color = '';
				statusEl.style.opacity = '.8';
				statusEl.textContent = (kind === 'icons')
					? _('YAML reference: %s').format('/icons/' + res.name)
					: _('Target file: %s').format(res.name);
				return res;
			}

			function doRename() {
				if (busy) return;
				var res = refreshValidation();
				if (!res) return;
				if (res.name === file.name) {
					ui.hideModal();
					return;
				}
				busy = true;
				nameInput.disabled = true;
				submitBtn.disabled = true;
				cancelBtn.disabled = true;
				if (updateYamlCb) updateYamlCb.disabled = true;

				var updateYaml = !!(updateYamlCb && updateYamlCb.checked);
				callRenameAsset(kind, file.name, res.name, updateYaml).then(function(r) {
					if (!r || !r.ok) throw new Error((r && r.error) || _('Rename failed'));
					if (r.unchanged) {
						ui.hideModal();
						return;
					}
					if (r.yaml_error) {
						busy = false;
						renamedNeedsReload = true;
						cancelBtn.disabled = false;
						statusEl.style.color = '#d97706';
						statusEl.style.opacity = '1';
						statusEl.textContent = _('Renamed to %s, but failed to update config.yaml').format(r.name);
						return;
					}
					ui.hideModal();
					var msg = (r.yaml_updated && r.yaml_updated > 0)
						? _('Renamed to %s (updated %d YAML reference(s))').format(r.name, r.yaml_updated)
						: _('Renamed to %s').format(r.name);
					ui.addNotification(null, E('p', {}, msg), 'info');
					window.location.reload();
				}).catch(function(err) {
					busy = false;
					nameInput.disabled = false;
					cancelBtn.disabled = false;
					if (updateYamlCb) updateYamlCb.disabled = false;
					refreshValidation();
					statusEl.style.color = '#ef4444';
					statusEl.style.opacity = '1';
					statusEl.textContent = _('Rename failed: %s').format(err.message || err);
				});
			}

			nameInput.addEventListener('input', refreshValidation);
			nameInput.addEventListener('keydown', function(ev) {
				if (ev.key === 'Enter') {
					ev.preventDefault();
					doRename();
				} else if (ev.key === 'Escape' && !busy) {
					ev.preventDefault();
					ui.hideModal();
					if (renamedNeedsReload) window.location.reload();
				}
			});
			submitBtn.addEventListener('click', doRename);
			refreshValidation();

			var body = [
				E('div', { style: 'display:flex;align-items:center;gap:12px;margin-bottom:12px;' }, [
					E('img', {
						src: file.url,
						alt: file.name,
						style: kind === 'bg'
							? 'width:112px;height:64px;object-fit:cover;border-radius:6px;background:#111;flex:none;'
							: 'width:48px;height:48px;object-fit:contain;border-radius:6px;background:rgba(128,128,128,.12);padding:4px;flex:none;'
					}),
					E('div', { style: 'min-width:0;font-size:12px;opacity:.8;word-break:break-all;' }, [
						E('div', { style: 'font-weight:600;' }, file.name),
						E('div', {}, fmtSize(file.size))
					])
				]),
				E('label', { style: 'display:block;font-size:12px;font-weight:600;margin-bottom:6px;' }, _('File name')),
				E('div', { style: 'display:flex;align-items:center;gap:6px;' }, [
					nameInput,
					E('code', { style: 'padding:4px 8px;border-radius:4px;font-size:12px;flex:none;' }, '.' + origExt)
				]),
				statusEl
			];
			if (updateYamlCb) {
				body.push(E('label', { style: 'display:flex;align-items:center;font-size:12px;margin-top:10px;cursor:pointer;' }, [
					updateYamlCb,
					_('Also update /icons/%s references in config.yaml').format(file.name)
				]));
			}
			body.push(E('div', { class: 'right', style: 'margin-top:16px;display:flex;justify-content:flex-end;gap:8px;' }, [
				cancelBtn,
				submitBtn
			]));

			ui.showModal(kind === 'icons' ? _('Rename Icon') : _('Rename Wallpaper'), body);

			window.setTimeout(function() {
				try {
					nameInput.focus();
					nameInput.select();
				} catch (e) {}
			}, 20);
		}

		function makeUploadButton(label, accept, kind, setActive, existingNames) {
			var input = E('input', { type: 'file', accept: accept, style: 'display:none;' });
			var btn = E('button', {
				type: 'button',
				class: 'btn cbi-button cbi-button-add',
				click: function() { input.value = ''; input.click(); }
			}, label);

			input.addEventListener('change', function() {
				var file = input.files && input.files[0];
				if (!file) return;
				if (file.size > 5 * 1024 * 1024) {
					ui.addNotification(null, E('p', {}, _('File size must not exceed 5 MB')), 'error');
					return;
				}
				var parsed = splitFilename(file.name);
				var allowed = ALLOWED_EXTS_BY_KIND[kind] || ALL_ALLOWED_EXTS;
				if (!parsed.ext || !allowed[parsed.ext]) {
					ui.addNotification(null, E('p', {}, _('Unsupported file format (%s)').format(parsed.ext || file.name)), 'error');
					return;
				}
				openUploadModal(file, kind, setActive, existingNames);
			});
			return E('span', {}, [input, btn]);
		}

		/* Section 1: Wallpapers */
		var bgGrid = E('div', {
			style: 'display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:14px;margin-top:12px;'
		});

		if (!bgList.length) {
			bgGrid.appendChild(E('div', { style: 'opacity:.7;font-size:13px;' }, _('No local wallpapers yet. Uploaded files are stored in /etc/homepage/assets/bg/.')));
		} else {
			bgList.forEach(function(f) {
				var isCurrent = (st.bg_mode === 'upload' && st.bg_upload === f.name);
				var useBtnAttrs = {
					type: 'button',
					class: 'btn cbi-button cbi-button-action',
					click: function(ev) {
						var b = ev.currentTarget;
						b.disabled = true;
						uci.set('homepage', 'main', 'bg_mode', 'upload');
						uci.set('homepage', 'main', 'bg_upload', f.name);
						uci.save().then(function() {
							return uci.apply();
						}).then(function() {
							return callApply();
						}).then(function() {
							window.location.reload();
						}).catch(function(err) {
							b.disabled = false;
							ui.addNotification(null, E('p', {}, _('Failed to set wallpaper: %s').format(err.message || err)), 'error');
						});
					}
				};
				if (isCurrent) useBtnAttrs.disabled = '';

				bgGrid.appendChild(E('div', {
					style: 'border:1px solid ' + (isCurrent ? '#10b981' : 'rgba(128,128,128,.3)') + ';border-radius:8px;overflow:hidden;display:flex;flex-direction:column;'
				}, [
					E('img', {
						src: f.url,
						alt: f.name,
						style: 'width:100%;height:124px;object-fit:cover;display:block;background:#111;'
					}),
					E('div', { style: 'padding:10px;display:flex;flex-direction:column;gap:8px;' }, [
						E('div', { style: 'font-size:13px;font-weight:600;word-break:break-all;' }, [
							f.name,
							isCurrent ? E('span', { style: 'margin-left:6px;padding:1px 6px;border-radius:4px;background:#10b981;color:#fff;font-size:11px;' }, _('Active')) : ''
						]),
						E('div', { style: 'font-size:11px;opacity:.7;' }, fmtSize(f.size)),
						E('div', { style: 'display:flex;gap:6px;flex-wrap:wrap;' }, [
							E('button', useBtnAttrs, isCurrent ? _('Current Wallpaper') : _('Set as Wallpaper')),
							E('button', {
								type: 'button',
								class: 'btn cbi-button',
								click: function() { openRenameModal('bg', f, bgNames); }
							}, _('Rename')),
							E('button', {
								type: 'button',
								class: 'btn cbi-button cbi-button-remove',
								click: function(ev) {
									if (!window.confirm(_('Delete wallpaper "%s"?').format(f.name))) return;
									var b = ev.currentTarget;
									b.disabled = true;
									callDeleteAsset('bg', f.name).then(function(r) {
										if (r && r.ok === false) throw new Error(r.error || _('Delete failed'));
										window.location.reload();
									}).catch(function(err) {
										b.disabled = false;
										ui.addNotification(null, E('p', {}, _('Delete failed: %s').format(err.message || err)), 'error');
									});
								}
							}, _('Delete'))
						])
					])
				]));
			});
		}

		/* Section 2: Icons */
		var iconGrid = E('div', {
			style: 'display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:12px;margin-top:12px;'
		});

		if (!iconList.length) {
			iconGrid.appendChild(E('div', { style: 'opacity:.7;font-size:13px;' }, _('No custom icons yet. Upload icons and reference them in YAML as "icon: /icons/<filename>".')));
		} else {
			iconList.forEach(function(f) {
				var yamlRef = '/icons/' + f.name;
				var isFavicon = (st.favicon_mode === 'upload' && st.favicon_upload === f.name);
				var favBtnAttrs = {
					type: 'button',
					class: 'btn cbi-button cbi-button-action',
					click: function(ev) {
						var b = ev.currentTarget;
						b.disabled = true;
						uci.set('homepage', 'main', 'favicon_mode', 'upload');
						uci.set('homepage', 'main', 'favicon_upload', f.name);
						uci.save().then(function() {
							return uci.apply();
						}).then(function() {
							return callApply();
						}).then(function() {
							window.location.reload();
						}).catch(function(err) {
							b.disabled = false;
							ui.addNotification(null, E('p', {}, _('Failed to set favicon: %s').format(err.message || err)), 'error');
						});
					}
				};
				if (isFavicon) favBtnAttrs.disabled = '';

				iconGrid.appendChild(E('div', {
					style: 'border:1px solid ' + (isFavicon ? '#10b981' : 'rgba(128,128,128,.3)') + ';border-radius:8px;padding:10px;display:flex;flex-direction:column;gap:8px;'
				}, [
					E('div', { style: 'display:flex;align-items:center;gap:10px;' }, [
						E('img', {
							src: f.url,
							alt: f.name,
							style: 'width:34px;height:34px;object-fit:contain;border-radius:6px;background:rgba(128,128,128,.12);padding:3px;flex:none;'
						}),
						E('div', { style: 'min-width:0;flex:1;' }, [
							E('div', { style: 'font-size:13px;font-weight:600;word-break:break-all;' }, [
								f.name,
								isFavicon ? E('span', { style: 'margin-left:6px;padding:1px 6px;border-radius:4px;background:#10b981;color:#fff;font-size:11px;' }, _('Favicon')) : ''
							]),
							E('div', { style: 'font-size:11px;opacity:.7;' }, fmtSize(f.size))
						])
					]),
					E('code', { style: 'font-size:11px;word-break:break-all;' }, yamlRef),
					E('div', { style: 'display:flex;gap:6px;flex-wrap:wrap;' }, [
						E('button', {
							type: 'button',
							class: 'btn cbi-button',
							click: function() {
								copyText(yamlRef).then(function() {
									ui.addNotification(null, E('p', {}, _('Copied: %s').format(yamlRef)), 'info');
								});
							}
						}, _('Copy Path')),
						E('button', favBtnAttrs, isFavicon ? _('Current Favicon') : _('Set as Favicon')),
						E('button', {
							type: 'button',
							class: 'btn cbi-button',
							click: function() { openRenameModal('icons', f, iconNames); }
						}, _('Rename')),
						E('button', {
							type: 'button',
							class: 'btn cbi-button cbi-button-remove',
							click: function(ev) {
								if (!window.confirm(_('Delete icon "%s"?').format(f.name))) return;
								var b = ev.currentTarget;
								b.disabled = true;
								callDeleteAsset('icons', f.name).then(function(r) {
									if (r && r.ok === false) throw new Error(r.error || _('Delete failed'));
									window.location.reload();
								}).catch(function(err) {
									b.disabled = false;
									ui.addNotification(null, E('p', {}, _('Delete failed: %s').format(err.message || err)), 'error');
								});
							}
						}, _('Delete'))
					])
				]));
			});
		}

		/* Section 3: Bing Daily Wallpaper */
		var bingCard = E('div', {
			class: 'cbi-section',
			style: 'padding:14px 16px;'
		}, [
			E('div', { style: 'display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;' }, [
				E('h3', { style: 'margin:0;' }, _('Bing Daily Wallpaper Cache (/tmp RAM)')),
				E('div', { style: 'display:flex;gap:8px;' }, [
					E('button', {
						type: 'button',
						class: 'btn cbi-button cbi-button-action',
						click: function(ev) {
							var b = ev.currentTarget;
							b.disabled = true;
							callRefreshBing('', '').then(function(r) {
								if (!r || !r.ok) throw new Error((r && r.error) || _('Fetch failed'));
								window.location.reload();
							}).catch(function(err) {
								b.disabled = false;
								ui.addNotification(null, E('p', {}, _('Failed to fetch Bing wallpaper: %s').format(err.message || err)), 'error');
							});
						}
					}, _('Refresh Bing Now')),
					st.bg_mode !== 'bing'
						? E('button', {
							type: 'button',
							class: 'btn cbi-button',
							click: function(ev) {
								var b = ev.currentTarget;
								b.disabled = true;
								uci.set('homepage', 'main', 'bg_mode', 'bing');
								uci.save().then(function() {
									return uci.apply();
								}).then(function() {
									return callApply();
								}).then(function() {
									window.location.reload();
								}).catch(function(err) {
									b.disabled = false;
									ui.addNotification(null, E('p', {}, _('Failed to switch background: %s').format(err.message || err)), 'error');
								});
							}
						}, _('Use Bing Background'))
						: E('span', { style: 'padding:5px 10px;border-radius:6px;background:#10b981;color:#fff;font-size:12px;' }, _('Bing Background Active'))
				])
			]),
			bing.has_image
				? E('div', { style: 'margin-top:12px;display:flex;gap:14px;flex-wrap:wrap;align-items:center;' }, [
					E('img', {
						src: '/luci-static/resources/homepage/bing/bing.jpg?v=' + (bing.mtime || 0),
						style: 'width:260px;max-width:100%;height:146px;object-fit:cover;border-radius:8px;border:1px solid rgba(128,128,128,.3);'
					}),
					E('div', { style: 'flex:1;min-width:200px;font-size:13px;line-height:1.6;' }, [
						E('div', {}, bing.copyright || _('Today\'s wallpaper cached')),
						E('div', { style: 'font-size:12px;opacity:.7;' }, _('Date: %s · Market: %s · Resolution: %s').format(bing.startdate || '-', bing.mkt || '-', bing.resolution || '-'))
					])
				])
				: E('div', { style: 'margin-top:10px;font-size:13px;opacity:.75;' }, _('No Bing wallpaper cached in RAM yet. Click "Refresh Bing Now" to fetch.'))
		]);

		return E('div', { class: 'cbi-map' }, [
			E('h2', {}, _('Wallpapers & Icons')),
			E('div', { class: 'cbi-map-descr' }, _('Uploaded wallpapers and icons are stored in /etc/homepage/assets/ (keep images under 500 KB to conserve router flash). Bing wallpapers are cached in /tmp RAM.')),
			bingCard,
			E('div', { class: 'cbi-section', style: 'padding:14px 16px;' }, [
				E('div', { style: 'display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;' }, [
					E('h3', { style: 'margin:0;' }, _('Local Wallpapers')),
					makeUploadButton(_('Upload & Activate Wallpaper'), '.png,.jpg,.jpeg,.webp,.gif', 'bg', true, bgNames)
				]),
				bgGrid
			]),
			E('div', { class: 'cbi-section', style: 'padding:14px 16px;' }, [
				E('div', { style: 'display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;' }, [
					E('h3', { style: 'margin:0;' }, _('Custom Icons')),
					makeUploadButton(_('Upload Icon (SVG/PNG/ICO)'), '.svg,.png,.jpg,.jpeg,.webp,.ico', 'icons', false, iconNames)
				]),
				iconGrid
			])
		]);
	}
});
