#!/usr/bin/ucode
'use strict';

import { stat, lsdir, mkdir, unlink, chmod, symlink, rmdir, readfile, writefile } from 'fs';
import * as uci from 'uci';

const STATE_FILE = '/var/run/homepage.state';
const STATIC_DIR = '/usr/share/homepage/www';
const CONFIG_DIR = '/etc/homepage';
const ASSETS_DIR = '/etc/homepage/assets';
const BING_DIR = '/tmp/homepage/bing';
const PORT_WWW = '/tmp/homepage/www';
const LUCI_RES = '/www/luci-static/resources/homepage';
const MARKER = '.homepage-managed';

const RESERVED_SUBPATHS = {
	'cgi-bin': true,
	'luci-static': true,
	'www': true,
	'index.html': true,
	'favicon.ico': true,
	'robots.txt': true
};

function ensureDir(path) {
	let parts = split(path, '/');
	let cur = '';
	for (let p in parts) {
		if (!length(p)) continue;
		cur += '/' + p;
		if (!stat(cur)) {
			mkdir(cur, 0o755);
			chmod(cur, 0o755);
		}
	}
}

function sanitizeSubpath(raw) {
	let s = trim(raw || '');
	s = replace(s, /^\/+|\/+$/g, '');
	s = replace(s, /[^A-Za-z0-9_-]/g, '');
	if (!length(s) || RESERVED_SUBPATHS[s])
		return 'home';
	return s;
}

function cleanManagedDir(dir) {
	if (!dir || dir == '/' || dir == '/www')
		return;
	if (!stat(dir + '/' + MARKER))
		return;
	let entries = lsdir(dir) || [];
	for (let name in entries) {
		if (name == '.' || name == '..') continue;
		unlink(dir + '/' + name);
	}
	rmdir(dir);
}

function linkFile(src, dst) {
	unlink(dst);
	symlink(src, dst);
}

function readJsonFile(path) {
	let raw = readfile(path);
	if (!raw) return null;
	try {
		return json(raw);
	} catch (e) {
		return null;
	}
}

function writeFile644(path, content) {
	writefile(path, content);
	chmod(path, 0o644);
}

function readConfig() {
	let c = uci.cursor();
	c.load('homepage');
	let get = (k, d) => {
		let v = c.get('homepage', 'main', k);
		return (v != null && v !== '') ? v : d;
	};
	return {
		enabled: get('enabled', '1') == '1',
		host_mode: get('host_mode', 'subpath') == 'port' ? 'port' : 'subpath',
		subpath: sanitizeSubpath(get('subpath', 'home')),
		port: int(get('port', '8088')) || 8088,
		title: get('title', 'HomeLab'),
		favicon_mode: get('favicon_mode', 'default'),
		favicon_upload: get('favicon_upload', ''),
		favicon_url: get('favicon_url', ''),
		theme: get('theme', 'dark'),
		open_new_tab: get('open_new_tab', '1') == '1',
		search_enabled: get('search_enabled', '1') == '1',
		search_provider: get('search_provider', 'google'),
		search_url: get('search_url', ''),
		layout_columns: int(get('layout_columns', '4')) || 4,
		icon_cdn: get('icon_cdn', '0') == '1',
		bg_mode: get('bg_mode', 'color'),
		bg_upload: get('bg_upload', ''),
		bg_url: get('bg_url', ''),
		bg_color: get('bg_color', '#0f172a'),
		bg_blur: int(get('bg_blur', '0')) || 0,
		bg_brightness: int(get('bg_brightness', '65')) || 65,
		bg_saturate: int(get('bg_saturate', '85')) || 85,
		bg_opacity: int(get('bg_opacity', '65')) || 65,
		bing_mkt: get('bing_mkt', 'en-US'),
		bing_resolution: get('bing_resolution', '1920x1080'),
		bing_auto_update: get('bing_auto_update', '0') == '1',
		monaco_cdn: get('monaco_cdn', '')
	};
}

