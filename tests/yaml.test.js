'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const MiniYaml = require(path.join(__dirname, '..', 'root', 'usr', 'share', 'homepage', 'www', 'yaml.js'));

// 1. Parse bundled sample config.yaml
const samplePath = path.join(__dirname, '..', 'root', 'etc', 'homepage', 'config.yaml');
const sample = MiniYaml.parse(fs.readFileSync(samplePath, 'utf8'));
assert.strictEqual(sample.layout.General.style, 'row');
assert.strictEqual(sample.layout.General.columns, 4);
assert.strictEqual(sample.services.length, 4);
assert.strictEqual(sample.bookmarks.length, 2);
assert.strictEqual(sample.bookmarks[0].Developer[0].GitHub[0].href, 'https://github.com/');

// 2. Flow syntax, comments, quotes, URLs with colons/hashes
const edge = MiniYaml.parse(`
# header comment
layout:
  GroupA: { style: row, columns: 3 }
flags: [true, false, null, 42, -3.5]
services:
- GroupA:
  - Service 1:
      href: http://10.0.0.1:8080/path#section
      description: 'it''s valid # not a comment'
      icon: "sh-fnos"
`);
assert.strictEqual(edge.layout.GroupA.columns, 3);
assert.deepStrictEqual(edge.flags, [true, false, null, 42, -3.5]);
assert.strictEqual(edge.services[0].GroupA[0]['Service 1'].href, 'http://10.0.0.1:8080/path#section');
assert.strictEqual(edge.services[0].GroupA[0]['Service 1'].description, "it's valid # not a comment");

// 3. Error reporting includes line number
assert.throws(
  () => MiniYaml.parse('a: 1\n\tb: 2'),
  (err) => err instanceof MiniYaml.YamlError && err.line === 2
);

assert.throws(
  () => MiniYaml.parse('a: "unterminated\nb: 2'),
  (err) => err instanceof MiniYaml.YamlError && err.line === 1
);

console.log('All YAML parser tests passed.');
