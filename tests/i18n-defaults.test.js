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

// 3. Verify static frontend HTML defaults to English (no hardcoded CJK)
const indexHtml = fs.readFileSync(path.join(ROOT, 'root', 'usr', 'share', 'homepage', 'www', 'index.html'), 'utf8');
assert.match(indexHtml, /<html\s+lang="en"/, 'index.html should default to lang="en"');
assert.ok(!/[\u4e00-\u9fff]/.test(indexHtml), 'index.html must not contain hardcoded CJK text');

console.log(`All defaults & i18n checks passed (${pot.size} strings verified).`);
