'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');

function parsePoEntries(filePath) {
	const text = fs.readFileSync(filePath, 'utf8');
	const entries = new Map();
	const blocks = text.split(/\r?\n\r?\n/);
	for (const block of blocks) {
		const idMatch = block.match(/msgid\s+((?:"(?:\\.|[^"\\])*"\s*)+)/);
		const strMatch = block.match(/msgstr\s+((?:"(?:\\.|[^"\\])*"\s*)+)/);
		if (!idMatch || !strMatch) continue;
		const unquote = (raw) =>
			Array.from(raw.matchAll(/"((?:\\.|[^"\\])*)"/g))
				.map((m) => JSON.parse('"' + m[1] + '"'))
				.join('');
		const id = unquote(idMatch[1]);
		const str = unquote(strMatch[1]);
		if (id) entries.set(id, str);
	}
	return entries;
}

// 1. Offline-first UCI defaults (no external outbound connections on install)
const uciCfg = fs.readFileSync(path.join(ROOT, 'root', 'etc', 'config', 'homepage'), 'utf8');
assert.match(uciCfg, /option\s+bg_mode\s+'color'/, 'default bg_mode must be color (offline)');
assert.match(uciCfg, /option\s+bing_auto_update\s+'0'/, 'default bing_auto_update must be 0');
assert.match(uciCfg, /option\s+monaco_cdn\s+''/, 'default monaco_cdn must be empty');
assert.match(uciCfg, /option\s+icon_cdn\s+'0'/, 'default icon_cdn must be 0');
assert.match(uciCfg, /option\s+favicon_mode\s+'default'/, 'default favicon_mode must be default (offline)');
assert.match(uciCfg, /option\s+favicon_upload\s+''/, 'default favicon_upload must be empty');
assert.match(uciCfg, /option\s+favicon_url\s+''/, 'default favicon_url must be empty');

// 2. Verify all _('...') strings in LuCI views and menu titles exist in .pot and .po
const expectedStrings = new Set();

const viewDir = path.join(ROOT, 'htdocs', 'luci-static', 'resources', 'view', 'homepage');
for (const file of fs.readdirSync(viewDir)) {
	if (!file.endsWith('.js')) continue;
	const src = fs.readFileSync(path.join(viewDir, file), 'utf8');
	for (const m of src.matchAll(/\b_\(\s*'((?:\\.|[^'\\])*)'\s*\)/g)) {
		expectedStrings.add(m[1].replace(/\\'/g, "'").replace(/\\n/g, '\n'));
	}
}

const menuJson = JSON.parse(
	fs.readFileSync(path.join(ROOT, 'root', 'usr', 'share', 'luci', 'menu.d', 'luci-app-homepage.json'), 'utf8')
);
for (const entry of Object.values(menuJson)) {
	if (entry && entry.title) expectedStrings.add(entry.title);
}

const pot = parsePoEntries(path.join(ROOT, 'po', 'templates', 'homepage.pot'));
const zhPo = parsePoEntries(path.join(ROOT, 'po', 'zh_Hans', 'homepage.po'));

const missingPot = [...expectedStrings].filter((s) => !pot.has(s));
const extraPot = [...pot.keys()].filter((s) => !expectedStrings.has(s));
assert.deepStrictEqual(missingPot, [], 'Strings missing from homepage.pot: ' + JSON.stringify(missingPot));
assert.deepStrictEqual(extraPot, [], 'Stale strings in homepage.pot: ' + JSON.stringify(extraPot));

const missingZh = [...pot.keys()].filter((s) => !zhPo.has(s) || !zhPo.get(s).trim());
const extraZh = [...zhPo.keys()].filter((s) => !pot.has(s));
assert.deepStrictEqual(missingZh, [], 'Untranslated/missing strings in zh_Hans/homepage.po: ' + JSON.stringify(missingZh));
assert.deepStrictEqual(extraZh, [], 'Stale strings in zh_Hans/homepage.po: ' + JSON.stringify(extraZh));

// 3. Verify static frontend HTML defaults to English (no hardcoded CJK) and bundles default favicon
const indexHtml = fs.readFileSync(path.join(ROOT, 'root', 'usr', 'share', 'homepage', 'www', 'index.html'), 'utf8');
assert.match(indexHtml, /<html\s+lang="en"/, 'index.html should default to lang="en"');
assert.ok(!/[\u4e00-\u9fff]/.test(indexHtml), 'index.html must not contain hardcoded CJK text');
assert.match(indexHtml, /<link\s+id="site-favicon"\s+rel="icon"\s+type="image\/svg\+xml"\s+href="favicon\.svg">/, 'index.html must reference default favicon.svg');

const defaultFavicon = fs.readFileSync(path.join(ROOT, 'root', 'usr', 'share', 'homepage', 'www', 'favicon.svg'), 'utf8');
assert.match(defaultFavicon, /<svg\b[^>]*viewBox="/, 'favicon.svg must be a valid SVG with viewBox');
assert.ok(!/https?:\/\//i.test(defaultFavicon.replace(/http:\/\/www\.w3\.org\/2000\/svg/g, '')), 'favicon.svg must not reference external URLs');

// 4. Verify runtime favicon resolution & MIME handling in app.js
const vm = require('vm');
const appJs = fs.readFileSync(path.join(ROOT, 'root', 'usr', 'share', 'homepage', 'www', 'app.js'), 'utf8');

function runAppWithSettings(settings) {
	const linkAttrs = { id: 'site-favicon', rel: 'icon', type: 'image/svg+xml', href: 'favicon.svg' };
	const linkEl = {
		getAttribute: (k) => (k in linkAttrs ? linkAttrs[k] : null),
		setAttribute: (k, v) => { linkAttrs[k] = String(v); },
		removeAttribute: (k) => { delete linkAttrs[k]; }
	};
	const noopEl = {
		style: { setProperty: () => {} },
		hidden: false,
		textContent: '',
		innerHTML: '',
		addEventListener: () => {},
		appendChild: () => {},
		setAttribute: () => {},
		getAttribute: () => 'dark'
	};
	const sandbox = {
		navigator: { language: 'en-US' },
		localStorage: { getItem: () => null, setItem: () => {} },
		window: {
			location: { protocol: 'http:', hostname: '192.168.1.1' },
			MiniYaml: { parse: () => ({}) },
			matchMedia: () => ({ matches: false }),
			open: () => {}
		},
		document: {
			title: '',
			documentElement: noopEl,
			head: { appendChild: () => {} },
			getElementById: (id) => (id === 'site-favicon' ? linkEl : noopEl),
			querySelector: () => linkEl,
			querySelectorAll: () => [],
			addEventListener: () => {},
			createElement: () => noopEl
		},
		fetch: (url) => Promise.resolve(
			url === 'settings.json'
				? { ok: true, json: () => Promise.resolve(settings) }
				: { ok: true, text: () => Promise.resolve('') }
		),
		setInterval: () => 0,
		URL,
		encodeURIComponent,
		console
	};
	vm.runInNewContext(appJs, sandbox);
	return new Promise((resolve) => setImmediate(() => setImmediate(() => resolve(linkAttrs))));
}

(async () => {
	const rDefault = await runAppWithSettings({ favicon_mode: 'default' });
	assert.strictEqual(rDefault.href, 'favicon.svg');
	assert.strictEqual(rDefault.type, 'image/svg+xml');

	const rUpload = await runAppWithSettings({ favicon_mode: 'upload', favicon_upload: 'my icon.png', favicon_local: true, favicon_v: 12345 });
	assert.strictEqual(rUpload.href, 'assets/icons/my%20icon.png?v=12345');
	assert.strictEqual(rUpload.type, 'image/png');

	const rUploadMissing = await runAppWithSettings({ favicon_mode: 'upload', favicon_upload: 'gone.ico', favicon_local: false });
	assert.strictEqual(rUploadMissing.href, 'favicon.svg');
	assert.strictEqual(rUploadMissing.type, 'image/svg+xml');

	const rUrlNoExt = await runAppWithSettings({ favicon_mode: 'url', favicon_url: 'https://example.com/icon?id=1' });
	assert.strictEqual(rUrlNoExt.href, 'https://example.com/icon?id=1');
	assert.strictEqual(rUrlNoExt.type, undefined, 'unknown extension URL must clear stale image/svg+xml type');

	const rUrlIco = await runAppWithSettings({ favicon_mode: 'url', favicon_url: '/custom/favicon.ico' });
	assert.strictEqual(rUrlIco.href, '/custom/favicon.ico');
	assert.strictEqual(rUrlIco.type, 'image/x-icon');

	const rUrlUnsafe = await runAppWithSettings({ favicon_mode: 'url', favicon_url: 'javascript:alert(1)' });
	assert.strictEqual(rUrlUnsafe.href, 'favicon.svg', 'unsafe javascript: URL must fall back to default favicon');

	console.log(`All defaults, favicon & i18n checks passed (${pot.size} strings verified).`);
})().catch((err) => {
	console.error(err);
	process.exit(1);
});
