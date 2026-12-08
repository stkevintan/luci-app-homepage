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

function fmtSize(bytes) {
	if (bytes < 1024) return bytes + ' B';
	if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
	return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
}

function uploadFile(file, kind, setActive) {
	if (file.size > 5 * 1024 * 1024) {
		return Promise.reject(new Error(_('File size must not exceed 5 MB')));
	}
	var fd = new FormData();
	fd.append('sessionid', rpc.getSessionID());
	fd.append('filename', '/tmp/homepage_upload.tmp');
	fd.append('filedata', file);
	return request.post(L.env.cgi_base + '/cgi-upload', fd, { timeout: 0 }).then(function(res) {
		if (!res.ok) throw new Error(_('Upload failed (HTTP %d)').format(res.status));
		return callImportUpload(kind, file.name, !!setActive);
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
		var bing = st.bing || {};

		function makeUploadButton(label, accept, kind, setActive) {
			var input = E('input', { type: 'file', accept: accept, style: 'display:none;' });
			var btn = E('button', {
				type: 'button',
				class: 'btn cbi-button cbi-button-add',
				click: function() { input.value = ''; input.click(); }
			}, label);

			input.addEventListener('change', function() {
				var file = input.files && input.files[0];
				if (!file) return;
				btn.disabled = true;
				uploadFile(file, kind, setActive).then(function(r) {
					ui.addNotification(null, E('p', {}, _('Uploaded: %s (%s)').format(r.name, fmtSize(r.size))), 'info');
					window.location.reload();
				}).catch(function(err) {
					btn.disabled = false;
					ui.addNotification(null, E('p', {}, _('Upload failed: %s').format(err.message || err)), 'error');
				});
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
					makeUploadButton(_('Upload & Activate Wallpaper'), '.png,.jpg,.jpeg,.webp,.gif', 'bg', true)
				]),
				bgGrid
			]),
			E('div', { class: 'cbi-section', style: 'padding:14px 16px;' }, [
				E('div', { style: 'display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;' }, [
					E('h3', { style: 'margin:0;' }, _('Custom Icons')),
					makeUploadButton(_('Upload Icon (SVG/PNG/ICO)'), '.svg,.png,.jpg,.jpeg,.webp,.ico', 'icons', false)
				]),
				iconGrid
			])
		]);
	}
});
