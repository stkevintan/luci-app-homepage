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

	// 5. Verify LuCI editor.js CSS isolation, light/dark auto-theme detection, and Monaco options
	const editorSrc = fs.readFileSync(
		path.join(ROOT, 'htdocs', 'luci-static', 'resources', 'view', 'homepage', 'editor.js'),
		'utf8'
	);

	async function runEditorView({ darkAttr, bodyBg, prefersDark, withMonaco }) {
		const headChildren = [];
		const definedThemes = {};
		const setThemes = [];
		let createdOpts = null;
		let observerCb = null;

		function makeEl(tag, attrs, children) {
			const el = {
				tag,
				id: (attrs && attrs.id) || '',
				style: {},
				value: '',
				textContent: '',
				isConnected: true,
				children: [],
				appendChild(c) { this.children.push(c); return c; },
				addEventListener() {}
			};
			if (Array.isArray(children)) el.children.push(...children);
			return el;
		}

		let viewDef = null;
		const docEl = {
			darkAttr,
			getAttribute(name) { return name === 'data-darkmode' ? this.darkAttr : null; }
		};
		const bodyEl = { tag: 'body' };
		const monacoMock = withMonaco ? {
			KeyMod: { CtrlCmd: 1 },
			KeyCode: { KeyS: 2 },
			MarkerSeverity: { Error: 8 },
			editor: {
				defineTheme(name, cfg) { definedThemes[name] = cfg; },
				setTheme(name) { setThemes.push(name); },
				setModelMarkers() {},
				create(_el, opts) {
					createdOpts = opts;
					return {
						getValue: () => opts.value,
						setValue: () => {},
						getModel: () => ({ getLineCount: () => 1, getLineMaxColumn: () => 1 }),
						onDidChangeModelContent() {},
						addCommand() {}
					};
				}
			}
		} : null;

		const sandbox = {
			_: (s) => Object.assign(new String(s), { format: (...a) => a.reduce((acc, v) => acc.replace(/%[sd]/, v), s) }),
			E: makeEl,
			view: { extend(def) { viewDef = def; return def; } },
			rpc: { declare: () => () => Promise.resolve({}) },
			ui: { addNotification() {} },
			MutationObserver: function(cb) {
				observerCb = cb;
				this.observe = () => {};
				this.disconnect = () => {};
			},
			window: {
				location: { protocol: 'http:', host: '192.168.1.1', hostname: '192.168.1.1' },
				monaco: monacoMock,
				MiniYaml: { parse: () => ({}) },
				getComputedStyle: (el) => ({ backgroundColor: el === bodyEl ? (bodyBg || 'rgba(0, 0, 0, 0)') : 'rgba(0, 0, 0, 0)' }),
				matchMedia: () => ({ matches: Boolean(prefersDark), addEventListener() {}, removeEventListener() {} }),
				setTimeout,
				clearTimeout,
				confirm: () => true
			},
			document: {
				documentElement: docEl,
				body: bodyEl,
				head: { appendChild: (el) => headChildren.push(el) },
				getElementById: (id) => headChildren.find((el) => el.id === id) || null,
				createElement: (tag) => makeEl(tag)
			},
			Promise
		};

		vm.runInNewContext('(function(){\n' + editorSrc + '\n})();', sandbox);
		const rootNode = viewDef.render([{ monaco_cdn: withMonaco ? 'https://cdn.example/vs' : '' }, { content: 'services: []\n' }]);
		await new Promise((r) => setImmediate(() => setImmediate(r)));
		const hostBox = rootNode.children.find((c) => c && c.id === 'hp-editor-host');
		const textarea = hostBox.children.find((c) => c && c.id === 'hp-yaml-fallback');
		return { headChildren, definedThemes, setThemes, createdOpts, hostBox, textarea, docEl, triggerMutation: () => observerCb && observerCb() };
	}

	const edLight = await runEditorView({ darkAttr: 'false', bodyBg: 'rgb(255, 255, 255)', prefersDark: true, withMonaco: true });
	assert.strictEqual(edLight.headChildren.length, 1, 'should inject CSS isolation style once');
	assert.match(edLight.headChildren[0].textContent, /#view #hp-editor-host div\[style\] > svg[\s\S]*background-color:\s*transparent\s*!important/);
	assert.ok(edLight.definedThemes['homepage-light'], 'should define homepage-light theme');
	assert.ok(edLight.definedThemes['homepage-dark'], 'should define homepage-dark theme');
	assert.strictEqual(edLight.createdOpts.theme, 'homepage-light', 'light LuCI must use homepage-light');
	assert.strictEqual(edLight.createdOpts.renderWhitespace, 'selection', 'renderWhitespace must be selection, not boundary');
	assert.strictEqual(edLight.textarea.style.background, '#ffffff');

	// Dynamically toggling LuCI dark mode updates Monaco and surface colors
	edLight.docEl.darkAttr = 'true';
	edLight.triggerMutation();
	assert.strictEqual(edLight.setThemes[edLight.setThemes.length - 1], 'homepage-dark');
	assert.strictEqual(edLight.textarea.style.background, '#161b22');

	// Themes without data-darkmode fall back to computed body background luminance
	const edArgonDark = await runEditorView({ darkAttr: null, bodyBg: 'rgb(30, 30, 30)', prefersDark: false, withMonaco: true });
	assert.strictEqual(edArgonDark.createdOpts.theme, 'homepage-dark', 'dark computed body bg must use homepage-dark');

	const edFallbackPrefers = await runEditorView({ darkAttr: null, bodyBg: 'rgba(0, 0, 0, 0)', prefersDark: true, withMonaco: false });
	assert.strictEqual(edFallbackPrefers.hostBox.style.background, '#161b22', 'transparent body + dark prefers-color-scheme must use dark surface');

	// 6. Verify asset rename & upload custom filename helpers, modal wiring, ucode helpers, and ACL
	const aclJson = JSON.parse(
		fs.readFileSync(path.join(ROOT, 'root', 'usr', 'share', 'rpcd', 'acl.d', 'luci-app-homepage.json'), 'utf8')
	);
	assert.ok(
		aclJson['luci-app-homepage'].write.ubus['luci.homepage'].includes('rename_asset'),
		'rpcd ACL must grant write access to luci.homepage.rename_asset'
	);

	const assetsSrc = fs.readFileSync(
		path.join(ROOT, 'htdocs', 'luci-static', 'resources', 'view', 'homepage', 'assets.js'),
		'utf8'
	);

	function makeModalTestEl(tag, attrs, children) {
		const listeners = {};
		const el = {
			tag,
			style: {},
			children: [],
			value: (attrs && attrs.value !== undefined) ? String(attrs.value) : '',
			checked: Boolean(attrs && 'checked' in attrs),
			disabled: Boolean(attrs && 'disabled' in attrs),
			textContent: '',
			appendChild(c) { this.children.push(c); return c; },
			addEventListener(ev, fn) { (listeners[ev] = listeners[ev] || []).push(fn); },
			dispatch(ev, payload) { (listeners[ev] || []).forEach((fn) => fn(payload || {})); },
			focus() {},
			select() {}
		};
		if (attrs) {
			for (const [k, v] of Object.entries(attrs)) {
				if (k === 'click') el.addEventListener('click', v);
				else if (k === 'style') el.style.cssText = v;
				else if (k !== 'checked' && k !== 'disabled' && k !== 'value') el[k] = v;
			}
		}
		if (typeof children === 'string' || children instanceof String) el.textContent = String(children);
		else if (Array.isArray(children)) children.forEach((c) => { if (c !== undefined && c !== '') el.children.push(c); });
		else if (children && typeof children === 'object') el.children.push(children);
		return el;
	}

	function findNodes(node, pred, out = []) {
		if (!node || typeof node !== 'object') return out;
		if (pred(node)) out.push(node);
		if (Array.isArray(node.children)) node.children.forEach((c) => findNodes(c, pred, out));
		return out;
	}

	let assetsViewDef = null;
	let lastModal = null;
	let modalHidden = 0;
	let reloaded = 0;
	const renameCalls = [];
	const assetsSandbox = {
		_: (s) => Object.assign(new String(s), { format: (...a) => a.reduce((acc, v) => acc.replace(/%[sd]/, v), s) }),
		E: makeModalTestEl,
		L: { env: { cgi_base: '/cgi-bin' } },
		view: { extend(def) { assetsViewDef = def; return def; } },
		rpc: {
			declare(spec) {
				if (spec.method === 'rename_asset') {
					return (kind, oldName, newName, updateYaml) => {
						renameCalls.push({ kind, oldName, newName, updateYaml });
						return Promise.resolve({ ok: true, name: newName, yaml_updated: 2 });
					};
				}
				return () => Promise.resolve({ ok: true });
			},
			getSessionID: () => 'sid'
		},
		ui: {
			showModal(title, body) { lastModal = { title, body: { children: body } }; },
			hideModal() { modalHidden++; },
			addNotification() {}
		},
		uci: { load: () => Promise.resolve(), set() {}, save: () => Promise.resolve(), apply: () => Promise.resolve() },
		request: { post: () => Promise.resolve({ ok: true }) },
		window: {
			location: { reload() { reloaded++; } },
			setTimeout: (fn) => { fn(); return 0; },
			confirm: () => true
		},
		URL: { createObjectURL: () => 'blob:mock', revokeObjectURL() {} },
		Promise
	};
	const assetsExports = vm.runInNewContext(
		'(function(){\n' + assetsSrc.replace(/\breturn\s+view\.extend\(/, 'view.extend(') + '\nreturn { splitFilename, suggestAssetStem, validateAssetStem };\n})();',
		assetsSandbox
	);
	assert.strictEqual(assetsExports.suggestAssetStem('icon (0).png', 'icons'), 'icon_0');
	assert.strictEqual(assetsExports.suggestAssetStem('中文图标.png', 'icons'), 'icon');
	assert.strictEqual(assetsExports.suggestAssetStem('壁纸.jpg', 'bg'), 'wallpaper');
	assert.deepStrictEqual({ ...assetsExports.validateAssetStem('qbittorrent', 'png') }, { ok: true, stem: 'qbittorrent', name: 'qbittorrent.png' });
	assert.deepStrictEqual({ ...assetsExports.validateAssetStem('qbittorrent.PNG', 'png') }, { ok: true, stem: 'qbittorrent', name: 'qbittorrent.png' });
	assert.deepStrictEqual({ ...assetsExports.validateAssetStem('app.v2', 'png') }, { ok: true, stem: 'app.v2', name: 'app.v2.png' });
	assert.strictEqual(assetsExports.validateAssetStem('bad.svg', 'png').ok, false, 'mismatched extension must fail');
	assert.strictEqual(assetsExports.validateAssetStem('../etc', 'png').ok, false, 'path separator must fail');
	assert.strictEqual(assetsExports.validateAssetStem('a..b', 'png').ok, false, 'double dots must fail');
	assert.strictEqual(assetsExports.validateAssetStem('我的图标', 'png').ok, false, 'non-ASCII must fail');

	// Verify Rename button opens modal, validates duplicates, and submits rename_asset with update_yaml=true
	const assetsRoot = assetsViewDef.render([
		{ bg_mode: 'color', favicon_mode: 'default', bing: {} },
		{ files: [{ name: 'bg1.jpg', size: 1024, url: '/bg1.jpg' }] },
		{
			files: [
				{ name: 'bilibili.svg', size: 1400, url: '/b.svg' },
				{ name: 'icon__0_.png', size: 45500, url: '/i.png' }
			]
		}
	]);
	const renameButtons = findNodes(assetsRoot, (n) => n.tag === 'button' && n.textContent === 'Rename');
	assert.strictEqual(renameButtons.length, 3, 'every wallpaper and icon card must have a Rename button');
	renameButtons[2].dispatch('click');
	assert.strictEqual(String(lastModal.title), 'Rename Icon');
	const modalInput = findNodes(lastModal.body, (n) => n.tag === 'input' && n.type === 'text')[0];
	const modalSubmit = findNodes(lastModal.body, (n) => n.tag === 'button' && n.textContent === 'Rename')[0];
	assert.strictEqual(modalInput.value, 'icon__0_');
	// Duplicate filename in same folder must be rejected client-side
	modalInput.value = 'bilibili.svg';
	modalInput.dispatch('input');
	assert.strictEqual(modalSubmit.disabled, true, 'mismatched extension must disable submit');
	// Rename to clean name and submit
	modalInput.value = 'qbittorrent';
	modalInput.dispatch('input');
	assert.strictEqual(modalSubmit.disabled, false);
	modalSubmit.dispatch('click');
	await new Promise((r) => setImmediate(() => setImmediate(r)));
	assert.deepStrictEqual(renameCalls, [{ kind: 'icons', oldName: 'icon__0_.png', newName: 'qbittorrent.png', updateYaml: true }]);
	assert.strictEqual(modalHidden, 1);
	assert.strictEqual(reloaded, 1);

	// Verify homepage.uc pure helpers (buildRenamedFilename & replaceYamlIconRefs) with ucode stdlib shims
	const ucSrc = fs.readFileSync(path.join(ROOT, 'root', 'usr', 'share', 'rpcd', 'ucode', 'homepage.uc'), 'utf8');
	const ucHelperBody = ucSrc
		.replace(/^[\s\S]*?(const ALLOWED_EXTS =)/, '$1')
		.replace(/\nconst methods =[\s\S]*$/, '');
	const ucHelpers = vm.runInNewContext(
		'(function(){\n' + ucHelperBody + '\nreturn { buildRenamedFilename, replaceYamlIconRefs };\n})();',
		{
			trim: (s) => String(s).trim(),
			split: (s, sep) => String(s).split(sep),
			replace: (s, re, rep) => String(s).replace(re, rep),
			length: (x) => x.length,
			rindex: (s, ch) => String(s).lastIndexOf(ch),
			index: (s, ch) => String(s).indexOf(ch),
			lc: (s) => String(s).toLowerCase(),
			substr: (s, start, len) => len === undefined ? String(s).slice(start) : String(s).slice(start, start + len),
			type: (x) => typeof x,
			match: (s, re) => String(s).match(re),
			stat: () => null,
			mkdir: () => {},
			chmod: () => {},
			readfile: () => null,
			json: JSON.parse
		}
	);
	assert.deepStrictEqual({ ...ucHelpers.buildRenamedFilename('icon__0_.png', 'qbittorrent') }, { ok: true, name: 'qbittorrent.png' });
	assert.deepStrictEqual({ ...ucHelpers.buildRenamedFilename('icon__0_.png', 'qbittorrent.PNG') }, { ok: true, name: 'qbittorrent.png' });
	assert.strictEqual(ucHelpers.buildRenamedFilename('icon__0_.png', 'qbittorrent.svg').ok, false);
	assert.strictEqual(ucHelpers.buildRenamedFilename('icon__0_.png', '../x.png').ok, false);

	const yamlSample = [
		'services:',
		'  - Media:',
		'      - qBit:',
		'          icon: /icons/icon__0_.png',
		'      - Quoted:',
		'          icon: "/icons/icon__0_.png"',
		'      - PrefixTrap:',
		'          icon: /icons/icon__0_.png.bak',
		'      - UrlTrap:',
		'          icon: https://example.com/icons/icon__0_.png',
		'      - Inline: { icon: /icons/icon__0_.png, href: http://a }',
		'      - FlowList: [/icons/icon__0_.png,/icons/other.png,/icons/icon__0_.png]',
		'      - CompactMap: {icon:/icons/icon__0_.png}'
	].join('\n');
	const yamlRes = ucHelpers.replaceYamlIconRefs(yamlSample, 'icon__0_.png', 'qbittorrent.png');
	assert.strictEqual(yamlRes.count, 6, 'must replace only exact /icons/<old> YAML references');
	assert.ok(yamlRes.content.includes('icon: /icons/qbittorrent.png'));
	assert.ok(yamlRes.content.includes('icon: "/icons/qbittorrent.png"'));
	assert.ok(yamlRes.content.includes('{ icon: /icons/qbittorrent.png, href: http://a }'));
	assert.ok(yamlRes.content.includes('FlowList: [/icons/qbittorrent.png,/icons/other.png,/icons/qbittorrent.png]'));
	assert.ok(yamlRes.content.includes('CompactMap: {icon:/icons/qbittorrent.png}'));
	assert.ok(yamlRes.content.includes('icon: /icons/icon__0_.png.bak'), 'must not touch longer filename sharing prefix');
	assert.ok(yamlRes.content.includes('https://example.com/icons/icon__0_.png'), 'must not touch full URLs');

	console.log(`All defaults, favicon, editor, asset-rename & i18n checks passed (${pot.size} strings verified).`);
})().catch((err) => {
	console.error(err);
	process.exit(1);
});
