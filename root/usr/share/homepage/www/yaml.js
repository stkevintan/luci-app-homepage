/* global module */
(function (root) {
  'use strict';

  function YamlError(message, line) {
    this.name = 'YamlError';
    this.message = line ? ('Line ' + line + ': ' + message) : message;
    this.line = line || 1;
  }
  YamlError.prototype = Object.create(Error.prototype);

  function stripComment(str) {
    var inSingle = false, inDouble = false, esc = false;
    for (var i = 0; i < str.length; i++) {
      var ch = str[i];
      if (esc) { esc = false; continue; }
      if (inDouble && ch === '\\') { esc = true; continue; }
      if (!inDouble && ch === "'") { inSingle = !inSingle; continue; }
      if (!inSingle && ch === '"') { inDouble = !inDouble; continue; }
      if (!inSingle && !inDouble && ch === '#') {
        if (i === 0 || /\s/.test(str[i - 1])) return str.slice(0, i);
      }
    }
    if (inSingle || inDouble) {
      throw new YamlError('Unterminated quoted string');
    }
    return str;
  }

  function findColon(str) {
    var inSingle = false, inDouble = false, esc = false;
    for (var i = 0; i < str.length; i++) {
      var ch = str[i];
      if (esc) { esc = false; continue; }
      if (inDouble && ch === '\\') { esc = true; continue; }
      if (!inDouble && ch === "'") { inSingle = !inSingle; continue; }
      if (!inSingle && ch === '"') { inDouble = !inDouble; continue; }
      if (!inSingle && !inDouble && ch === ':') {
        if (i + 1 === str.length || str[i + 1] === ' ' || str[i + 1] === '\t') {
          return i;
        }
      }
    }
    return -1;
  }

  function parseScalar(raw, lineNo) {
    var s = raw.trim();
    if (s === '' || s === '~' || s === 'null' || s === 'Null' || s === 'NULL') return null;
    if (s === 'true' || s === 'True' || s === 'TRUE') return true;
    if (s === 'false' || s === 'False' || s === 'FALSE') return false;
    if ((s[0] === '"' && s[s.length - 1] === '"' && s.length >= 2)) {
      try { return JSON.parse(s); } catch (e) { return s.slice(1, -1); }
    }
    if ((s[0] === "'" && s[s.length - 1] === "'" && s.length >= 2)) {
      return s.slice(1, -1).replace(/''/g, "'");
    }
    if (s[0] === '[' && s[s.length - 1] === ']') {
      var inner = s.slice(1, -1).trim();
      if (!inner) return [];
      return splitFlow(inner).map(function (item) { return parseScalar(item, lineNo); });
    }
    if (s[0] === '{' && s[s.length - 1] === '}') {
      var objInner = s.slice(1, -1).trim();
      var obj = {};
      if (!objInner) return obj;
      splitFlow(objInner).forEach(function (pair) {
        var idx = findColon(pair);
        if (idx < 0) throw new YamlError('Expected ":" in flow mapping', lineNo);
        var k = unquoteKey(pair.slice(0, idx).trim());
        obj[k] = parseScalar(pair.slice(idx + 1), lineNo);
      });
      return obj;
    }
    if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(s)) {
      var num = Number(s);
      if (!isNaN(num)) return num;
    }
    return s;
  }

  function splitFlow(str) {
    var out = [], cur = '', inSingle = false, inDouble = false, esc = false, depth = 0;
    for (var i = 0; i < str.length; i++) {
      var ch = str[i];
      if (esc) { cur += ch; esc = false; continue; }
      if (inDouble && ch === '\\') { cur += ch; esc = true; continue; }
      if (!inDouble && ch === "'") { inSingle = !inSingle; cur += ch; continue; }
      if (!inSingle && ch === '"') { inDouble = !inDouble; cur += ch; continue; }
      if (!inSingle && !inDouble) {
        if (ch === '[' || ch === '{') depth++;
        else if (ch === ']' || ch === '}') depth--;
        else if (ch === ',' && depth === 0) {
          out.push(cur); cur = ''; continue;
        }
      }
      cur += ch;
    }
    if (cur.trim() !== '') out.push(cur);
    return out;
  }

  function unquoteKey(raw) {
    var s = raw.trim();
    if (s.length >= 2 && s[0] === '"' && s[s.length - 1] === '"') {
      try { return JSON.parse(s); } catch (e) { return s.slice(1, -1); }
    }
    if (s.length >= 2 && s[0] === "'" && s[s.length - 1] === "'") {
      return s.slice(1, -1).replace(/''/g, "'");
    }
    return s;
  }

  function tokenize(text) {
    var rawLines = String(text || '').replace(/\r\n?/g, '\n').split('\n');
    var lines = [];
    for (var i = 0; i < rawLines.length; i++) {
      var raw = rawLines[i];
      var lineNo = i + 1;
      if (/^\s*---(?:\s|$)/.test(raw) || /^\s*\.\.\.(?:\s|$)/.test(raw)) continue;
      if (/^\t/.test(raw)) {
        throw new YamlError('Tabs are not allowed for indentation (use spaces)', lineNo);
      }
      var clean;
      try {
        clean = stripComment(raw);
      } catch (err) {
        throw new YamlError(err.message, lineNo);
      }
      var trimmed = clean.trim();
      if (!trimmed) continue;
      var indent = 0;
      while (indent < clean.length && clean[indent] === ' ') indent++;
      lines.push({ indent: indent, text: trimmed, line: lineNo });
    }
    return lines;
  }

  function parseBlock(lines, state, minIndent) {
    if (state.i >= lines.length) return null;
    var first = lines[state.i];
    if (first.indent < minIndent) return null;
    if (first.text === '-' || first.text.indexOf('- ') === 0) {
      return parseSeq(lines, state, first.indent);
    }
    return parseMap(lines, state, first.indent);
  }

  function parseSeq(lines, state, baseIndent) {
    var arr = [];
    while (state.i < lines.length) {
      var cur = lines[state.i];
      if (cur.indent < baseIndent) break;
      if (cur.indent > baseIndent) {
        throw new YamlError('Unexpected indentation in list', cur.line);
      }
      if (cur.text !== '-' && cur.text.indexOf('- ') !== 0) break;

      var rest = cur.text.length > 1 ? cur.text.slice(2).trim() : '';
      var itemLine = cur.line;
      state.i++;

      if (!rest) {
        if (state.i < lines.length && lines[state.i].indent > baseIndent) {
          arr.push(parseBlock(lines, state, lines[state.i].indent));
        } else {
          arr.push(null);
        }
        continue;
      }

      var colon = findColon(rest);
      if (colon > 0) {
        var key = unquoteKey(rest.slice(0, colon));
        var valPart = rest.slice(colon + 1).trim();
        var obj = {};
        var mapIndent = baseIndent + 2;
        if (valPart !== '') {
          obj[key] = parseScalar(valPart, itemLine);
        } else if (state.i < lines.length && lines[state.i].indent > baseIndent) {
          if (lines[state.i].indent === mapIndent &&
              lines[state.i].text.indexOf('- ') !== 0 &&
              lines[state.i].text !== '-') {
            obj[key] = null;
          } else {
            obj[key] = parseBlock(lines, state, lines[state.i].indent);
          }
        } else {
          obj[key] = null;
        }

        while (state.i < lines.length && lines[state.i].indent >= mapIndent) {
          var next = lines[state.i];
          if (next.indent !== mapIndent) {
            throw new YamlError('Inconsistent indentation inside list mapping', next.line);
          }
          if (next.text === '-' || next.text.indexOf('- ') === 0) break;
          parseMapEntry(lines, state, obj, mapIndent);
        }
        arr.push(obj);
      } else {
        arr.push(parseScalar(rest, itemLine));
      }
    }
    return arr;
  }

  function parseMapEntry(lines, state, obj, baseIndent) {
    var cur = lines[state.i];
    var colon = findColon(cur.text);
    if (colon <= 0) {
      throw new YamlError('Expected "key: value" mapping entry', cur.line);
    }
    var key = unquoteKey(cur.text.slice(0, colon));
    var valPart = cur.text.slice(colon + 1).trim();
    var lineNo = cur.line;
    state.i++;

    if (valPart !== '') {
      obj[key] = parseScalar(valPart, lineNo);
    } else if (state.i < lines.length && lines[state.i].indent > baseIndent) {
      obj[key] = parseBlock(lines, state, lines[state.i].indent);
    } else if (state.i < lines.length &&
               lines[state.i].indent === baseIndent &&
               (lines[state.i].text === '-' || lines[state.i].text.indexOf('- ') === 0)) {
      obj[key] = parseSeq(lines, state, baseIndent);
    } else {
      obj[key] = null;
    }
  }

  function parseMap(lines, state, baseIndent) {
    var obj = {};
    while (state.i < lines.length) {
      var cur = lines[state.i];
      if (cur.indent < baseIndent) break;
      if (cur.indent > baseIndent) {
        throw new YamlError('Unexpected indentation in mapping', cur.line);
      }
      if (cur.text === '-' || cur.text.indexOf('- ') === 0) {
        throw new YamlError('Unexpected list item inside mapping', cur.line);
      }
      parseMapEntry(lines, state, obj, baseIndent);
    }
    return obj;
  }

  function parse(text) {
    var lines = tokenize(text);
    if (!lines.length) return {};
    var state = { i: 0 };
    var result = parseBlock(lines, state, 0);
    if (state.i < lines.length) {
      throw new YamlError('Unexpected trailing content', lines[state.i].line);
    }
    return result;
  }

  var api = { parse: parse, YamlError: YamlError };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.MiniYaml = api;
  }
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