function buildSettingsJson(cfg) {
	let bingMeta = readJsonFile(BING_DIR + '/meta.json') || {};
	let bingImg = stat(BING_DIR + '/bing.jpg');
	let uploadStat = cfg.bg_upload ? stat(ASSETS_DIR + '/bg/' + cfg.bg_upload) : null;
	let favStat = cfg.favicon_upload ? stat(ASSETS_DIR + '/icons/' + cfg.favicon_upload) : null;

	return {
		title: cfg.title,
		favicon_mode: cfg.favicon_mode,
		favicon_upload: cfg.favicon_upload,
		favicon_local: favStat != null,
		favicon_v: favStat ? favStat.mtime : 0,
		favicon_url: cfg.favicon_url,
		theme: cfg.theme,
		host_mode: cfg.host_mode,
		open_new_tab: cfg.open_new_tab,
		search_enabled: cfg.search_enabled,
		search_provider: cfg.search_provider,
		search_url: cfg.search_url,
		layout_columns: cfg.layout_columns,
		icon_cdn: cfg.icon_cdn,
		bg_mode: cfg.bg_mode,
		bg_upload: cfg.bg_upload,
		bg_v: uploadStat ? uploadStat.mtime : 0,
		bg_url: cfg.bg_url,
		bg_color: cfg.bg_color,
		bg_blur: cfg.bg_blur,
		bg_brightness: cfg.bg_brightness,
		bg_saturate: cfg.bg_saturate,
		bg_opacity: cfg.bg_opacity,
		bing_local: bingImg != null,
		bing_v: bingImg ? bingImg.mtime : (bingMeta.updated_at || 0),
		bing_url: bingMeta.url || '',
		bing_copyright: bingMeta.copyright || '',
		bing_link: bingMeta.copyrightlink || ''
	};
}

function doCleanup() {
	let prev = readJsonFile(STATE_FILE);
	if (prev && prev.dir && prev.dir != PORT_WWW) {
		cleanManagedDir(prev.dir);
	}
	cleanManagedDir(PORT_WWW);
	unlink(STATE_FILE);
}

function doSync() {
	ensureDir(CONFIG_DIR);
	ensureDir(ASSETS_DIR + '/bg');
	ensureDir(ASSETS_DIR + '/icons');
	ensureDir(BING_DIR);
	ensureDir(LUCI_RES);

	linkFile(ASSETS_DIR, LUCI_RES + '/assets');
	linkFile(BING_DIR, LUCI_RES + '/bing');
	linkFile(STATIC_DIR + '/yaml.js', LUCI_RES + '/yaml.js');
	linkFile(STATIC_DIR + '/favicon.svg', LUCI_RES + '/favicon.svg');

	let cfg = readConfig();
	let prev = readJsonFile(STATE_FILE);

	if (!cfg.enabled) {
		doCleanup();
		return;
	}

	let targetDir = (cfg.host_mode == 'port') ? PORT_WWW : ('/www/' + cfg.subpath);

	if (prev && prev.dir && prev.dir != targetDir) {
		cleanManagedDir(prev.dir);
	}

	ensureDir(targetDir);
	writeFile644(targetDir + '/' + MARKER, 'luci-app-homepage\n');

	for (let f in ['index.html', 'app.css', 'app.js', 'yaml.js', 'favicon.svg']) {
		linkFile(STATIC_DIR + '/' + f, targetDir + '/' + f);
	}
	linkFile(CONFIG_DIR + '/config.yaml', targetDir + '/config.yaml');
	linkFile(ASSETS_DIR, targetDir + '/assets');
	linkFile(BING_DIR, targetDir + '/bing');

	let settingsObj = buildSettingsJson(cfg);
	writeFile644(targetDir + '/settings.json', sprintf('%J\n', settingsObj));
	writeFile644(STATE_FILE, sprintf('%J\n', {
		dir: targetDir,
		host_mode: cfg.host_mode,
		subpath: cfg.subpath,
		port: cfg.port
	}));
}

let action = ARGV[0] || 'sync';
if (action == 'cleanup') {
	doCleanup();
} else if (action == 'settings') {
	let prev = readJsonFile(STATE_FILE);
	if (prev && prev.dir && stat(prev.dir)) {
		let cfg = readConfig();
		writeFile644(prev.dir + '/settings.json', sprintf('%J\n', buildSettingsJson(cfg)));
	}
} else {
	doSync();
}
