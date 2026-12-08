'use strict';

import { stat, lsdir, mkdir, unlink, chmod, rename, readfile, writefile } from 'fs';
import * as uci from 'uci';

const CONFIG_PATH = '/etc/homepage/config.yaml';
const ASSETS_BASE = '/etc/homepage/assets';
const BING_DIR = '/tmp/homepage/bing';
const UPLOAD_TMP = '/tmp/homepage_upload.tmp';
const STATE_FILE = '/var/run/homepage.state';
const MAX_YAML_BYTES = 524288;
const MAX_UPLOAD_BYTES = 5242880;

const ALLOWED_EXTS = {
	'png': true,
	'jpg': true,
	'jpeg': true,
	'webp': true,
	'gif': true,
	'svg': true,
	'ico': true
};

function readJsonFile(path) {
	let raw = readfile(path);
	if (!raw) return null;
	try { return json(raw); } catch (e) { return null; }
}

function validKind(kind) {
	return (kind == 'bg' || kind == 'icons') ? kind : null;
}

function sanitizeFilename(raw) {
	let name = trim(raw || '');
	let parts = split(replace(name, /\\/g, '/'), '/');
	name = parts[length(parts) - 1] || '';
	name = replace(name, /[^A-Za-z0-9._-]/g, '_');
	name = replace(name, /^\.+/, '');
	if (!length(name) || length(name) > 96) return null;
	let dot = rindex(name, '.');
	if (dot <= 0) return null;
	let ext = lc(substr(name, dot + 1));
	if (!ALLOWED_EXTS[ext]) return null;
	return name;
}

function ensureDir(path) {
	if (!stat(path)) {
		mkdir(path, 0o755);
		chmod(path, 0o755);
	}
}

function buildRenamedFilename(oldName, rawNewName) {
	let oldDot = rindex(oldName, '.');
	if (oldDot <= 0)
		return { ok: false, error: 'Invalid original file name' };
	let oldExt = lc(substr(oldName, oldDot + 1));
	if (!ALLOWED_EXTS[oldExt])
		return { ok: false, error: 'Unsupported file extension' };
	if (type(rawNewName) != 'string')
		return { ok: false, error: 'Invalid file name' };

	let s = trim(rawNewName);
	if (!length(s))
		return { ok: false, error: 'File name cannot be empty' };
	if (index(s, '/') >= 0 || index(s, '\\') >= 0)
		return { ok: false, error: 'File name must not contain path separators' };

	let suffix = '.' + oldExt;
	let stem = s;
	if (length(s) > length(suffix) && lc(substr(s, length(s) - length(suffix))) == suffix) {
		stem = substr(s, 0, length(s) - length(suffix));
	} else {
		let dot = rindex(s, '.');
		if (dot > 0) {
			let maybeExt = lc(substr(s, dot + 1));
			if (ALLOWED_EXTS[maybeExt] && maybeExt != oldExt)
				return { ok: false, error: 'File extension must remain .' + oldExt };
		}
	}

	if (!length(stem) || substr(stem, 0, 1) == '.' || substr(stem, length(stem) - 1, 1) == '.' || index(stem, '..') >= 0)
		return { ok: false, error: 'Invalid file name' };
	if (!match(stem, /^[A-Za-z0-9._-]+$/))
		return { ok: false, error: 'Use only letters, numbers, dots, hyphens, and underscores' };

	let finalName = stem + '.' + oldExt;
	if (length(finalName) > 96 || sanitizeFilename(finalName) != finalName)
		return { ok: false, error: 'Invalid file name (max 96 characters)' };

	return { ok: true, name: finalName };
}

function replaceYamlIconRefs(content, oldName, newName) {
	let needle = '/icons/' + oldName;
	let replacement = '/icons/' + newName;
	let parts = split(content, needle);
	if (length(parts) <= 1)
		return { content: content, count: 0 };

	let out = parts[0];
	let count = 0;
	let lastIdx = length(parts) - 1;

	for (let i = 0; i < lastIdx; i++) {
		let left = parts[i];
		let right = parts[i + 1];
		let prev = length(left) > 0
			? substr(left, length(left) - 1, 1)
			: (i == 0 ? '' : substr(needle, length(needle) - 1, 1));
		let next = length(right) > 0
			? substr(right, 0, 1)
			: (i + 1 == lastIdx ? '' : '/');
		let prevOk = (prev == '' || index(" \t\r\n'\":[{,", prev) >= 0);
		let nextOk = (next == '' || index(" \t\r\n'\",}]#?", next) >= 0);
		if (prevOk && nextOk) {
			out += replacement + right;
			count++;
		} else {
			out += needle + right;
		}
	}

	return { content: out, count: count };
}

const methods = {
	status: {
		call: function() {
			let c = uci.cursor();
			c.load('homepage');
			let get = (k, d) => {
				let v = c.get('homepage', 'main', k);
				return (v != null && v !== '') ? v : d;
			};
			let st = readJsonFile(STATE_FILE) || {};
			let bingMeta = readJsonFile(BING_DIR + '/meta.json') || {};
			let bingImg = stat(BING_DIR + '/bing.jpg');
			let yamlStat = stat(CONFIG_PATH);

			return {
				enabled: get('enabled', '1') == '1',
				host_mode: get('host_mode', 'subpath'),
				subpath: st.subpath || get('subpath', 'home'),
				port: int(st.port || get('port', '8088')) || 8088,
				active_dir: st.dir || '',
				active: st.dir != null && stat(st.dir + '/index.html') != null,
				bg_mode: get('bg_mode', 'color'),
				bg_upload: get('bg_upload', ''),
				favicon_mode: get('favicon_mode', 'default'),
				favicon_upload: get('favicon_upload', ''),
				favicon_url: get('favicon_url', ''),
				icon_cdn: get('icon_cdn', '0') == '1',
				monaco_cdn: get('monaco_cdn', ''),
				yaml_size: yamlStat ? yamlStat.size : 0,
				bing: {
					has_image: bingImg != null,
					mtime: bingImg ? bingImg.mtime : 0,
					url: bingMeta.url || '',
					copyright: bingMeta.copyright || '',
					copyrightlink: bingMeta.copyrightlink || '',
					startdate: bingMeta.startdate || '',
					mkt: bingMeta.mkt || get('bing_mkt', 'en-US'),
					resolution: bingMeta.resolution || get('bing_resolution', '1920x1080')
				}
			};
		}
	},

	get_yaml: {
		call: function() {
			let content = readfile(CONFIG_PATH) || '';
			let st = stat(CONFIG_PATH);
			return {
				content: content,
				size: st ? st.size : length(content),
				mtime: st ? st.mtime : 0
			};
		}
	},

	save_yaml: {
		args: { content: 'string' },
		call: function(req) {
			let content = req.args.content;
			if (type(content) != 'string')
				return { ok: false, error: 'Invalid content' };
			if (length(content) > MAX_YAML_BYTES)
				return { ok: false, error: 'YAML exceeds 512 KB limit' };

			ensureDir('/etc/homepage');
			let tmp = CONFIG_PATH + '.tmp';
			let ok = writefile(tmp, content);
			if (ok == null)
				return { ok: false, error: 'Failed to write config.yaml' };
			chmod(tmp, 0o644);
			if (!rename(tmp, CONFIG_PATH)) {
				unlink(tmp);
				return { ok: false, error: 'Failed to save config.yaml' };
			}
			chmod(CONFIG_PATH, 0o644);

			system(['/usr/libexec/homepage-sync.uc', 'sync']);
			let st = stat(CONFIG_PATH);
			return { ok: true, size: st ? st.size : length(content) };
		}
	},

	list_assets: {
		args: { kind: 'string' },
		call: function(req) {
			let kind = validKind(req.args.kind);
			if (!kind) return { ok: false, error: 'Invalid kind', files: [] };

			let dir = ASSETS_BASE + '/' + kind;
			ensureDir('/etc/homepage');
			ensureDir(ASSETS_BASE);
			ensureDir(dir);

			let names = sort(lsdir(dir) || []);
			let files = [];
			for (let name in names) {
				if (name == '.' || name == '..' || substr(name, 0, 1) == '.') continue;
				let st = stat(dir + '/' + name);
				if (!st || st.type != 'file') continue;
				push(files, {
					name: name,
					size: st.size,
					mtime: st.mtime,
					url: '/luci-static/resources/homepage/assets/' + kind + '/' + name + '?v=' + st.mtime
				});
			}
			return { ok: true, files: files };
		}
	},

	import_upload: {
		args: { kind: 'string', filename: 'string', set_active: true },
		call: function(req) {
			let kind = validKind(req.args.kind);
			if (!kind) {
				unlink(UPLOAD_TMP);
				return { ok: false, error: 'Invalid asset kind' };
			}
			let safeName = sanitizeFilename(req.args.filename);
			if (!safeName) {
				unlink(UPLOAD_TMP);
				return { ok: false, error: 'Unsupported file name or extension (png/jpg/jpeg/webp/gif/svg/ico)' };
			}
			let st = stat(UPLOAD_TMP);
			if (!st || st.type != 'file')
				return { ok: false, error: 'Uploaded temp file not found' };
			if (st.size <= 0 || st.size > MAX_UPLOAD_BYTES) {
				unlink(UPLOAD_TMP);
				return { ok: false, error: 'File size must be between 1 B and 5 MB' };
			}

			let data = readfile(UPLOAD_TMP);
			unlink(UPLOAD_TMP);
			if (data == null)
				return { ok: false, error: 'Failed to read uploaded file' };

			ensureDir('/etc/homepage');
			ensureDir(ASSETS_BASE);
			let dir = ASSETS_BASE + '/' + kind;
			ensureDir(dir);

			let dst = dir + '/' + safeName;
			if (writefile(dst, data) == null)
				return { ok: false, error: 'Failed to save asset (check free flash space)' };
			chmod(dst, 0o644);

			if (req.args.set_active) {
				let c = uci.cursor();
				c.load('homepage');
				if (kind == 'bg') {
					c.set('homepage', 'main', 'bg_mode', 'upload');
					c.set('homepage', 'main', 'bg_upload', safeName);
					c.commit('homepage');
				} else if (kind == 'icons') {
					c.set('homepage', 'main', 'favicon_mode', 'upload');
					c.set('homepage', 'main', 'favicon_upload', safeName);
					c.commit('homepage');
				}
			}

			system(['/usr/libexec/homepage-sync.uc', 'sync']);
			let dstStat = stat(dst);
			return {
				ok: true,
				name: safeName,
				size: dstStat ? dstStat.size : length(data),
				url: '/luci-static/resources/homepage/assets/' + kind + '/' + safeName + '?v=' + (dstStat ? dstStat.mtime : 0)
			};
		}
	},

	rename_asset: {
		args: { kind: 'string', old_name: 'string', new_name: 'string', update_yaml: true },
		call: function(req) {
			let kind = validKind(req.args.kind);
			if (!kind) return { ok: false, error: 'Invalid kind' };

			let oldSafe = sanitizeFilename(req.args.old_name);
			if (!oldSafe || oldSafe != req.args.old_name)
				return { ok: false, error: 'Invalid original file name' };

			let dir = ASSETS_BASE + '/' + kind;
			let src = dir + '/' + oldSafe;
			let srcStat = stat(src);
			if (!srcStat || srcStat.type != 'file')
				return { ok: false, error: 'File not found' };

			let built = buildRenamedFilename(oldSafe, req.args.new_name);
			if (!built.ok)
				return built;

			let newSafe = built.name;
			if (newSafe == oldSafe)
				return { ok: true, name: oldSafe, unchanged: true, yaml_updated: 0 };

			let dst = dir + '/' + newSafe;
			if (stat(dst))
				return { ok: false, error: 'A file with this name already exists' };

			if (!rename(src, dst))
				return { ok: false, error: 'Failed to rename file' };
			chmod(dst, 0o644);

			if (kind == 'bg') {
				let c = uci.cursor();
				c.load('homepage');
				if (c.get('homepage', 'main', 'bg_upload') == oldSafe) {
					c.set('homepage', 'main', 'bg_upload', newSafe);
					c.commit('homepage');
				}
			} else if (kind == 'icons') {
				let c = uci.cursor();
				c.load('homepage');
				if (c.get('homepage', 'main', 'favicon_upload') == oldSafe) {
					c.set('homepage', 'main', 'favicon_upload', newSafe);
					c.commit('homepage');
				}
			}

			let yamlUpdated = 0;
			let yamlError = null;
			if (kind == 'icons' && req.args.update_yaml) {
				let yamlRaw = readfile(CONFIG_PATH);
				if (yamlRaw != null && length(yamlRaw) > 0) {
					let res = replaceYamlIconRefs(yamlRaw, oldSafe, newSafe);
					if (res.count > 0) {
						let tmp = CONFIG_PATH + '.tmp';
						if (writefile(tmp, res.content) != null) {
							chmod(tmp, 0o644);
							if (rename(tmp, CONFIG_PATH)) {
								chmod(CONFIG_PATH, 0o644);
								yamlUpdated = res.count;
							} else {
								unlink(tmp);
								yamlError = 'Failed to update config.yaml';
							}
						} else {
							yamlError = 'Failed to update config.yaml';
						}
					}
				}
			}

			system(['/usr/libexec/homepage-sync.uc', 'sync']);
			let dstStat = stat(dst);
			let result = {
				ok: true,
				name: newSafe,
				yaml_updated: yamlUpdated,
				url: '/luci-static/resources/homepage/assets/' + kind + '/' + newSafe + '?v=' + (dstStat ? dstStat.mtime : 0)
			};
			if (yamlError) result.yaml_error = yamlError;
			return result;
		}
	},

	delete_asset: {
		args: { kind: 'string', name: 'string' },
		call: function(req) {
			let kind = validKind(req.args.kind);
			if (!kind) return { ok: false, error: 'Invalid kind' };
			let safeName = sanitizeFilename(req.args.name);
			if (!safeName || safeName != req.args.name)
				return { ok: false, error: 'Invalid file name' };

			let dst = ASSETS_BASE + '/' + kind + '/' + safeName;
			if (!stat(dst))
				return { ok: false, error: 'File not found' };

			unlink(dst);

			if (kind == 'bg') {
				let c = uci.cursor();
				c.load('homepage');
				if (c.get('homepage', 'main', 'bg_upload') == safeName) {
					c.set('homepage', 'main', 'bg_upload', '');
					c.commit('homepage');
				}
			} else if (kind == 'icons') {
				let c = uci.cursor();
				c.load('homepage');
				if (c.get('homepage', 'main', 'favicon_upload') == safeName) {
					c.set('homepage', 'main', 'favicon_upload', '');
					c.commit('homepage');
				}
			}
			system(['/usr/libexec/homepage-sync.uc', 'sync']);
			return { ok: true };
		}
	},

	refresh_bing: {
		args: { mkt: 'string', resolution: 'string' },
		call: function(req) {
			let mkt = req.args.mkt || '';
			let res = req.args.resolution || '';
			if (mkt && !match(mkt, /^[A-Za-z]{2}-[A-Za-z]{2}$/))
				return { ok: false, error: 'Invalid market code' };
			if (res && !match(res, /^(1920x1080|UHD|1366x768)$/))
				return { ok: false, error: 'Invalid resolution' };

			let cmd = ['/usr/libexec/homepage-bing.sh'];
			if (mkt) {
				push(cmd, mkt);
				if (res) push(cmd, res);
			}
			let rc = system(cmd);
			let bingMeta = readJsonFile(BING_DIR + '/meta.json') || {};
			let bingImg = stat(BING_DIR + '/bing.jpg');
			if (rc != 0 || !bingImg) {
				return { ok: false, error: 'Bing wallpaper fetch failed (exit ' + rc + ')' };
			}
			system(['/usr/libexec/homepage-sync.uc', 'sync']);
			return {
				ok: true,
				bing: {
					has_image: true,
					mtime: bingImg.mtime,
					url: bingMeta.url || '',
					copyright: bingMeta.copyright || '',
					copyrightlink: bingMeta.copyrightlink || '',
					startdate: bingMeta.startdate || '',
					preview: '/luci-static/resources/homepage/bing/bing.jpg?v=' + bingImg.mtime
				}
			};
		}
	},

	apply: {
		call: function() {
			let rc = system(['/etc/init.d/homepage', 'restart']);
			return { ok: rc == 0, code: rc };
		}
	}
};

return { 'luci.homepage': methods };
