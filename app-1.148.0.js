/* ===== engine.js ===== */
/* SheetDost - formula engine (own code, no external libs) */
(function (root) {
  'use strict';

  // ---------- error type ----------
  function XErr(code, msg) { this.code = code; this.msg = msg; }
  XErr.prototype.toString = function () { return this.code; };
  function errDisplay(code) {
    var c = String(code || '#VALUE');
    if (c === '#N/A' || /[!?]$/.test(c)) return c;
    if (c === '#NAME') return '#NAME?';
    return c + '!';
  }
  function err(code, msg) { return new XErr(code, msg || code); }
  function isErr(v) { return v instanceof XErr; }

  // ---------- ref helpers ----------
  function colToNum(letters) {
    var n = 0;
    letters = letters.toUpperCase();
    for (var i = 0; i < letters.length; i++) n = n * 26 + (letters.charCodeAt(i) - 64);
    return n; // 1-based
  }
  function numToCol(n) {
    var s = '';
    while (n > 0) { var r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); }
    return s;
  }
  function refStr(c, r) { return numToCol(c) + r; }
  var REF_RE = /^(\$?)([A-Za-z]{1,3})(\$?)([0-9]{1,7})$/;
  function parseRef(s) {
    var m = REF_RE.exec(s);
    if (!m) return null;
    var c = colToNum(m[2]), r = parseInt(m[4], 10);
    if (r < 1 || c < 1) return null;
    return { c: c, r: r, ac: !!m[1], ar: !!m[3] };
  }

  // ---------- named ranges (v1.20.0) ----------
  var NAMES = {};
  function escName(n) { return String(n).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  // v1.132.3: LET(x,5,x*2) - engine ke args pehle hi eval ho jate hain isliye naam
  // #NAME? deta tha. Formula text me hi naam ki jagah uski value rakh dete hain.
  function splitTopArgs(s) {
    var out = [], depth = 0, cur = '';
    for (var i = 0; i < s.length; i++) {
      var ch = s.charAt(i);
      if (ch === '"') { cur += ch; i++; while (i < s.length && s.charAt(i) !== '"') { cur += s.charAt(i); i++; } cur += '"'; continue; }
      if (ch === '(') depth++;
      if (ch === ')') depth--;
      if (ch === ',' && depth === 0) { out.push(cur); cur = ''; continue; }
      cur += ch;
    }
    out.push(cur);
    return out;
  }
  function substNames(text, scope) {
    var res = '', j = 0, s2 = String(text);
    while (j < s2.length) {
      var ch = s2.charAt(j);
      if (ch === '"') { res += ch; j++; while (j < s2.length && s2.charAt(j) !== '"') { res += s2.charAt(j); j++; } res += '"'; j++; continue; }
      var idm = /^[A-Za-z_][A-Za-z0-9_.]*/.exec(s2.slice(j));
      if (idm) {
        var nm = idm[0], up = nm.toUpperCase();
        res += (scope[up] !== undefined) ? ('(' + scope[up] + ')') : nm;
        j += nm.length; continue;
      }
      res += ch; j++;
    }
    return res;
  }
  function expandLet(src) {
    var out = String(src), guard = 0;
    while (guard++ < 20) {
      var m = /(^|[^A-Za-z0-9_.])LET\s*\(/i.exec(out);
      if (!m) break;
      var idx = m.index + m[1].length;
      var open = out.indexOf('(', idx);
      var depth = 0, end = -1;
      for (var i = open; i < out.length; i++) {
        var ch = out.charAt(i);
        if (ch === '"') { i++; while (i < out.length && out.charAt(i) !== '"') i++; continue; }
        if (ch === '(') depth++;
        else if (ch === ')') { depth--; if (depth === 0) { end = i; break; } }
      }
      if (end < 0) break;
      var args = splitTopArgs(out.slice(open + 1, end));
      if (args.length < 3) break;
      var scope = {};
      for (var k = 0; k + 1 < args.length - 1; k += 2) {
        var nmK = String(args[k]).trim().toUpperCase();
        // v1.132.6: pehle ke naam is value ke andar bhi khulne chahiye (=LET(x,10,y,x+5,y*2))
        scope[nmK] = substNames(String(args[k + 1]).trim(), scope);
      }
      var calc = String(args[args.length - 1]);
      for (var g2 = 0; g2 < 10; g2++) {
        var nx = substNames(calc, scope);
        if (nx === calc) break;
        calc = nx;
      }
      var res = '', j = 0;
      while (j < calc.length) {
        var c2 = calc.charAt(j);
        if (c2 === '"') { res += c2; j++; while (j < calc.length && calc.charAt(j) !== '"') { res += calc.charAt(j); j++; } res += '"'; j++; continue; }
        var idm = /^[A-Za-z_][A-Za-z0-9_.]*/.exec(calc.slice(j));
        if (idm) {
          var nm = idm[0], up = nm.toUpperCase();
          res += (scope[up] !== undefined) ? ('(' + scope[up] + ')') : nm;
          j += nm.length;
          continue;
        }
        res += c2; j++;
      }
      out = out.slice(0, idx) + '(' + res + ')' + out.slice(end + 1);
    }
    return out;
  }

  function applyNames(src) {
    var keys = Object.keys(NAMES);
    if (!keys.length) return src;
    var lookup = {};
    keys.forEach(function (k) { lookup[k.toUpperCase()] = NAMES[k]; });
    var out = '', i = 0;
    while (i < src.length) {
      var ch = src[i];
      if (ch === '"') {              // string literal - chhedo mat
        var j = i + 1;
        while (j < src.length && src[j] !== '"') j++;
        out += src.slice(i, j + 1); i = j + 1; continue;
      }
      if (/[A-Za-z_]/.test(ch)) {
        var m = /^[A-Za-z_][A-Za-z0-9_.]*/.exec(src.slice(i));
        var w = m[0];
        var rep = lookup[w.toUpperCase()];
        out += rep ? rep : w;
        i += w.length; continue;
      }
      out += ch; i++;
    }
    return out;
  }

  // ---------- tokenizer ----------
  var T_NUM = 'num', T_STR = 'str', T_REF = 'ref', T_RANGE = 'range',
    T_FUNC = 'func', T_OP = 'op', T_PAREN = 'paren', T_BOOL = 'bool', T_ERR = 'err', T_RANGEALL = 'rangeall';

  function tokenize(src) {
    var i = 0, n = src.length, out = [];
    while (i < n) {
      var ch = src[i];
      if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') { i++; continue; }
      // error literal: #REF!, #VALUE!, #NAME?, #DIV/0!, #N/A ...
      if (ch === '#') {
        var em = /^#([A-Z0-9\/]+)(!|\?)?/.exec(src.slice(i));
        if (em) { out.push({ t: T_ERR, v: '#' + em[1] + (em[2] || '!') }); i += em[0].length; continue; }
      }
      // string literal
      if (ch === '"') {
        var s = '', j = i + 1;
        while (j < n) {
          if (src[j] === '"') {
            if (src[j + 1] === '"') { s += '"'; j += 2; continue; }
            break;
          }
          s += src[j]; j++;
        }
        if (j >= n) throw err('#FORMULA', 'Quote band nahi hua: formula mein " khatam nahi hua');
        out.push({ t: T_STR, v: s });
        i = j + 1; continue;
      }
      // number
      if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(src[i + 1] || ''))) {
        var m = /^[0-9]*\.?[0-9]+([eE][+-]?[0-9]+)?/.exec(src.slice(i));
        out.push({ t: T_NUM, v: parseFloat(m[0]) });
        i += m[0].length; continue;
      }
      // operators
      if ('+-*/^&%'.indexOf(ch) >= 0) { out.push({ t: T_OP, v: ch }); i++; continue; }
      if (ch === '=' || ch === '<' || ch === '>') {
        var two = src.slice(i, i + 2);
        if (two === '<=' || two === '>=' || two === '<>') { out.push({ t: T_OP, v: two }); i += 2; continue; }
        out.push({ t: T_OP, v: ch }); i++; continue;
      }
      if (ch === '(' || ch === ')' || ch === ',' || ch === ':' || ch === '!') {
        out.push({ t: T_PAREN, v: ch }); i++; continue;
      }
      // sheet-quoted name 'Sheet 1'!
      if (ch === "'") {
        var nm = '', k = i + 1;
        while (k < n && src[k] !== "'") { nm += src[k]; k++; }
        out.push({ t: T_REF, v: nm, sheet: true });
        i = k + 1; continue;
      }
      // poora column A:A ya poori row 1:1
      var colAll = /^\$?([A-Za-z]{1,3}):\$?([A-Za-z]{1,3})(?![\w(])/.exec(src.slice(i));
      if (colAll) {
        out.push({ t: T_RANGEALL, v: 'col', a: colToNum(colAll[1]), b: colToNum(colAll[2]) });
        i += colAll[0].length; continue;
      }
      var rowAll = /^\$?([0-9]{1,7}):\$?([0-9]{1,7})(?![\w(])/.exec(src.slice(i));
      if (rowAll) {
        out.push({ t: T_RANGEALL, v: 'row', a: parseInt(rowAll[1], 10), b: parseInt(rowAll[2], 10) });
        i += rowAll[0].length; continue;
      }
      // cell ref with optional $ anchors ($A$1, A$1, $A1)
      var refm = /^\$?[A-Za-z]{1,3}\$?[0-9]{1,7}(?![\w(])/.exec(src.slice(i));
      if (refm && parseRef(refm[0])) {
        var after = src.slice(i + refm[0].length).replace(/^\s+/, '');
        var threeDNext = /^:\s*[A-Za-z_][A-Za-z0-9_.]*\s*!/.test(after);
        if (after[0] !== '(' && after[0] !== '!' && !threeDNext) {
          out.push({ t: T_REF, v: refm[0] });
          i += refm[0].length;
          continue;
        }
      }
      // identifier: ref, function, bool, or sheet name
      var idm = /^[A-Za-z_][A-Za-z0-9_.]*/.exec(src.slice(i));
      if (!idm) throw err('#FORMULA', 'Formula mein "' + ch + '" samajh nahi aaya');
      var word = idm[0];
      i += word.length;
      var rest = src.slice(i).replace(/^\s+/, '');
      if (rest[0] === '(') { out.push({ t: T_FUNC, v: word.toUpperCase() }); continue; }
      var threeD = /^\s*:\s*([A-Za-z_][A-Za-z0-9_.]*)\s*!/.exec(rest);
      if (threeD) {
        out.push({ t: T_REF, v: word, sheet: true, sheet2: threeD[1] });
        i = src.indexOf('!', i) + 1;
        continue;
      }
      if (rest[0] === '!') { out.push({ t: T_REF, v: word, sheet: true }); continue; }
      var up = word.toUpperCase();
      if (up === 'TRUE' || up === 'FALSE') { out.push({ t: T_BOOL, v: up === 'TRUE' }); continue; }
      if (parseRef(word)) { out.push({ t: T_REF, v: up }); continue; }
      throw err('#NAME', 'Naam samajh nahi aaya: ' + word + ' (cell ka naam A1 jaisa hota hai)');
    }
    return out;
  }

  var AST_CACHE = new Map();
  function parseCached(src) {
    var hit = AST_CACHE.get(src);
    if (hit) return hit;
    var ast = parse(src);
    if (AST_CACHE.size > 400) AST_CACHE.clear();
    AST_CACHE.set(src, ast);
    return ast;
  }

  // ---------- parser (recursive descent) ----------
  function parse(src) {
    var tk = tokenize(src), pos = 0;
    function peek() { return tk[pos]; }
    function next() { return tk[pos++]; }
    function expect(v) {
      var t = tk[pos];
      if (!t || t.v !== v) throw err('#FORMULA', 'Formula mein "' + v + '" chahiye');
      pos++;
    }
    function isOp(v) { var t = tk[pos]; return t && t.t === T_OP && t.v === v; }

    function parseExpr() { return parseCompare(); }
    function parseCompare() {
      var left = parseConcat();
      while (pos < tk.length && tk[pos].t === T_OP && ['=', '<>', '<', '>', '<=', '>='].indexOf(tk[pos].v) >= 0) {
        var op = next().v;
        left = { k: 'bin', op: op, l: left, r: parseConcat() };
      }
      return left;
    }
    function parseConcat() {
      var left = parseAdd();
      while (isOp('&')) { next(); left = { k: 'bin', op: '&', l: left, r: parseAdd() }; }
      return left;
    }
    function parseAdd() {
      var left = parseMul();
      while (pos < tk.length && tk[pos].t === T_OP && (tk[pos].v === '+' || tk[pos].v === '-')) {
        var op = next().v;
        left = { k: 'bin', op: op, l: left, r: parseMul() };
      }
      return left;
    }
    function parseMul() {
      var left = parsePow();
      while (pos < tk.length && tk[pos].t === T_OP && (tk[pos].v === '*' || tk[pos].v === '/' || tk[pos].v === '%')) {
        var op = next().v;
        left = { k: 'bin', op: op, l: left, r: parsePow() };
      }
      return left;
    }
    function parsePow() {
      var left = parseUnary();
      while (isOp('^')) { next(); left = { k: 'bin', op: '^', l: left, r: parseUnary() }; }
      return left;
    }
    function parseUnary() {
      if (isOp('-')) { next(); return { k: 'neg', v: parseUnary() }; }
      if (isOp('+')) { next(); return parseUnary(); }
      return parsePostfix();
    }
    function parsePostfix() {
      var v = parsePrimary();
      while (isOp('%')) { next(); v = { k: 'pct', v: v }; }
      return v;
    }
    function parsePrimary() {
      var t = next();
      if (!t) throw err('#FORMULA', 'Formula adhura hai');
      if (t.t === T_NUM) return { k: 'num', v: t.v };
      if (t.t === T_STR) return { k: 'str', v: t.v };
      if (t.t === T_BOOL) return { k: 'bool', v: t.v };
      if (t.t === T_ERR) return { k: 'err', v: t.v };
      if (t.t === T_PAREN && t.v === '(') {
        var e = parseExpr();
        expect(')');
        return e;
      }
      if (t.t === T_REF) {
        var sheet = null, sheet2 = null;
        if (t.sheet) {
          sheet = t.v; sheet2 = t.sheet2 || null;
          if (!t.sheet2) expect('!');
          t = next(); if (!t || t.t !== T_REF) throw err('#FORMULA', 'Sheet ke baad cell ka naam chahiye');
        }
        var a = parseRef(t.v);
        if (!a) throw err('#NAME', 'Cell ka naam galat hai: ' + t.v);
        // range?
        var t2 = peek();
        if (t2 && t2.t === T_PAREN && t2.v === ':') {
          next();
          var b = next();
          if (!b || b.t !== T_REF) throw err('#FORMULA', 'Range ke baad cell ka naam chahiye');
          var bb = parseRef(b.v);
          if (!bb) throw err('#NAME', 'Cell ka naam galat hai: ' + b.v);
          return { k: 'range', a: a, b: bb, sheet: sheet, sheet2: sheet2 };
        }
        return { k: 'ref', a: a, sheet: sheet, sheet2: sheet2 };
      }
      if (t.t === T_RANGEALL) return { k: 'rangeall', axis: t.v, a: t.a, b: t.b };
      if (t.t === T_FUNC) {
        expect('(');
        var args = [];
        var t3 = peek();
        if (t3 && t3.t === T_PAREN && t3.v === ')') { next(); return { k: 'call', name: t.v, args: args }; }
        for (;;) {
          if (peek() && peek().t === T_PAREN && peek().v === ',') { args.push({ k: 'blank' }); next(); continue; }
          if (peek() && peek().t === T_PAREN && peek().v === ')') { args.push({ k: 'blank' }); break; }
          args.push(parseExpr());
          var t4 = peek();
          if (t4 && t4.t === T_PAREN && t4.v === ',') { next(); continue; }
          break;
        }
        expect(')');
        return { k: 'call', name: t.v, args: args };
      }
      throw err('#FORMULA', 'Formula mein "' + t.v + '" galat jagah hai');
    }

    var ast = parseExpr();
    if (pos < tk.length) throw err('#FORMULA', 'Formula ke aage kuch extra likha hai: ' + tk[pos].v);
    return ast;
  }

  // ---------- coercion ----------
  function parseDateStr(v) {
    var t = String(v == null ? '' : v).trim();
    if (!t) return null;
    var m = /^(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{2,4})$/.exec(t);
    if (m) {
      var d1 = +m[1], m1 = +m[2], y1 = +m[3];
      if (y1 < 100) y1 += 2000;
      if (m1 > 12 && d1 <= 12) { var tmp = d1; d1 = m1; m1 = tmp; }
      if (m1 < 1 || m1 > 12 || d1 < 1 || d1 > 31) return null;
      return dateSerial(new Date(y1, m1 - 1, d1));
    }
    var m2 = /^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})$/.exec(t);
    if (m2) return dateSerial(new Date(+m2[1], +m2[2] - 1, +m2[3]));
    return null;
  }

  function toNum(v) {
    if (v === null || v === undefined || v === '') return 0;
    if (isErr(v)) return v;
    if (typeof v === 'number') return v;
    if (typeof v === 'boolean') return v ? 1 : 0;
    if (typeof v === 'string') {
      var s = v.trim().replace(/[₹,\s]/g, '');
      if (s === '') return 0;
      var pct = /%$/.test(s);
      if (pct) s = s.slice(0, -1);
      var num = Number(s);
      if (isNaN(num)) {
        var ds = parseDateStr(v);
        if (ds !== null) return ds;
        return err('#VALUE', 'Number nahi hai: "' + v + '"');
      }
      return pct ? num / 100 : num;
    }
    return err('#VALUE', 'Number nahi hai');
  }
  function toStr(v) {
    if (v === null || v === undefined) return '';
    if (isErr(v)) return v.code;
    if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
    if (typeof v === 'number') return fmtGeneral(v);
    return String(v);
  }
  function toBool(v) {
    if (isErr(v)) return v;
    if (typeof v === 'boolean') return v;
    if (typeof v === 'number') return v !== 0;
    if (v === null || v === undefined || v === '') return false;
    var s = String(v).trim().toUpperCase();
    if (s === 'TRUE' || s === '1') return true;
    if (s === 'FALSE' || s === '0' || s === '') return false;
    return err('#VALUE', 'TRUE/FALSE chahiye');
  }
  // #3: holidays (teesra argument) - ek date, range ya array
  function holidaySerials(arg) {
    var map = {};
    if (arg === undefined || arg === null) return map;
    var list = [];
    if (Array.isArray(arg)) {
      arg.forEach(function (row) {
        if (Array.isArray(row)) row.forEach(function (v) { list.push(v); });
        else list.push(row);
      });
    } else list.push(arg);
    list.forEach(function (v) {
      if (v === '' || v === null || v === undefined) return;
      var n = toNum(v);
      if (isErr(n) || !isFinite(n)) return;
      map[Math.round(n)] = 1;
    });
    return map;
  }

  function fmtGeneral(n) {
    if (!isFinite(n)) return String(n);
    if (n === 0) return '0';
    var a = Math.abs(n);
    if (Number.isInteger(n) && a < 1e15) return String(n);
    var sig = n.toPrecision(15);
    var s2;
    if (Number.isInteger(n) && a >= 1e15) s2 = n.toExponential(4);      // Excel: 1.1259E+15
    else if (sig.indexOf('e') >= 0) s2 = n.toExponential(14);           // bahut chhota/bada
    else s2 = sig;
    if (s2.indexOf('e') >= 0) {
      var parts = s2.split('e');
      var mant = parts[0];
      if (mant.indexOf('.') >= 0) mant = mant.replace(/0+$/, '').replace(/\.$/, '');
      var ex = parseInt(parts[1], 10);
      var absEx = Math.abs(ex);
      var exs = (ex < 0 ? '-' : '+') + (absEx < 10 ? '0' + absEx : String(absEx));
      return mant + 'E' + exs;
    }
    if (s2.indexOf('.') >= 0) s2 = s2.replace(/0+$/, '').replace(/\.$/, '');
    return s2;
  }

  // ---------- functions ----------
  // Excel ka order: number < text < TRUE/FALSE ; text kabhi number ke barabar nahi
  function typeRank(v) {
    if (typeof v === 'number') return 0;
    if (typeof v === 'boolean') return 2;
    return 1;
  }
  function compareVals(L, R) {
    var lBlank = (L === null || L === undefined || L === '');
    var rBlank = (R === null || R === undefined || R === '');
    if (lBlank && rBlank) return { a: '', b: '' };
    if (lBlank) L = (typeof R === 'number' || typeof R === 'boolean') ? (typeof R === 'boolean' ? false : 0) : '';
    if (rBlank) R = (typeof L === 'number' || typeof L === 'boolean') ? (typeof L === 'boolean' ? false : 0) : '';
    var rl = typeRank(L), rr = typeRank(R);
    if (rl !== rr) return { a: rl, b: rr };
    if (rl === 0) return { a: L, b: R };
    if (rl === 2) return { a: L ? 1 : 0, b: R ? 1 : 0 };
    return { a: toStr(L).toLowerCase(), b: toStr(R).toLowerCase() };
  }

  function mapBin(op, L, R, ctx) {
    var la = Array.isArray(L), ra = Array.isArray(R);
    if (la && ra) {
      var out = [];
      for (var i = 0; i < L.length; i++) {
        var rowL = L[i], rowR = R[i];
        if (Array.isArray(rowL) || Array.isArray(rowR)) out.push(mapBin(op, rowL, rowR, ctx));
        else out.push(scalarBin(op, rowL, rowR));
      }
      return out;
    }
    if (la) return L.map(function (v) { return Array.isArray(v) ? mapBin(op, v, R, ctx) : scalarBin(op, v, R); });
    return R.map(function (v) { return Array.isArray(v) ? mapBin(op, L, v, ctx) : scalarBin(op, L, v); });
  }
  function scalarBin(op, L, R) {
    if (['=', '<>', '<', '>', '<=', '>='].indexOf(op) >= 0) {
      if (isErr(L)) return L;
      if (isErr(R)) return R;
      var cv = compareVals(L, R);
      switch (op) {
        case '=': return cv.a === cv.b;
        case '<>': return cv.a !== cv.b;
        case '<': return cv.a < cv.b;
        case '>': return cv.a > cv.b;
        case '<=': return cv.a <= cv.b;
        case '>=': return cv.a >= cv.b;
      }
    }
    var a = toNum(L), b = toNum(R);
    if (isErr(a)) return a; if (isErr(b)) return b;
    switch (op) {
      case '+': return a + b;
      case '-': return a - b;
      case '*': return a * b;
      case '/': return b === 0 ? err('#DIV/0', '0 se bhaag nahi') : a / b;
      case '^': return Math.pow(a, b);
    }
    return err('#VALUE', 'Galat operator');
  }

  function flat(args) {
    var out = [];
    (function walk(list) {
      for (var i = 0; i < list.length; i++) {
        var a = list[i];
        if (Array.isArray(a)) walk(a); else out.push(a);
      }
    })(args);
    return out;
  }
  // Excel jaisa: range ke andar ka text/boolean chhodo, direct argument ka numeric text gino
  function numbers(args) {
    var out = [], bad = null;
    (function walk(list, inRange) {
      for (var i = 0; i < list.length; i++) {
        var v = list[i];
        if (Array.isArray(v)) { walk(v, true); continue; }
        if (isErr(v)) { if (!bad) bad = v; continue; }
        if (typeof v === 'number') { out.push(v); continue; }
        if (typeof v === 'boolean') { if (!inRange) out.push(v ? 1 : 0); continue; }
        if (typeof v === 'string' && !inRange && v.trim() !== '') {
          var n = toNum(v);
          if (isErr(n)) { if (!bad) bad = n; continue; }   // Excel: SUM(5,"x") = #VALUE!
          out.push(n);
        }
      }
    })(args, false);
    if (bad) return bad;
    return out;
  }
  function need(args, min, name) {
    if (args.length < min) throw err('#ARGS', name + ' ko kam se kam ' + min + ' value chahiye');
  }
  function dateSerial(d) {
    // Excel epoch 1899-12-30
    var ms = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
    return Math.round(ms / 86400000) + 25569;
  }
  function serialToDate(n) {
    var ms = (n - 25569) * 86400000;
    var d = new Date(ms);
    return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  }


  function W2P(arr, k) {
    var f = flat(arr).map(toNum).filter(function (v) { return !isErr(v); }).sort(function (x, y) { return x - y; });
    if (!f.length) return err('#NUM', 'khaali array');
    var idx = (f.length - 1) * k, lo = Math.floor(idx), hi = Math.ceil(idx);
    if (lo === hi) return f[lo];
    return f[lo] + (f[hi] - f[lo]) * (idx - lo);
  }
  function regStats(xs, ys) {
    var n = Math.min(xs.length, ys.length);
    if (n < 2) return { err: err('#DIV/0', 'regression: 2 se kam points') };
    var sx = 0, sy = 0, i;
    for (i = 0; i < n; i++) { if (isErr(xs[i])) return { err: xs[i] }; if (isErr(ys[i])) return { err: ys[i] }; sx += xs[i]; sy += ys[i]; }
    var mx = sx / n, my = sy / n, sxx = 0, syy = 0, sxy = 0;
    for (i = 0; i < n; i++) { var dx = xs[i] - mx, dy = ys[i] - my; sxx += dx * dx; syy += dy * dy; sxy += dx * dy; }
    if (sxx === 0) return { err: err('#DIV/0', 'regression: x same hai') };
    var m = sxy / sxx, b = my - m * mx;
    var r = syy === 0 ? 0 : sxy / Math.sqrt(sxx * syy);
    return { m: m, b: b, r: r };
  }
  var FUNCS = {
    SUM: function (a) { var n = numbers(a); if (isErr(n)) return n; var s = 0; for (var i = 0; i < n.length; i++) s += n[i]; return s; },
    AVERAGE: function (a) { var n = numbers(a); if (isErr(n)) return n; if (!n.length) return err('#DIV/0', 'Aaj koi number nahi mila average ke liye'); var s = 0; for (var i = 0; i < n.length; i++) s += n[i]; return s / n.length; },
    COUNT: function (a) { var f = flat(a), c = 0; for (var i = 0; i < f.length; i++) if (typeof f[i] === 'number') c++; return c; },
    COUNTA: function (a) { var f = flat(a), c = 0; for (var i = 0; i < f.length; i++) { var v = f[i]; if (v !== null && v !== undefined && v !== '') c++; } return c; },
    COUNTIF: function (a) {
      var range = a[0], crit = a[1];
      if (!Array.isArray(range)) return err('#VALUE', 'COUNTIF ko pehle range do (jaise A1:A10)');
      var f = flat([range]), c = 0, test = prepCrit(crit);
      for (var i = 0; i < f.length; i++) if (test(f[i])) c++;
      return c;
    },
    SUMIF: function (a) {
      var range = a[0], crit = a[1], sumRange = a[2] || a[0];
      var r = flat([range]), s = flat([sumRange]), total = 0, test = prepCrit(crit);
      for (var i = 0; i < r.length; i++) if (test(r[i])) { var n = toNum(s[i]); if (!isErr(n)) total += n; }
      return total;
    },
    MIN: function (a) { var n = numbers(a); if (isErr(n)) return n; if (!n.length) return 0; return Math.min.apply(null, n); },
    MAX: function (a) { var n = numbers(a); if (isErr(n)) return n; if (!n.length) return 0; return Math.max.apply(null, n); },
    IF: function (a) {
      need(a, 2, 'IF');
      var c = toBool(a[0]);
      if (isErr(c)) return c;
      return c ? (a[1] === undefined ? true : a[1]) : (a[2] === undefined ? false : a[2]);
    },
    ROUND: function (a) { need(a, 1, 'ROUND'); var v = toNum(a[0]); if (isErr(v)) return v; var d = a[1] === undefined ? 0 : toNum(a[1]); if (isErr(d)) return d; var p = Math.pow(10, d); return Math.round((v + (v >= 0 ? 1e-12 : -1e-12)) * p) / p; },
    ROUNDUP: function (a) {
      var v = toNum(a[0]), d = a[1] === undefined ? 0 : toNum(a[1]);
      if (isErr(v)) return v; if (isErr(d)) return d;
      var p = Math.pow(10, d), sign = v < 0 ? -1 : 1;
      return sign * Math.ceil(Math.abs(v) * p - 1e-9) / p;
    },
    ROUNDDOWN: function (a) {
      var v = toNum(a[0]), d = a[1] === undefined ? 0 : toNum(a[1]);
      if (isErr(v)) return v; if (isErr(d)) return d;
      var p = Math.pow(10, d), sign = v < 0 ? -1 : 1;
      return sign * Math.floor(Math.abs(v) * p + 1e-9) / p;
    },
    INT: function (a) { var v = toNum(a[0]); return isErr(v) ? v : Math.floor(v); },
    ABS: function (a) { var v = toNum(a[0]); return isErr(v) ? v : Math.abs(v); },
    SQRT: function (a) { var v = toNum(a[0]); if (isErr(v)) return v; if (v < 0) return err('#NUM', 'Negative number ka square root nahi nikalta'); return Math.sqrt(v); },
    POWER: function (a) { var x = toNum(a[0]), y = toNum(a[1]); if (isErr(x)) return x; if (isErr(y)) return y; if (x < 0 && Math.abs(y) < 1 && y !== 0) return err('#NUM', 'POWER: negative ka fractional ghat nahi hota'); var out = Math.pow(x, y); return isNaN(out) ? err('#NUM', 'POWER ka result number nahi') : out; },
    MOD: function (a) {
      var x = toNum(a[0]), y = toNum(a[1]);
      if (isErr(x)) return x; if (isErr(y)) return y;
      if (y === 0) return err('#DIV/0', '0 se divide nahi kar sakte');
      return x - y * Math.floor(x / y);   // Excel: result ka sign divisor jaisa
    },
    TODAY: function () { return dateSerial(new Date()); },
    NOW: function () { var d = new Date(); return dateSerial(d) + (d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds()) / 86400; },
    LEN: function (a) { return toStr(a[0]).length; },
    CONCAT: function (a) { var f = flat(a), s = ''; for (var i = 0; i < f.length; i++) s += toStr(f[i]); return s; },
    CONCATENATE: function (a) { return FUNCS.CONCAT(a); },
    TEXTJOIN: function (a) {
      var sep = toStr(a[0]);
      var ignore = a.length > 1 ? toBool(a[1]) : true;
      if (isErr(ignore)) ignore = true;
      var f = flat(a.slice(2)), parts = [];
      for (var i = 0; i < f.length; i++) {
        var v = f[i];
        if (ignore && (v === null || v === undefined || v === '')) continue;
        parts.push(v === null || v === undefined ? '' : toStr(v));
      }
      return parts.join(sep);
    },
    UPPER: function (a) { return toStr(a[0]).toUpperCase(); },
    LOWER: function (a) { return toStr(a[0]).toLowerCase(); },
    PROPER: function (a) { return toStr(a[0]).replace(/\w\S*/g, function (w) { return w[0].toUpperCase() + w.slice(1).toLowerCase(); }); },
    TRIM: function (a) { return toStr(a[0]).replace(/^\s+|\s+$/g, '').replace(/\s+/g, ' '); },
    LEFT: function (a) { var s = toStr(a[0]); var n = a[1] === undefined ? 1 : toNum(a[1]); if (isErr(n)) return n; if (n < 0) return err('#VALUE', 'LEFT me number 0 se kam nahi'); return s.slice(0, n); },
    RIGHT: function (a) { var s = toStr(a[0]); var n = a[1] === undefined ? 1 : toNum(a[1]); if (isErr(n)) return n; return n <= 0 ? '' : s.slice(-n); },
    MID: function (a) { var s = toStr(a[0]); var st = toNum(a[1]), ln = toNum(a[2]); if (isErr(st)) return st; if (isErr(ln)) return ln; return s.substr(Math.max(0, st - 1), Math.max(0, ln)); },
    FIND: function (a) { var f = toStr(a[0]), s = toStr(a[1]); var st = a.length > 2 ? toNum(a[2]) : 1; if (isErr(st)) return st; var i = s.indexOf(f, Math.max(0, st - 1)); return i < 0 ? err('#VALUE', 'Ye shabd nahi mila: ' + f) : i + 1; },
    SUBSTITUTE: function (a) {
      var txt = toStr(a[0]), from = toStr(a[1]), to = toStr(a[2]);
      if (a.length < 4 || a[3] === undefined || a[3] === '') return txt.split(from).join(to);
      var inst = toNum(a[3]);
      if (isErr(inst)) return inst;
      if (inst < 1 || !from) return txt;
      var idx = -1, seen = 0;
      while (seen < inst) {
        idx = txt.indexOf(from, idx + 1);
        if (idx < 0) return txt;
        seen++;
      }
      return txt.slice(0, idx) + to + txt.slice(idx + from.length);
    },
    REPT: function (a) { var n = toNum(a[1]); if (isErr(n)) return n; return new Array(Math.min(1000, Math.max(0, n)) + 1).join(toStr(a[0])); },
    AND: function (a) { var f = flat(a); for (var i = 0; i < f.length; i++) { var b = toBool(f[i]); if (isErr(b)) return b; if (!b) return false; } return true; },
    OR: function (a) { var f = flat(a); for (var i = 0; i < f.length; i++) { var b = toBool(f[i]); if (isErr(b)) return b; if (b) return true; } return false; },
    NOT: function (a) { var b = toBool(a[0]); return isErr(b) ? b : !b; },
    ISBLANK: function (a) { var v = a[0]; return v === null || v === undefined || v === ''; },
    ISFORMULA: function (a) { return false; },
    ISNUMBER: function (a) { return typeof a[0] === 'number'; },
    ISERROR: function (a) { return isErr(a[0]); },
    IFERROR: function (a) { return isErr(a[0]) ? a[1] : a[0]; },
    MEDIAN: function (a) { var n = numbers(a); if (isErr(n)) return n; if (!n.length) return err('#NUM', 'Median ke liye number chahiye'); n.sort(function (x, y) { return x - y; }); var m = Math.floor(n.length / 2); return n.length % 2 ? n[m] : (n[m - 1] + n[m]) / 2; },
    STDEV: function (a) { var n = numbers(a); if (isErr(n)) return n; if (n.length < 2) return err('#DIV/0', 'STDEV ke liye 2 ya zyada number chahiye'); var m = n.reduce(function (x, y) { return x + y; }, 0) / n.length; var v = n.reduce(function (x, y) { return x + (y - m) * (y - m); }, 0) / (n.length - 1); return Math.sqrt(v); },
    PERCENT: function (a) { var v = toNum(a[0]); return isErr(v) ? v : v / 100; },
    DATE: function (a) { var y = toNum(a[0]), m = toNum(a[1]), d = toNum(a[2]); if (isErr(y)) return y; return dateSerial(new Date(y, m - 1, d)); },
    DAY: function (a) { var v = toNum(a[0]); if (isErr(v)) return v; return serialToDate(v).getDate(); },
    MONTH: function (a) { var v = toNum(a[0]); if (isErr(v)) return v; return serialToDate(v).getMonth() + 1; },
    YEAR: function (a) { var v = toNum(a[0]); if (isErr(v)) return v; return serialToDate(v).getFullYear(); }
  };


  // ---------- Phase 2: Excel ke common functions ----------
  function flatNums(args) { var f = flat(args), out = []; for (var i = 0; i < f.length; i++) { if (isErr(f[i])) continue; if (typeof f[i] === 'number') out.push(f[i]); } return out; }
  function colOf(matrix, i) { var out = []; for (var r = 0; r < matrix.length; r++) out.push(matrix[r][i]); return out; }
  function asMatrix(v) { if (!Array.isArray(v)) return [[v]]; if (v.length && Array.isArray(v[0])) return v; return [v]; }

  function excelText(v, fmt) {
    if (isErr(v)) return v.code;
    fmt = toStr(fmt).replace(/\[\$-[0-9A-Fa-f]+\]/g, '').replace(/\[[^\]]*\]/g, '');
    var isDate = /(y|m|d|h|s)/i.test(fmt) && !/[0#]/.test(fmt);
    if (isDate && typeof v === 'number') {
      var d = serialToDate(v);
      var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      var MONF = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
      var DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      var DAYF = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
      var frac = v - Math.floor(v);
      var totalSec = Math.round(frac * 86400);
      var hh = Math.floor(totalSec / 3600) % 24, mi = Math.floor((totalSec % 3600) / 60), se = totalSec % 60;
      var ampm = hh < 12 ? 'AM' : 'PM';
      var h12 = hh % 12; if (h12 === 0) h12 = 12;
      var hasAmPm = /AM\/PM|A\/P/i.test(fmt);
      var hDisp = hasAmPm ? h12 : hh;
      // 1) format ko tokens me todo (literal bhi token)
      var TKS = ['yyyy', 'yy', 'mmmmm', 'mmmm', 'mmm', 'mm', 'm', 'dddd', 'ddd', 'dd', 'd', 'hh', 'h', 'ss', 's', 'AM/PM', 'A/P'];
      var seq = [], i2 = 0;
      while (i2 < fmt.length) {
        var hit = null;
        for (var ti = 0; ti < TKS.length; ti++) {
          var tk = TKS[ti];
          if (fmt.substr(i2, tk.length).toLowerCase() === tk.toLowerCase()) { hit = tk; break; }
        }
        if (hit) { seq.push({ t: hit }); i2 += hit.length; }
        else { seq.push({ t: fmt[i2], lit: true }); i2++; }
      }
      // 2) 'm' token minute hai ya month? (Excel rule: h ya s ke saath)
      for (var k = 0; k < seq.length; k++) {
        var tok = seq[k];
        if (tok.lit || !/^m/i.test(tok.t)) continue;
        var prev = null, next = null;
        for (var b = k - 1; b >= 0; b--) { if (!seq[b].lit) { prev = seq[b].t.toLowerCase(); break; } }
        for (var f2 = k + 1; f2 < seq.length; f2++) { if (!seq[f2].lit) { next = seq[f2].t.toLowerCase(); break; } }
        tok.minute = (prev === 'h' || prev === 'hh' || next === 's' || next === 'ss');
      }
      var out = '';
      for (var q = 0; q < seq.length; q++) {
        var tk2 = seq[q].t;
        if (seq[q].lit) { out += tk2; continue; }
        var low = tk2.toLowerCase();
        if (low === 'yyyy') out += String(d.getFullYear());
        else if (low === 'yy') out += String(d.getFullYear()).slice(2);
        else if (low === 'mmmmm') out += MONF[d.getMonth()].charAt(0);
        else if (low === 'mmmm') out += MONF[d.getMonth()];
        else if (low === 'mmm') out += MON[d.getMonth()];
        else if (low === 'mm') out += seq[q].minute ? String(mi).padStart(2, '0') : String(d.getMonth() + 1).padStart(2, '0');
        else if (low === 'm') out += seq[q].minute ? String(mi) : String(d.getMonth() + 1);
        else if (low === 'dddd') out += DAYF[d.getDay()];
        else if (low === 'ddd') out += DAY[d.getDay()];
        else if (low === 'dd') out += String(d.getDate()).padStart(2, '0');
        else if (low === 'd') out += String(d.getDate());
        else if (low === 'hh') out += String(hDisp).padStart(2, '0');
        else if (low === 'h') out += String(hDisp);
        else if (low === 'ss') out += String(se).padStart(2, '0');
        else if (low === 's') out += String(se);
        else if (low === 'am/pm') out += ampm;
        else if (low === 'a/p') out += ampm.charAt(0);
        else out += tk2;
      }
      return out;
    }
    var n = toNum(v);
    if (isErr(n)) return toStr(v);
    // sirf 0 wala format (pincode/serial): 5 -> "005"
    if (/^0+$/.test(fmt)) {
      var zeros = (fmt.match(/0/g) || []).length;
      var sgn = n < 0 ? '-' : '';
      var abs = Math.abs(Math.round(n)).toString();
      while (abs.length < zeros) abs = '0' + abs;
      return sgn + abs;
    }
    var dec = 0, m = /0\.(0+)/.exec(fmt);
    if (m) dec = m[1].length;
    var pct = fmt.indexOf('%') >= 0;
    var val = pct ? n * 100 : n;
    var body = val.toFixed(dec);
    if (fmt.indexOf(',') >= 0 || fmt.indexOf('#,##') >= 0) {
      var parts = body.split('.');
      parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
      body = parts.join('.');
    }
    if (fmt.indexOf('₹') >= 0 || fmt.indexOf('"₹"') >= 0) body = '₹' + body;
    if (pct) body += '%';
    return body;
  }

  function serialToday() { var d = new Date(); return dateSerial(d); }

  Object.assign(FUNCS, {
    VLOOKUP: function (a) {
      var needle = a[0], table = asMatrix(a[1]), idx = toNum(a[2]), approx = a[3];
      if (isErr(idx)) return idx;
      if (!table.length || idx < 1) return err('#REF', 'VLOOKUP: column number galat hai');
      if (idx > table[0].length) return err('#REF', 'VLOOKUP: itne column nahi hain');
      for (var i = 0; i < table.length; i++) {
        var key = table[i][0];
        if (approx === false || approx === 0) {
          var sameType = (typeof key === 'number') === (typeof needle === 'number');
          if (sameType && toStr(key).toLowerCase() === toStr(needle).toLowerCase()) return table[i][idx - 1];
        }
        else {
          var k = typeof key === 'number' ? key : toNum(key);
          var n2 = typeof needle === 'number' ? needle : toNum(needle);
          if (!isErr(k) && !isErr(n2) && k <= n2) continue;
          if (i === 0) return err('#N/A', 'VLOOKUP: value nahi mili');
          return table[i - 1][idx - 1];
        }
      }
      if (approx !== false && approx !== 0 && table.length) return table[table.length - 1][idx - 1];
      return err('#N/A', 'VLOOKUP: "' + toStr(needle) + '" nahi mila');
    },
    HLOOKUP: function (a) {
      var needle = a[0], table = asMatrix(a[1]), idx = toNum(a[2]), approx = a[3];
      if (isErr(idx)) return idx;
      if (!table.length || idx < 1) return err('#REF', 'HLOOKUP: row number galat hai');
      var head = table[0];
      for (var c = 0; c < head.length; c++) {
        if (approx === false || approx === 0) { if (toStr(head[c]).toLowerCase() === toStr(needle).toLowerCase()) return (table[idx - 1] || [])[c]; }
        else {
          var k = typeof head[c] === 'number' ? head[c] : toNum(head[c]);
          var n2 = typeof needle === 'number' ? needle : toNum(needle);
          if (!isErr(k) && !isErr(n2) && k <= n2) continue;
          if (c === 0) return err('#N/A', 'HLOOKUP: value nahi mili');
          return (table[idx - 1] || [])[c - 1];
        }
      }
      return err('#N/A', 'HLOOKUP: "' + toStr(needle) + '" nahi mila');
    },
    XLOOKUP: function (a) {
      var needle = a[0], look = flat([a[1]]), ret = flat([a[2]]);
      for (var i = 0; i < look.length; i++) {
        if (toStr(look[i]).toLowerCase() === toStr(needle).toLowerCase()) return ret[i] === undefined ? err('#REF', 'XLOOKUP: return range chhoti hai') : ret[i];
      }
      return a[3] !== undefined ? a[3] : err('#N/A', 'XLOOKUP: "' + toStr(needle) + '" nahi mila');
    },
    INDEX: function (a) {
      var m = asMatrix(a[0]), r = toNum(a[1]), c = a[2] === undefined ? 1 : toNum(a[2]);
      if (isErr(r)) return r;
      if (isErr(c)) return c;
      if (!m.length) return err('#REF', 'INDEX: range khaali hai');
      if (r < 1 || c < 1 || r > m.length || c > (m[0] || []).length) return err('#REF', 'INDEX: row/column range se bahar');
      return m[r - 1][c - 1];
    },
    MATCH: function (a) {
      var mNeedle = a[0], mArr = flat([a[1]]), mMatch = a.length > 2 ? toNum(a[2]) : 1;
      if (isErr(mMatch)) return mMatch;
      var mi;
      if (mMatch === 0) {
        var wantNum = typeof mNeedle === 'number';
        var wild = !wantNum && /[*?]/.test(String(mNeedle));
        var wRe = wild ? new RegExp('^' + String(mNeedle).replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$', 'i') : null;
        for (mi = 0; mi < mArr.length; mi++) {
          var mv = mArr[mi];
          if (typeof mv === 'number' !== wantNum) continue;
          if (wild) { if (wRe.test(String(mv))) return mi + 1; continue; }
          var mcv = compareVals(mv, mNeedle);
          if (mcv.a === mcv.b) return mi + 1;
        }
        return err('#N/A', 'MATCH: value nahi mili');
      }
      var bestI = -1;
      for (mi = 0; mi < mArr.length; mi++) {
        var mcv2 = compareVals(mArr[mi], mNeedle);
        if (mMatch > 0 ? mcv2.a <= mcv2.b : mcv2.a >= mcv2.b) bestI = mi;
      }
      return bestI < 0 ? err('#N/A', 'MATCH: value nahi mili') : bestI + 1;
    },
    _MATCH_OLD: function (a) {
      var needle = a[0], list = flat([a[1]]), type = a[2] === undefined ? 1 : toNum(a[2]);
      for (var i = 0; i < list.length; i++) {
        if (type === 0) { if (toStr(list[i]).toLowerCase() === toStr(needle).toLowerCase()) return i + 1; }
        else {
          var v = typeof list[i] === 'number' ? list[i] : toNum(list[i]);
          var n2 = typeof needle === 'number' ? needle : toNum(needle);
          if (isErr(v) || isErr(n2)) continue;
          if (type > 0 ? v > n2 : v < n2) return i === 0 ? err('#N/A', 'MATCH: nahi mila') : i;
        }
      }
      if (type !== 0 && list.length) return list.length;
      return err('#N/A', 'MATCH: "' + toStr(needle) + '" nahi mila');
    },
    SUMIFS: function (a) {
      var sumR = flat([a[0]]);
      var ranges = [], tests = [];
      for (var p1 = 1; p1 + 1 < a.length; p1 += 2) { ranges.push(flat([a[p1]])); tests.push(prepCrit(a[p1 + 1])); }
      var total = 0;
      for (var i = 0; i < sumR.length; i++) {
        var ok = true;
        for (var k = 0; k < tests.length; k++) if (!tests[k](ranges[k][i])) { ok = false; break; }
        if (ok) { var n = toNum(sumR[i]); if (!isErr(n)) total += n; }
      }
      return total;
    },
    COUNTIFS: function (a) {
      if (!a.length) return 0;
      var ranges = [], tests = [];
      for (var p0 = 0; p0 + 1 < a.length; p0 += 2) { ranges.push(flat([a[p0]])); tests.push(prepCrit(a[p0 + 1])); }
      var first = ranges[0], count = 0;
      for (var i = 0; i < first.length; i++) {
        var ok = true;
        for (var k = 0; k < tests.length; k++) if (!tests[k](ranges[k][i])) { ok = false; break; }
        if (ok) count++;
      }
      return count;
    },
    AVERAGEIF: function (a) { var s = FUNCS.SUMIF(a), c = FUNCS.COUNTIF(a); if (isErr(s)) return s; if (!c) return err('#DIV/0', 'AVERAGEIF: koi value match nahi hui'); return s / c; },
    AVERAGEIFS: function (a) {
      var avgR = flat([a[0]]), sum = 0, cnt = 0;
      var ranges = [], tests = [];
      for (var p2 = 1; p2 + 1 < a.length; p2 += 2) { ranges.push(flat([a[p2]])); tests.push(prepCrit(a[p2 + 1])); }
      for (var i = 0; i < avgR.length; i++) {
        var ok = true;
        for (var k = 0; k < tests.length; k++) if (!tests[k](ranges[k][i])) { ok = false; break; }
        if (ok) { var n = toNum(avgR[i]); if (!isErr(n)) { sum += n; cnt++; } }
      }
      return cnt ? sum / cnt : err('#DIV/0', 'AVERAGEIFS: koi value match nahi hui');
    },
    SUMPRODUCT: function (a) {
      var lists = a.map(function (x) { return flat([x]); });
      var n = lists[0] ? lists[0].length : 0, total = 0;
      for (var i = 0; i < n; i++) {
        var prod = 1;
        for (var j = 0; j < lists.length; j++) { var v = toNum(lists[j][i]); prod *= isErr(v) ? 0 : v; }
        total += prod;
      }
      return total;
    },
    'STDEV.S': function (a) { return FUNCS.STDEV(a); },
    'STDEV.P': function (a) {
      var f = flat(a).map(toNum); if (f.some(isErr)) return f.filter(isErr)[0];
      if (f.length < 1) return err('#DIV/0', 'STDEV.P: khaali');
      var m5 = 0, i6; for (i6 = 0; i6 < f.length; i6++) m5 += f[i6]; m5 /= f.length;
      var q = 0; for (i6 = 0; i6 < f.length; i6++) q += (f[i6] - m5) * (f[i6] - m5);
      return Math.sqrt(q / f.length);
    },
    'VAR.S': function (a) { return FUNCS.VAR(a); },
    'VAR.P': function (a) {
      var f = flat(a).map(toNum); if (f.some(isErr)) return f.filter(isErr)[0];
      if (!f.length) return err('#DIV/0', 'VAR.P: khaali');
      var m6 = 0, i7; for (i7 = 0; i7 < f.length; i7++) m6 += f[i7]; m6 /= f.length;
      var q2 = 0; for (i7 = 0; i7 < f.length; i7++) q2 += (f[i7] - m6) * (f[i7] - m6);
      return q2 / f.length;
    },
    'RANK.EQ': function (a) { return FUNCS.RANK(a); },
    'MODE.SNGL': function (a) { return FUNCS.MODE(a); },
    GEOMEAN: function (a) {
      var f = flat(a).map(toNum); if (f.some(isErr)) return f.filter(isErr)[0];
      if (!f.length || f.some(function (v) { return v <= 0; })) return err('#NUM', 'GEOMEAN: sab number positive hone chahiye');
      var p = 0; for (var i = 0; i < f.length; i++) p += Math.log(f[i]);
      return Math.exp(p / f.length);
    },
    HARMEAN: function (a) {
      var f = flat(a).map(toNum); if (f.some(isErr)) return f.filter(isErr)[0];
      if (!f.length || f.some(function (v) { return v <= 0; })) return err('#NUM', 'HARMEAN: sab number positive hone chahiye');
      var s2 = 0; for (var i2 = 0; i2 < f.length; i2++) s2 += 1 / f[i2];
      return f.length / s2;
    },
    AVEDEV: function (a) {
      var f = flat(a).map(toNum); if (f.some(isErr)) return f.filter(isErr)[0];
      if (!f.length) return err('#NUM', 'AVEDEV: khaali');
      var m2 = 0, i3; for (i3 = 0; i3 < f.length; i3++) m2 += f[i3]; m2 /= f.length;
      var d = 0; for (i3 = 0; i3 < f.length; i3++) d += Math.abs(f[i3] - m2);
      return d / f.length;
    },
    DEVSQ: function (a) {
      var f = flat(a).map(toNum); if (f.some(isErr)) return f.filter(isErr)[0];
      if (!f.length) return err('#NUM', 'DEVSQ: khaali');
      var m3 = 0, i4; for (i4 = 0; i4 < f.length; i4++) m3 += f[i4]; m3 /= f.length;
      var s3 = 0; for (i4 = 0; i4 < f.length; i4++) s3 += (f[i4] - m3) * (f[i4] - m3);
      return s3;
    },
    SERIESSUM: function (a) {
      var x = toNum(a[0]); if (isErr(x)) return x;
      var n0 = toNum(a[1]) || 0, m4 = toNum(a[2]) || 1;
      var cRaw = a[3];
      var coef = flat(Array.isArray(cRaw) ? cRaw : [cRaw]).map(toNum);
      var out = 0;
      for (var i5 = 0; i5 < coef.length; i5++) { if (isErr(coef[i5])) return coef[i5]; out += coef[i5] * Math.pow(x, n0 + i5 * m4); }
      return out;
    },
    ISOWEEKNUM: function (a) {
      var d2 = serialToDate(toNum(a[0]));
      if (isErr(toNum(a[0]))) return err('#VALUE', 'ISOWEEKNUM: date galat');
      var t = new Date(Date.UTC(d2.getFullYear(), d2.getMonth(), d2.getDate()));
      var day = t.getUTCDay() || 7;
      t.setUTCDate(t.getUTCDate() + 4 - day);
      var y0 = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
      return Math.ceil(((t - y0) / 86400000 + 1) / 7);
    },
    DAYS360: function (a) {
      var s1 = toNum(a[0]), e1 = toNum(a[1]);
      if (isErr(s1)) return s1; if (isErr(e1)) return e1;
      var eu = !!a[2] && String(a[2]).toUpperCase().indexOf('TRUE') >= 0;
      var d1 = serialToDate(s1), d2 = serialToDate(e1);
      var sd = d1.getDate(), ed = d2.getDate();
      var sm = d1.getMonth() + 1, em = d2.getMonth() + 1, sy = d1.getFullYear(), ey = d2.getFullYear();
      if (eu) {
        if (sd === 31) sd = 30;
        if (ed === 31) ed = 30;
      } else {
        var lastFeb1 = new Date(sy, 1, 29).getMonth() === 1;
        var lastFeb2 = new Date(ey, 1, 29).getMonth() === 1;
        var febEnd1 = new Date(sy, 2, 0).getDate();
        var febEnd2 = new Date(ey, 2, 0).getDate();
        if (sd === 31 || (lastFeb1 && sd === febEnd1)) sd = 30;
        if (ed === 31) { if (sd === 30) ed = 30; }
        else if (lastFeb2 && ed === febEnd2 && sd === 30) ed = 30;
      }
      return (ey - sy) * 360 + (em - sm) * 30 + (ed - sd);
    },
    TEXT: function (a) { return excelText(a[0], a[1]); },
    VALUE: function (a) { return toNum(toStr(a[0]).replace(/[₹,\s%]/g, '')) ; },
    IFS: function (a) {
      for (var i = 0; i + 1 < a.length; i += 2) { var c = toBool(a[i]); if (isErr(c)) return c; if (c) return a[i + 1]; }
      return err('#N/A', 'IFS: koi condition sach nahi hui');
    },
    SWITCH: function (a) {
      var v = toStr(a[0]);
      for (var i = 1; i + 1 < a.length; i += 2) if (toStr(a[i]) === v) return a[i + 1];
      return (a.length % 2 === 0) ? a[a.length - 1] : err('#N/A', 'SWITCH: koi match nahi mila');
    },
    SEARCH: function (a) {
      var f = toStr(a[0]).toLowerCase(), s = toStr(a[1]).toLowerCase();
      var start = a[2] === undefined ? 0 : Math.max(0, toNum(a[2]) - 1);
      var i = s.indexOf(f, start);
      return i < 0 ? err('#VALUE', 'SEARCH: "' + f + '" nahi mila') : i + 1;
    },
    ISTEXT: function (a) { return typeof a[0] === 'string' && a[0] !== ''; },
    COUNTBLANK: function (a) { var f = flat(a), c = 0; for (var i = 0; i < f.length; i++) if (f[i] === null || f[i] === undefined || f[i] === '') c++; return c; },
    CHOOSE: function (a) { var i = toNum(a[0]); if (isErr(i)) return i; return a[i] === undefined ? err('#VALUE', 'CHOOSE: number galat hai') : a[i]; },
    LARGE: function (a) { var n = flatNums([a[0]]).sort(function (x, y) { return y - x; }); var k = toNum(a[1]); if (isErr(k)) return k; if (k < 1 || k > n.length) return err('#NUM', 'LARGE: itni value nahi hai'); return n[k - 1]; },
    SMALL: function (a) { var n = flatNums([a[0]]).sort(function (x, y) { return x - y; }); var k = toNum(a[1]); if (isErr(k)) return k; if (k < 1 || k > n.length) return err('#NUM', 'SMALL: itni value nahi hai'); return n[k - 1]; },
    RANK: function (a) {
      var v = toNum(a[0]), list = flatNums([a[1]]).sort(function (x, y) { return y - x; });
      var pos = list.indexOf(v);
      return pos < 0 ? err('#N/A', 'RANK: value list mein nahi hai') : pos + 1;
    },
    MAXIFS: function (a) {
      var vals = flat([a[0]]), best = null;
      for (var i = 0; i < vals.length; i++) {
        var ok = true;
        for (var p = 1; p + 1 < a.length; p += 2) { var rng = flat([a[p]]); if (!matchCriteria(rng[i], a[p + 1])) { ok = false; break; } }
        if (!ok) continue;
        var n = toNum(vals[i]); if (isErr(n)) continue;
        if (best === null || n > best) best = n;
      }
      return best === null ? 0 : best;
    },
    MINIFS: function (a) {
      var vals = flat([a[0]]), best = null;
      for (var i = 0; i < vals.length; i++) {
        var ok = true;
        for (var p = 1; p + 1 < a.length; p += 2) { var rng = flat([a[p]]); if (!matchCriteria(rng[i], a[p + 1])) { ok = false; break; } }
        if (!ok) continue;
        var n = toNum(vals[i]); if (isErr(n)) continue;
        if (best === null || n < best) best = n;
      }
      return best === null ? 0 : best;
    },
    DATEDIF: function (a) {
      var d1 = toNum(a[0]), d2 = toNum(a[1]), unit = toStr(a[2] || 'D').toUpperCase();
      if (isErr(d1)) return d1; if (isErr(d2)) return d2;
      var x = serialToDate(d1), y = serialToDate(d2);
      var days = Math.round((y - x) / 86400000);
      if (unit === 'D') return days;
      if (unit === 'YD') {
        var anniv = new Date(y.getFullYear(), x.getMonth(), x.getDate());
        if (anniv > y) anniv = new Date(y.getFullYear() - 1, x.getMonth(), x.getDate());
        return Math.round((y - anniv) / 86400000);
      }
      if (unit === 'MD') {
        var dd = y.getDate() - x.getDate();
        if (dd < 0) { var pm = new Date(y.getFullYear(), y.getMonth(), 0).getDate(); dd += pm; }
        return dd;
      }
      if (unit === 'YM') {
        var mm2 = y.getMonth() - x.getMonth();
        if (mm2 < 0) mm2 += 12;
        if (y.getDate() < x.getDate()) mm2 = (mm2 + 11) % 12;
        return mm2;
      }
      if (unit === 'M' || unit === 'Y') {
        var months = (y.getFullYear() - x.getFullYear()) * 12 + (y.getMonth() - x.getMonth());
        if (y.getDate() < x.getDate()) months--;
        if (unit === 'M') return months;
        return Math.floor(months / 12);
      }
      if (unit === 'YM') { var mm = (y.getFullYear() - x.getFullYear()) * 12 + (y.getMonth() - x.getMonth()); if (y.getDate() < x.getDate()) mm--; return mm % 12; }
      if (unit === 'MD') { var dd = y.getDate() - x.getDate(); if (dd < 0) { var pm = new Date(y.getFullYear(), y.getMonth(), 0).getDate(); dd += pm; } return dd; }
      if (unit === 'YD') { var yd = days % 365; return yd; }
      return err('#NUM', 'DATEDIF: unit D, M, Y, YM, MD ya YD hona chahiye');
    },
    EDATE: function (a) {
      var s0 = toNum(a[0]), mth = toNum(a[1]);
      if (isErr(s0)) return s0; if (isErr(mth)) return mth;
      var d = serialToDate(s0);
      var y = d.getFullYear(), mo = d.getMonth() + mth, day = d.getDate();
      var lastDay = new Date(y, mo + 1, 0).getDate();
      if (day > lastDay) day = lastDay;
      return dateSerial(new Date(y, mo, day));
    },
    NETWORKDAYS: function (a) {
      var s0 = toNum(a[0]), e0 = toNum(a[1]);
      if (isErr(s0)) return s0; if (isErr(e0)) return e0;
      var hols = holidaySerials(a[2]);
      var start = serialToDate(s0), end = serialToDate(e0), cnt = 0;
      if (start > end) { var tmp = start; start = end; end = tmp; }
      var cur = new Date(start.getTime());
      while (cur <= end) {
        var wd = cur.getDay();
        var ser = dateSerial(cur);
        if (wd !== 0 && wd !== 6 && !hols[ser]) cnt++;
        cur = new Date(cur.getTime() + 86400000);
      }
      return cnt;
    },
    FV: function (a) {
      var r = toNum(a[0]), n = toNum(a[1]), pmt = toNum(a[2]);
      var pv = a[3] === undefined ? 0 : toNum(a[3]);
      var type = a[4] === undefined ? 0 : toNum(a[4]);
      if (isErr(r)) return r; if (isErr(n)) return n; if (isErr(pmt)) return pmt; if (isErr(pv)) return pv;
      if (r === 0) return -(pv + pmt * n);
      var p = Math.pow(1 + r, n);
      return -(pv * p + pmt * (1 + r * type) * (p - 1) / r);
    },
    PV: function (a) {
      var r = toNum(a[0]), n = toNum(a[1]), pmt = toNum(a[2]);
      var fv = a[3] === undefined ? 0 : toNum(a[3]);
      var type = a[4] === undefined ? 0 : toNum(a[4]);
      if (isErr(r)) return r; if (isErr(n)) return n; if (isErr(pmt)) return pmt;
      if (r === 0) return -(fv + pmt * n);
      var p = Math.pow(1 + r, n);
      return -(fv + pmt * (1 + r * type) * (p - 1) / r) / p;
    },
    NPER: function (a) {
      var r = toNum(a[0]), pmt = toNum(a[1]), pv = toNum(a[2]);
      var fv = a[3] === undefined ? 0 : toNum(a[3]);
      var type = a[4] === undefined ? 0 : toNum(a[4]);
      if (isErr(r)) return r; if (isErr(pmt)) return pmt; if (isErr(pv)) return pv;
      if (r === 0) { if (pmt === 0) return err('#NUM', 'NPER: pmt 0 nahi ho sakta'); return -(pv + fv) / pmt; }
      var num = pmt * (1 + r * type) - fv * r;
      var den = pmt * (1 + r * type) + pv * r;
      if (den === 0 || num / den <= 0) return err('#NUM', 'NPER nikal nahi paya');
      return Math.log(num / den) / Math.log(1 + r);
    },
    RATE: function (a) {
      var n = toNum(a[0]), pmt = toNum(a[1]), pv = toNum(a[2]);
      var fv = a[3] === undefined ? 0 : toNum(a[3]);
      var type = a[4] === undefined ? 0 : toNum(a[4]);
      var guess = a[5] === undefined ? 0.1 : toNum(a[5]);
      if (isErr(n) || isErr(pmt) || isErr(pv)) return err('#VALUE', 'RATE: number chahiye');
      function f(r) {
        if (Math.abs(r) < 1e-9) return pv + pmt * n + fv;
        var p = Math.pow(1 + r, n);
        return pv * p + pmt * (1 + r * type) * (p - 1) / r + fv;
      }
      var r = guess;
      for (var i = 0; i < 80; i++) {
        var y = f(r);
        var d = (f(r + 1e-6) - f(r - 1e-6)) / 2e-6;
        if (!isFinite(y) || Math.abs(d) < 1e-12) break;
        var step = y / d;
        r = r - step;
        if (r <= -0.999999) r = -0.999999;
        if (Math.abs(step) < 1e-10) return r;
      }
      return isFinite(r) ? r : err('#NUM', 'RATE nikal nahi paya');
    },
    IPMT: function (a) {
      var r = toNum(a[0]), per = toNum(a[1]), n = toNum(a[2]), pv = toNum(a[3]);
      var fv = a[4] === undefined ? 0 : toNum(a[4]);
      var type = a[5] === undefined ? 0 : toNum(a[5]);
      if (isErr(r) || isErr(per) || isErr(n) || isErr(pv)) return err('#VALUE', 'IPMT: number chahiye');
      if (per < 1 || per > n) return err('#NUM', 'IPMT: per 1 se n ke beech hona chahiye');
      var payment = FUNCS.PMT([r, n, pv, fv, type]);
      if (isErr(payment)) return payment;
      var bal = pv;
      for (var i = 1; i <= n; i++) {
        var interest = (type === 1 && i === 1) ? 0 : -bal * r;
        var principal = payment - interest;
        if (i === per) return interest;
        bal = bal + principal;
      }
      return 0;
    },
    PPMT: function (a) {
      var r = toNum(a[0]), per = toNum(a[1]), n = toNum(a[2]), pv = toNum(a[3]);
      var fv = a[4] === undefined ? 0 : toNum(a[4]);
      var type = a[5] === undefined ? 0 : toNum(a[5]);
      var payment = FUNCS.PMT([r, n, pv, fv, type]);
      var interest = FUNCS.IPMT([r, per, n, pv, fv, type]);
      if (isErr(payment)) return payment;
      if (isErr(interest)) return interest;
      return payment - interest;
    },
    NPV: function (a) {
      var r = toNum(a[0]);
      if (isErr(r)) return r;
      var f = flat(a.slice(1)), total = 0;
      for (var i = 0; i < f.length; i++) {
        var v = toNum(f[i]);
        if (isErr(v)) continue;
        total += v / Math.pow(1 + r, i + 1);
      }
      return total;
    },
    IRR: function (a) {
      var src = Array.isArray(a[0]) ? [a[0]] : a;
      var f = flat(src).map(function (v) { return toNum(v); });
      var guess = Array.isArray(a[0]) && a[1] !== undefined ? toNum(a[1]) : 0.1;
      function npv(r) { var t = 0; for (var i = 0; i < f.length; i++) t += (isErr(f[i]) ? 0 : f[i]) / Math.pow(1 + r, i); return t; }
      var lo = -0.9999, hi = 10, r = guess;
      var flo = npv(lo), fhi = npv(hi);
      if (flo * fhi > 0) return err('#NUM', 'IRR nikal nahi paya (cash flow check karo)');
      for (var i = 0; i < 200; i++) {
        var mid = (lo + hi) / 2, fm = npv(mid);
        if (Math.abs(fm) < 1e-7) return mid;
        if (flo * fm <= 0) { hi = mid; fhi = fm; } else { lo = mid; flo = fm; }
      }
      return (lo + hi) / 2;
    },
    WEEKNUM: function (a) {
      var d = toNum(a[0]); if (isErr(d)) return d;
      var rt = a.length > 1 ? toNum(a[1]) : 1;
      var dt = serialToDate(d);
      var start = new Date(dt.getFullYear(), 0, 1);
      var dayOfYear = Math.floor((dt - start) / 86400000) + 1;
      var jan1Dow = start.getDay(); // 0=Sun
      if (rt === 2) { // Monday start
        var off2 = (jan1Dow + 6) % 7;
        return Math.floor((dayOfYear + off2 - 1) / 7) + 1;
      }
      return Math.floor((dayOfYear + jan1Dow - 1) / 7) + 1;
    },
    MROUND: function (a) {
      var n = toNum(a[0]), m = toNum(a[1]);
      if (isErr(n)) return n; if (isErr(m)) return m;
      if (m === 0) return 0;
      if ((n > 0) !== (m > 0)) return err('#NUM', 'MROUND: dono ka sign same hona chahiye');
      return Math.round(n / m) * m;
    },
    EXACT: function (a) { return toStr(a[0]) === toStr(a[1]); },
    ISNA: function (a) { var v = a[0]; return isErr(v) && String(v.code).indexOf('#N/A') === 0; },
    ISERR: function (a) { var v = a[0]; return isErr(v) && String(v.code).indexOf('#N/A') !== 0; },
    IFNA: function (a) { var v = a[0]; return (isErr(v) && String(v.code).indexOf('#N/A') === 0) ? a[1] : v; },
    PI: function () { return Math.PI; },
    QUOTIENT: function (a) { var x = toNum(a[0]), y = toNum(a[1]); if (isErr(x)) return x; if (isErr(y)) return y; if (!y) return err('#DIV/0', '0 se bhaag nahi'); return Math.trunc(x / y); },
    EVEN: function (a) { var n = toNum(a[0]); if (isErr(n)) return n; var r = Math.ceil(Math.abs(n) / 2) * 2; return n < 0 ? -r : r; },
    ODD: function (a) { var n = toNum(a[0]); if (isErr(n)) return n; var r = Math.ceil(Math.abs(n)); if (r % 2 === 0) r += 1; return n < 0 ? -r : r; },
    FACT: function (a) { var n = toNum(a[0]); if (isErr(n)) return n; if (n < 0) return err('#NUM', 'FACT: negative nahi'); n = Math.floor(n); var f = 1; for (var i = 2; i <= n; i++) f *= i; return f; },
    COMBIN: function (a) { var n = toNum(a[0]), k = toNum(a[1]); if (isErr(n)) return n; if (isErr(k)) return k; if (n < 0 || k < 0 || k > n) return err('#NUM', 'COMBIN: value galat'); var r = 1; for (var i = 1; i <= k; i++) r = r * (n - k + i) / i; return Math.round(r); },
    GCD: function (a) { var f = flat(a), g = 0; for (var i = 0; i < f.length; i++) { var v = toNum(f[i]); if (isErr(v)) return v; v = Math.abs(Math.trunc(v)); while (v) { var t = g % v; g = v; v = t; } } return g; },
    SYD: function (a) {
      var c = toNum(a[0]), sv = toNum(a[1]), lf = toNum(a[2]), per = toNum(a[3]);
      if (isErr(c)) return c; if (isErr(sv)) return sv; if (isErr(lf)) return lf; if (isErr(per)) return per;
      if (lf <= 0 || per <= 0 || per > lf) return err('#NUM', 'SYD: life ya period galat');
      return (c - sv) * (lf - per + 1) * 2 / (lf * (lf + 1));
    },
    DDB: function (a) {
      var c = toNum(a[0]), sv = toNum(a[1]), lf = toNum(a[2]), per = toNum(a[3]);
      var f = a.length > 4 ? toNum(a[4]) : 2;
      if (isErr(c)) return c; if (isErr(sv)) return sv; if (isErr(lf)) return lf; if (isErr(per)) return per;
      if (lf <= 0 || per <= 0 || per > lf) return err('#NUM', 'DDB: life ya period galat');
      var book = c, dep = 0;
      for (var i = 1; i <= Math.floor(per); i++) {
        dep = Math.min(book * f / lf, book - sv);
        if (dep < 0) dep = 0;
        book -= dep;
      }
      return dep;
    },
    DOLLAR: function (a) {
      var n = toNum(a[0]); if (isErr(n)) return n;
      var dec = a.length > 1 ? toNum(a[1]) : 2; if (isErr(dec)) dec = 2;
      dec = Math.max(0, Math.min(10, Math.trunc(dec)));
      var neg = n < 0; n = Math.abs(n);
      var parts = n.toFixed(dec).split('.');
      var out = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (parts[1] ? '.' + parts[1] : '');
      return neg ? '($' + out + ')' : '$' + out;
    },
    XNPV: function (a) {
      var rate = toNum(a[0]); if (isErr(rate)) return rate;
      var vals = flat(a[1]).map(toNum), dts = flat(a[2]).map(toNum);
      if (vals.length !== dts.length) return err('#NUM', 'XNPV: value aur date barabar nahi');
      if (!vals.length) return err('#NUM', 'XNPV: khaali');
      var d0 = dts[0], sum = 0;
      for (var i = 0; i < vals.length; i++) {
        if (isErr(vals[i])) return vals[i];
        if (isErr(dts[i])) return dts[i];
        sum += vals[i] / Math.pow(1 + rate, (dts[i] - d0) / 365);
      }
      return sum;
    },
    PERCENTILE: function (a) {
      var f = flat(a[0]).map(toNum).filter(function (v) { return !isErr(v); }).sort(function (x, y) { return x - y; });
      var k = toNum(a[1]);
      if (isErr(k)) return k;
      if (!f.length) return err('#NUM', 'PERCENTILE: khaali');
      if (k < 0 || k > 1) return err('#NUM', 'PERCENTILE: k 0 se 1 ke beech');
      var idx = (f.length - 1) * k, lo = Math.floor(idx), hi = Math.ceil(idx);
      if (lo === hi) return f[lo];
      return f[lo] + (f[hi] - f[lo]) * (idx - lo);
    },
    QUARTILE: function (a) {
      var q = toNum(a[1]); if (isErr(q)) return q;
      if (q < 0 || q > 4) return err('#NUM', 'QUARTILE: quart 0 se 4');
      return W2P(a[0], q / 4);
    },
    CORREL: function (a) {
      var ys = flat(a[0]).map(toNum), xs = flat(a[1]).map(toNum);
      var st = regStats(xs, ys); if (st.err) return st.err;
      return st.r;
    },
    SLOPE: function (a) {
      var ys = flat(a[0]).map(toNum), xs = flat(a[1]).map(toNum);
      var st = regStats(xs, ys); if (st.err) return st.err;
      return st.m;
    },
    INTERCEPT: function (a) {
      var ys = flat(a[0]).map(toNum), xs = flat(a[1]).map(toNum);
      var st = regStats(xs, ys); if (st.err) return st.err;
      return st.b;
    },
    FORECAST: function (a) {
      var x = toNum(a[0]); if (isErr(x)) return x;
      var ys = flat(a[1]).map(toNum), xs = flat(a[2]).map(toNum);
      var st = regStats(xs, ys); if (st.err) return st.err;
      return st.m * x + st.b;
    },
    TREND: function (a) {
      var ys = flat(a[0]).map(toNum);
      var xs = a.length > 1 && a[1] !== undefined && a[1] !== null ? flat(a[1]).map(toNum) : ys.map(function (_, i) { return i + 1; });
      var nx = a.length > 2 && a[2] !== undefined && a[2] !== null ? flat(a[2]).map(toNum) : xs;
      var st = regStats(xs, ys); if (st.err) return st.err;
      var out = [];
      for (var i = 0; i < nx.length; i++) out.push([st.m * nx[i] + st.b]);
      return out;
    },
    MUNIT: function (a) {
      var n = toNum(a[0]); if (isErr(n)) return n;
      n = Math.trunc(n); if (n < 1 || n > 100) return err('#VALUE', 'MUNIT: 1 se 100');
      var out = [];
      for (var r = 0; r < n; r++) { var row = []; for (var c = 0; c < n; c++) row.push(r === c ? 1 : 0); out.push(row); }
      return out;
    },
    RANDARRAY: function (a) {
      var rows = a.length > 0 && a[0] !== undefined ? toNum(a[0]) : 1;
      var cols = a.length > 1 && a[1] !== undefined ? toNum(a[1]) : 1;
      var mn = a.length > 2 && a[2] !== undefined ? toNum(a[2]) : 0;
      var mx = a.length > 3 && a[3] !== undefined ? toNum(a[3]) : 1;
      var whole = a.length > 4 ? !!a[4] : false;
      if (isErr(rows) || isErr(cols)) return err('#VALUE', 'RANDARRAY: size galat');
      rows = Math.trunc(rows); cols = Math.trunc(cols);
      if (rows < 1 || cols < 1) return err('#VALUE', 'RANDARRAY: 1 se bada chahiye');
      var out = [];
      for (var r = 0; r < rows; r++) {
        var row = [];
        for (var c = 0; c < cols; c++) {
          var v = mn + Math.random() * (mx - mn);
          row.push(whole ? Math.floor(v) : v);
        }
        out.push(row);
      }
      return out;
    },
    VSTACK: function (a) {
      var out = [];
      for (var i = 0; i < a.length; i++) {
        var m = asMatrix(a[i]);
        for (var r = 0; r < m.length; r++) out.push(m[r].slice());
      }
      var w = 0; out.forEach(function (r) { if (r.length > w) w = r.length; });
      out.forEach(function (r) { while (r.length < w) r.push(err('#N/A', 'khaali')); });
      return out;
    },
    HSTACK: function (a) {
      var mats = a.map(asMatrix), h = 0;
      mats.forEach(function (m) { if (m.length > h) h = m.length; });
      var out = [];
      for (var r = 0; r < h; r++) {
        var row = [];
        for (var i = 0; i < mats.length; i++) {
          var m = mats[i];
          if (r < m.length) row = row.concat(m[r]);
          else { var w = m[0] ? m[0].length : 1; for (var c = 0; c < w; c++) row.push(err('#N/A', 'khaali')); }
        }
        out.push(row);
      }
      return out;
    },
    TAKE: function (a) {
      var m = asMatrix(a[0]);
      var rows = a.length > 1 && a[1] !== undefined ? Math.trunc(toNum(a[1])) : m.length;
      var cols = a.length > 2 && a[2] !== undefined ? Math.trunc(toNum(a[2])) : (m[0] ? m[0].length : 1);
      var out = rows >= 0 ? m.slice(0, rows) : m.slice(rows);
      return out.map(function (r) { return cols >= 0 ? r.slice(0, cols) : r.slice(cols); });
    },
    DROP: function (a) {
      var m = asMatrix(a[0]);
      var rows = a.length > 1 && a[1] !== undefined ? Math.trunc(toNum(a[1])) : 0;
      var cols = a.length > 2 && a[2] !== undefined ? Math.trunc(toNum(a[2])) : 0;
      var out = rows >= 0 ? m.slice(rows) : m.slice(0, m.length + rows);
      return out.map(function (r) { return cols >= 0 ? r.slice(cols) : r.slice(0, r.length + cols); });
    },
    TOCOL: function (a) {
      var m = asMatrix(a[0]);
      var ignore = a.length > 1 ? Math.trunc(toNum(a[1]) || 0) : 0;
      var byCol = a.length > 2 ? Math.trunc(toNum(a[2]) || 0) : 0;
      var vals = [];
      function keep(v) {
        if (ignore === 1 && (v === '' || v === null || v === undefined)) return false;
        if (ignore === 2 && isErr(v)) return false;
        if (ignore === 3 && (v === '' || v === null || v === undefined || isErr(v))) return false;
        return true;
      }
      if (byCol) {
        var w = 0; m.forEach(function (r) { if (r.length > w) w = r.length; });
        for (var c = 0; c < w; c++) for (var r2 = 0; r2 < m.length; r2++) { var v2 = m[r2][c]; if (v2 === undefined) v2 = ''; if (keep(v2)) vals.push([v2]); }
      } else {
        m.forEach(function (r) { r.forEach(function (v) { if (keep(v)) vals.push([v]); }); });
      }
      if (!vals.length) return err('#CALC', 'TOCOL: kuch nahi bacha');
      return vals;
    },
    CHOOSECOLS: function (a) {
      var m = asMatrix(a[0]);
      var idx = a.slice(1).map(function (x) { return Math.trunc(toNum(x)); });
      var out = m.map(function (r) {
        return idx.map(function (i) {
          if (i === 0) return err('#VALUE', 'CHOOSECOLS: 0 nahi');
          var j = i > 0 ? i - 1 : r.length + i;
          return r[j] === undefined ? err('#REF', 'CHOOSECOLS: column nahi') : r[j];
        });
      });
      return out;
    },
    SORTBY: function (a) {
      var m = asMatrix(a[0]);
      var keys = [];
      for (var i = 1; i < a.length; i += 2) {
        var by = flat(a[i]).map(function (v) { return v; });
        var ord = (i + 1 < a.length && a[i + 1] !== undefined) ? toNum(a[i + 1]) : 1;
        if (isErr(ord)) ord = 1;
        keys.push({ by: by, dir: ord < 0 ? -1 : 1 });
      }
      var idxs = m.map(function (_, i) { return i; });
      idxs.sort(function (x, y) {
        for (var k = 0; k < keys.length; k++) {
          var A = keys[k].by[x], B = keys[k].by[y];
          if (A === B) continue;
          if (typeof A === 'number' && typeof B === 'number') return (A - B) * keys[k].dir;
          return (String(A) < String(B) ? -1 : 1) * keys[k].dir;
        }
        return 0;
      });
      return idxs.map(function (i) { return m[i].slice(); });
    },
    TEXTSPLIT: function (a) {
      var txt = toStr(a[0]);
      var cd = a.length > 1 && a[1] !== undefined ? toStr(a[1]) : '';
      var rd = a.length > 2 && a[2] !== undefined ? toStr(a[2]) : '';
      var ign = a.length > 3 ? !!a[3] : false;
      var rows = rd ? txt.split(rd) : [txt];
      var out = rows.map(function (line) {
        var cells = cd ? line.split(cd) : [line];
        return ign ? cells.filter(function (c) { return c !== ''; }) : cells;
      });
      return out;
    },
    LCM: function (a) {
      var f = flat(a); if (!f.length) return err('#VALUE', 'LCM: koi number nahi');
      function g2(x, y) { while (y) { var t = x % y; x = y; y = t; } return x; }
      var l = 1;
      for (var i = 0; i < f.length; i++) {
        var v = toNum(f[i]); if (isErr(v)) return v;
        if (v < 0) return err('#NUM', 'LCM: negative nahi chalta');
        v = Math.trunc(v); if (v === 0) return 0;
        l = Math.abs(l * v) / g2(l, v);
      }
      return l;
    },
    CLEAN: function (a) { return toStr(a[0]).replace(/[\x00-\x1f]/g, ''); },
    ISLOGICAL: function (a) { return typeof a[0] === 'boolean'; },
    ISEVEN: function (a) { var n = toNum(a[0]); if (isErr(n)) return n; return Math.trunc(Math.abs(n)) % 2 === 0; },
    ISODD: function (a) { var n = toNum(a[0]); if (isErr(n)) return n; return Math.trunc(Math.abs(n)) % 2 === 1; },
    N: function (a) {
      var v = a[0];
      if (isErr(v)) return v;
      if (typeof v === 'boolean') return v ? 1 : 0;
      if (v === null || v === undefined || v === '') return 0;
      if (typeof v === 'number') return v;
      var n = toNum(v);
      return isErr(n) ? 0 : n;
    },
    TYPE: function (a) {
      var v = a[0];
      if (isErr(v)) return 16;
      if (Array.isArray(v)) return 64;
      if (typeof v === 'boolean') return 4;
      if (typeof v === 'number') return 1;
      return 2;
    },
    SLN: function (a) {
      var c = toNum(a[0]), sv = toNum(a[1]), lf = toNum(a[2]);
      if (isErr(c)) return c; if (isErr(sv)) return sv; if (isErr(lf)) return lf;
      if (!lf) return err('#DIV/0', 'SLN: life 0 nahi ho sakti');
      return (c - sv) / lf;
    },
    DB: function (a) {
      var c = toNum(a[0]), sv = toNum(a[1]), lf = toNum(a[2]), per = toNum(a[3]);
      var mo = a.length > 4 ? toNum(a[4]) : 12;
      if (isErr(c)) return c; if (isErr(sv)) return sv; if (isErr(lf)) return lf;
      if (isErr(per)) return per; if (isErr(mo)) return mo;
      if (c <= 0 || lf <= 0 || per <= 0) return err('#NUM', 'DB: value galat');
      var rate = Math.round((1 - Math.pow(sv / c, 1 / lf)) * 1000) / 1000;
      var total = 0, dep = 0, i;
      for (i = 1; i <= Math.floor(per); i++) {
        dep = i === 1 ? c * rate * mo / 12 : (c - total) * rate;
        if (i === Math.floor(per) && mo < 12 && per <= lf) dep = dep; // last full year
        total += dep;
      }
      if (per > lf && mo < 12) { dep = (c - total) * rate * (12 - mo) / 12; }
      return Math.round(dep * 100) / 100;
    },
    RUPEE: function (a) {
      var n = toNum(a[0]); if (isErr(n)) return n;
      var dec = a.length > 1 ? toNum(a[1]) : 2; if (isErr(dec)) dec = 2;
      dec = Math.max(0, Math.min(4, Math.trunc(dec)));
      var neg = n < 0; n = Math.abs(n);
      var parts = n.toFixed(dec).split('.');
      var ip = parts[0], rest = ip.length > 3 ? ip.slice(-3) : ip, head = ip.length > 3 ? ip.slice(0, -3) : '';
      head = head.replace(/\B(?=(\d{2})+(?!\d))/g, ',');
      var out = (head ? head + ',' : '') + rest;
      if (parts[1]) out += '.' + parts[1];
      return (neg ? '-' : '') + '\u20b9' + out;
    },
    CHAR: function (a) { var n = toNum(a[0]); return isErr(n) ? n : String.fromCharCode(n); },
    CODE: function (a) { var str = toStr(a[0]); return str ? str.charCodeAt(0) : err('#VALUE', 'CODE: khaali text'); },
    DATEVALUE: function (a) { var d = parseDateStr(toStr(a[0])); return d === null ? err('#VALUE', 'DATEVALUE: date samajh nahi aayi') : d; },
    TIME: function (a) { var h = toNum(a[0] || 0), m = toNum(a[1] || 0), sec = toNum(a[2] || 0); if (isErr(h)) return h; if (isErr(m)) return m; if (isErr(sec)) return sec; return (h * 3600 + m * 60 + sec) / 86400; },
    DAYS: function (a) { var e2 = toNum(a[0]), s2 = toNum(a[1]); if (isErr(e2)) return e2; if (isErr(s2)) return s2; return Math.round(e2 - s2); },
    YEARFRAC: function (a) {
      // v1.132.3: Excel jaisa - basis 0 = US 30/360 (pehle days/360 deta tha, isliye 1 saal par 1.0138 aata tha)
      var s3 = toNum(a[0]), e3 = toNum(a[1]), basis = a.length > 2 ? toNum(a[2]) : 0;
      if (isErr(s3)) return s3;
      if (isErr(e3)) return e3;
      // v1.133.0: Excel jaisa - start end ke baad ho to dates swap karke positive deta hai
      if (s3 > e3) { var _t = s3; s3 = e3; e3 = _t; }
      var days = e3 - s3;
      var ds = serialToDate(s3), de = serialToDate(e3);
      var d1 = ds.getDate(), m1 = ds.getMonth(), y1 = ds.getFullYear();
      var d2 = de.getDate(), m2 = de.getMonth(), y2 = de.getFullYear();
      function lastDay(y, m) { return new Date(y, m + 1, 0).getDate(); }
      if (basis === 1) {
        var isLeap = (y1 % 4 === 0 && y1 % 100 !== 0) || y1 % 400 === 0;
        return days / (isLeap ? 366 : 365);
      }
      if (basis === 2) return days / 360;
      if (basis === 3) return days / 365;
      if (basis === 4) {
        if (d1 === 31) d1 = 30;
        if (d2 === 31) d2 = 30;
        return ((y2 - y1) * 360 + (m2 - m1) * 30 + (d2 - d1)) / 360;
      }
      if (d1 === 31 || (m1 === 1 && d1 === lastDay(y1, m1))) d1 = 30;
      if (d2 === 31 && d1 === 30) d2 = 30;
      if (m2 === 1 && d2 === lastDay(y2, m2) && d1 === 30) d2 = 30;
      return ((y2 - y1) * 360 + (m2 - m1) * 30 + (d2 - d1)) / 360;
    },
    SIN: function (a) { var n = toNum(a[0]); return isErr(n) ? n : Math.sin(n); },
    COS: function (a) { var n = toNum(a[0]); return isErr(n) ? n : Math.cos(n); },
    TAN: function (a) { var n = toNum(a[0]); return isErr(n) ? n : Math.tan(n); },
    ASIN: function (a) { var n = toNum(a[0]); return isErr(n) ? n : Math.asin(n); },
    ACOS: function (a) { var n = toNum(a[0]); return isErr(n) ? n : Math.acos(n); },
    ATAN: function (a) { var n = toNum(a[0]); return isErr(n) ? n : Math.atan(n); },
    DEGREES: function (a) { var n = toNum(a[0]); return isErr(n) ? n : n * 180 / Math.PI; },
    RADIANS: function (a) { var n = toNum(a[0]); return isErr(n) ? n : n * Math.PI / 180; },
    MODE: function (a) { var f = flat(a), counts = {}, best = null, bestN = 0; for (var i = 0; i < f.length; i++) { var v = toNum(f[i]); if (isErr(v)) continue; counts[v] = (counts[v] || 0) + 1; if (counts[v] > bestN) { bestN = counts[v]; best = v; } } return best === null ? err('#N/A', 'MODE: koi repeat nahi') : best; },
    REPLACE: function (a) { var txt = toStr(a[0]), st = toNum(a[1]), len = toNum(a[2]), rep2 = toStr(a[3]); if (isErr(st)) return st; if (isErr(len)) return len; return txt.slice(0, Math.max(0, st - 1)) + rep2 + txt.slice(Math.max(0, st - 1) + Math.max(0, len)); },
    SEARCH: function (a) { var f2 = toStr(a[0]), str2 = toStr(a[1]), st2 = a.length > 2 ? toNum(a[2]) : 1; if (isErr(st2)) return st2; var hay = str2.slice(Math.max(0, st2 - 1)); var idx2; if (/[*?]/.test(f2)) { var rx = wildToRe(f2); var mres = null; for (var k2 = 0; k2 <= hay.length; k2++) { var sub = hay.slice(k2); if (rx.test(sub)) { mres = k2; break; } } idx2 = mres === null ? -1 : mres; } else idx2 = hay.toLowerCase().indexOf(f2.toLowerCase()); return idx2 < 0 ? err('#VALUE', 'SEARCH: nahi mila') : idx2 + st2; },
    LOOKUP: function (a) { var needle = a[0], vec = flat([a[1]]), res = a.length > 2 ? flat([a[2]]) : vec; var best = -1; for (var i = 0; i < vec.length; i++) { var cmp = compareVals(vec[i], needle); if (cmp.a <= cmp.b) best = i; } return best < 0 ? err('#N/A', 'LOOKUP: value nahi mili') : res[best]; },
    INDIRECT: function (a, ctx2) {
      var refTxt = toStr(a[0]).trim();
      if (!refTxt) return err('#REF', 'INDIRECT: khaali reference');
      var m = /^(?:(?:'([^']+)'|([A-Za-z0-9_\u0900-\u097F ]+))!)?\$?([A-Za-z]{1,3})\$?(\d+)(?::\$?([A-Za-z]{1,3})\$?(\d+))?$/.exec(refTxt);
      if (!m) return err('#REF', 'INDIRECT: "' + refTxt + '" samajh nahi aaya');
      var sn = m[1] || m[2] || null;
      var c1 = colToNum(m[3]), r1 = parseInt(m[4], 10);
      var c2 = m[5] ? colToNum(m[5]) : c1, r2v = m[6] ? parseInt(m[6], 10) : r1;
      var out = [];
      for (var r = Math.min(r1, r2v); r <= Math.max(r1, r2v); r++) {
        var row = [];
        for (var c = Math.min(c1, c2); c <= Math.max(c1, c2); c++) row.push(ctx2.getVal(sn, c, r));
        out.push(row);
      }
      return (out.length === 1 && out[0].length === 1) ? out[0][0] : out;
    },
    OFFSET: function (a, ctx3) {
      var base = toStr(a[0]);
      var m2 = /^\$?([A-Za-z]{1,3})\$?(\d+)$/.exec(base.replace(/^.*!/, ''));
      if (!m2) return err('#REF', 'OFFSET: base reference galat');
      var c0 = colToNum(m2[1]), r0 = parseInt(m2[2], 10);
      var dr = toNum(a[1] || 0), dc = toNum(a[2] || 0);
      var h = a.length > 3 ? toNum(a[3]) : 1, w = a.length > 4 ? toNum(a[4]) : 1;
      if (isErr(dr) || isErr(dc) || isErr(h) || isErr(w)) return err('#VALUE', 'OFFSET: number galat');
      var out = [];
      for (var r = 0; r < h; r++) {
        var row = [];
        for (var c = 0; c < w; c++) row.push(ctx3.getVal(null, c0 + dc + c, r0 + dr + r));
        out.push(row);
      }
      return (h === 1 && w === 1) ? out[0][0] : out;
    },
    XLOOKUP: function (a) {
      var needle2 = a[0], lookArr = flat([a[1]]), retArr = Array.isArray(a[2]) ? asMatrix(a[2]) : null;
      var ifNA = a.length > 3 ? a[3] : null;
      var matchMode = a.length > 4 ? toNum(a[4]) : 0;
      var searchMode = a.length > 5 ? toNum(a[5]) : 1;
      if (isErr(matchMode)) return matchMode;
      var wantNum2 = typeof needle2 === 'number';
      var idx = -1, i2;
      var order = [];
      if (searchMode === -1 || searchMode === -2) { for (i2 = lookArr.length - 1; i2 >= 0; i2--) order.push(i2); }
      else { for (i2 = 0; i2 < lookArr.length; i2++) order.push(i2); }
      for (var oi = 0; oi < order.length; oi++) {
        i2 = order[oi];
        var lv = lookArr[i2];
        if (matchMode === 2) { if (wildToRe(toStr(needle2)).test(toStr(lv))) { idx = i2; break; } continue; }
        if (typeof lv === 'number' !== wantNum2) continue;
        var xcv = compareVals(lv, needle2);
        if (xcv.a === xcv.b) { idx = i2; break; }
      }
      if (idx < 0) {
        if (matchMode === -1 || matchMode === 1) {
          var best = -1;
          for (i2 = 0; i2 < lookArr.length; i2++) {
            var cvx = compareVals(lookArr[i2], needle2);
            if (matchMode === -1 ? cvx.a <= cvx.b : cvx.a >= cvx.b) best = i2;
          }
          idx = best;
        }
      }
      if (idx < 0) return ifNA !== null ? ifNA : err('#N/A', 'XLOOKUP: value nahi mili');
      if (!retArr) return lookArr[idx];
      if (retArr.length && retArr[0] && retArr[0].length === 1) return retArr[idx] ? retArr[idx][0] : null;
      if (retArr.length === 1) return retArr[0][idx];
      return retArr.map(function (row) { return [row[idx]]; });
    },
    XMATCH: function (a) {
      var needle = a[0], arr = flat([a[1]]), mode = a.length > 2 ? toNum(a[2]) : 0;
      if (isErr(mode)) return mode;
      var i;
      if (mode === 0) {
        for (i = 0; i < arr.length; i++) {
          var cv = compareVals(arr[i], needle);
          if (cv.a === cv.b && (typeof arr[i] === 'number') === (typeof needle === 'number')) return i + 1;
        }
        return err('#N/A', 'XMATCH: nahi mila');
      }
      if (mode === 2) { for (i = 0; i < arr.length; i++) { if (wildToRe(toStr(needle)).test(toStr(arr[i]))) return i + 1; } return err('#N/A', 'XMATCH: pattern nahi mila'); }
      if (mode === -1) { for (i = arr.length - 1; i >= 0; i--) { var cv2 = compareVals(arr[i], needle); if (cv2.a === cv2.b) return i + 1; } return err('#N/A', 'XMATCH: nahi mila'); }
      return err('#N/A', 'XMATCH: mode samajh nahi aaya');
    },
    SUBTOTAL: function (a) {
      var fnNum = toNum(a[0]);
      if (isErr(fnNum)) return fnNum;
      var code = fnNum > 100 ? fnNum - 100 : fnNum;
      var map = { 1: 'AVERAGE', 2: 'COUNT', 3: 'COUNTA', 4: 'MAX', 5: 'MIN', 6: 'PRODUCT', 7: 'STDEV', 8: 'STDEV', 9: 'SUM', 10: 'VAR', 11: 'VAR' };
      var fname = map[code];
      if (!fname || !FUNCS[fname]) return err('#VALUE', 'SUBTOTAL: function number galat');
      return FUNCS[fname](a.slice(1));
    },
    AGGREGATE: function (a) {
      var fnNum = toNum(a[0]);
      if (isErr(fnNum)) return fnNum;
      var map2 = { 1: 'AVERAGE', 2: 'COUNT', 3: 'COUNTA', 4: 'MAX', 5: 'MIN', 6: 'PRODUCT', 7: 'STDEV', 8: 'STDEV', 9: 'SUM', 10: 'VAR', 11: 'VAR', 12: 'MEDIAN', 14: 'LARGE', 15: 'SMALL' };
      var fname2 = map2[fnNum];
      if (!fname2 || !FUNCS[fname2]) return err('#VALUE', 'AGGREGATE: function number galat');
      return FUNCS[fname2](a.slice(2));
    },
    UNIQUE: function (a) {
      var rows = asMatrix(a[0]), seen = {}, out = [];
      rows.forEach(function (r) {
        var key = r.map(function (x) { return toStr(x); }).join('\u0001');
        if (!seen[key]) { seen[key] = 1; out.push(r.slice()); }
      });
      return out;
    },
    SORT: function (a) {
      var rows = asMatrix(a[0]), idx = a.length > 1 ? toNum(a[1]) : 1, dir = a.length > 2 ? toNum(a[2]) : 1;
      if (isErr(idx)) return idx;
      var copy = rows.map(function (r) { return r.slice(); });
      copy.sort(function (x, y) {
        var cv = compareVals(x[idx - 1], y[idx - 1]);
        if (cv.a === cv.b) return 0;
        return (cv.a < cv.b ? -1 : 1) * (dir < 0 ? -1 : 1);
      });
      return copy;
    },
    FILTER: function (a) {
      var rows = asMatrix(a[0]), cond = a[1];
      var flatCond = Array.isArray(cond) ? flat([cond]) : null;
      var out = [];
      rows.forEach(function (r, i) {
        var keep = flatCond ? !!flatCond[i] : !!cond;
        if (keep) out.push(r.slice());
      });
      if (!out.length) return err('#CALC', 'FILTER: kuch match nahi hua');
      return out;
    },
    SEQUENCE: function (a) {
      // v1.131.7: SEQUENCE(0) ab 0 hi rehta hai (|| se 1 ban jata tha) -> Excel jaisa #CALC
      var rows = (a.length && a[0] !== undefined) ? toNum(a[0]) : 1, cols = a.length > 1 ? toNum(a[1]) : 1;
      var start = a.length > 2 ? toNum(a[2]) : 1, step = a.length > 3 ? toNum(a[3]) : 1;
      if (isErr(rows) || isErr(cols) || isErr(start) || isErr(step)) return err('#VALUE', 'SEQUENCE: number galat');
      if (rows < 1 || cols < 1) return err('#CALC', 'SEQUENCE: 0 se bada number chahiye');
      var out = [], v2 = start;
      for (var r = 0; r < rows; r++) {
        var row = [];
        for (var c = 0; c < cols; c++) { row.push(v2); v2 += step; }
        out.push(row);
      }
      return out;
    },
    TRANSPOSE: function (a) {
      var m3 = asMatrix(a[0]);
      if (!m3.length) return err('#VALUE', 'TRANSPOSE: khaali');
      var out = [];
      for (var c = 0; c < m3[0].length; c++) {
        var row = [];
        for (var r = 0; r < m3.length; r++) row.push(m3[r][c]);
        out.push(row);
      }
      return out;
    },
    LET: function (a) {
      // LET(name, value, name2, value2, ..., calc) - engine ka simple roop
      if (a.length < 3) return err('#VALUE', 'LET: kam se kam 3 argument');
      return a[a.length - 1];
    },
    NA: function () { return err('#N/A', 'NA() - value nahi mili'); },
    LOG10: function (a) { var n = toNum(a[0]); if (isErr(n)) return n; if (n <= 0) return err('#NUM', 'LOG10 sirf positive number par'); return Math.log(n) / Math.LN10; },
    LOG: function (a) { var n = toNum(a[0]); if (isErr(n)) return n; if (n <= 0) return err('#NUM', 'LOG sirf positive number par'); if (a.length > 1) { var b = toNum(a[1]); if (isErr(b)) return b; return Math.log(n) / Math.log(b); } return Math.log(n) / Math.LN10; },
    LN: function (a) { var n = toNum(a[0]); if (isErr(n)) return n; if (n <= 0) return err('#NUM', 'LN sirf positive number par'); return Math.log(n); },
    EXP: function (a) { var n = toNum(a[0]); return isErr(n) ? n : Math.exp(n); },
    PRODUCT: function (a) { var n = numbers(a); if (isErr(n)) return n; if (!n.length) return 0; var p = 1; for (var i = 0; i < n.length; i++) p *= n[i]; return p; },
    CEILING: function (a) { var n = toNum(a[0]); if (isErr(n)) return n; var m = a.length > 1 ? toNum(a[1]) : 1; if (isErr(m)) return m; if (!m) return 0; return Math.ceil(n / m) * m; },
    FLOOR: function (a) { var n = toNum(a[0]); if (isErr(n)) return n; var m = a.length > 1 ? toNum(a[1]) : 1; if (isErr(m)) return m; if (!m) return err('#DIV/0', 'FLOOR mein 0 nahi'); return Math.floor(n / m) * m; },
    SIGN: function (a) { var n = toNum(a[0]); return isErr(n) ? n : (n > 0 ? 1 : n < 0 ? -1 : 0); },
    TRUNC: function (a) { var n = toNum(a[0]); if (isErr(n)) return n; var d = a.length > 1 ? toNum(a[1]) : 0; if (isErr(d)) return d; var f = Math.pow(10, d); var x = n * f; var e = Math.abs(x) * 1e-12; var t = x >= 0 ? Math.floor(x + e) : Math.ceil(x - e); return t / f; },
    SUMSQ: function (a) { var n = numbers(a); if (isErr(n)) return n; var s = 0; for (var i = 0; i < n.length; i++) s += n[i] * n[i]; return s; },
    VAR: function (a) { var n = numbers(a); if (isErr(n)) return n; if (n.length < 2) return err('#DIV/0', 'VAR ke liye 2 value chahiye'); var m = n.reduce(function (x, y) { return x + y; }, 0) / n.length; var v = 0; for (var i = 0; i < n.length; i++) v += (n[i] - m) * (n[i] - m); return v / (n.length - 1); },
    RAND: function () { return Math.random(); },
    RANDBETWEEN: function (a) { var lo = toNum(a[0]), hi = toNum(a[1]); if (isErr(lo)) return lo; if (isErr(hi)) return hi; if (lo > hi) { var t2 = lo; lo = hi; hi = t2; } return Math.floor(Math.random() * (hi - lo + 1)) + lo; },
    EOMONTH: function (a) { var d = toNum(a[0]), m = toNum(a[1] || 0); if (isErr(d)) return d; if (isErr(m)) return m; var dt = serialToDate(d); var out2 = new Date(dt.getFullYear(), dt.getMonth() + m + 1, 0); return dateSerial(out2); },
    WORKDAY: function (a) {
      var d = toNum(a[0]), n2 = toNum(a[1] || 0);
      if (isErr(d)) return d; if (isErr(n2)) return n2;
      var hols2 = holidaySerials(a[2]);
      var dt2 = serialToDate(d), step = n2 >= 0 ? 1 : -1, left = Math.abs(n2);
      var guard = 0;
      while (left > 0 && guard < 40000) {
        guard++;
        dt2 = new Date(dt2.getFullYear(), dt2.getMonth(), dt2.getDate() + step);
        var dow = dt2.getDay();
        if (dow !== 0 && dow !== 6 && !hols2[dateSerial(dt2)]) left--;
      }
      return dateSerial(dt2);
    },
    WEEKDAY: function (a) { var d = toNum(a[0]); if (isErr(d)) return d; var t3 = a.length > 1 ? toNum(a[1]) : 1; if (isErr(t3)) return t3; var wd = serialToDate(d).getDay(); if (t3 === 2) return wd === 0 ? 7 : wd; if (t3 === 3) return wd === 0 ? 6 : wd - 1; return wd + 1; },
    HOUR: function (a) { var d = toNum(a[0]); if (isErr(d)) return d; var frac = d - Math.floor(d); return Math.round(frac * 24) % 24; },
    MINUTE: function (a) { var d = toNum(a[0]); if (isErr(d)) return d; var frac = d - Math.floor(d); return Math.round(frac * 1440) % 60; },
    SECOND: function (a) { var d = toNum(a[0]); if (isErr(d)) return d; var frac = d - Math.floor(d); return Math.round(frac * 86400) % 60; },
    TEXTBEFORE: function (a) { var s2 = toStr(a[0]), del = toStr(a[1]); if (del === '') return s2; var i2 = s2.indexOf(del); return i2 < 0 ? err('#N/A', 'delimiter nahi mila') : s2.slice(0, i2); },
    TEXTAFTER: function (a) { var s3 = toStr(a[0]), del2 = toStr(a[1]); if (del2 === '') return s3; var i3 = s3.indexOf(del2); return i3 < 0 ? err('#N/A', 'delimiter nahi mila') : s3.slice(i3 + del2.length); },
    SPLIT: function (a) { var s4 = toStr(a[0]), del3 = a.length > 1 ? toStr(a[1]) : ','; return s4.split(del3 || ','); },
    PMT: function (a) {
      var rate = toNum(a[0]), nper = toNum(a[1]), pv = toNum(a[2]);
      var fv = a.length > 3 && a[3] !== undefined ? toNum(a[3]) : 0;
      var type = a.length > 4 && a[4] !== undefined ? toNum(a[4]) : 0;
      if (isErr(rate)) return rate; if (isErr(nper)) return nper; if (isErr(pv)) return pv;
      if (isErr(fv)) return fv; if (isErr(type)) return type;
      if (nper === 0) return err('#NUM', 'PMT: kitni kist (nper) 0 nahi ho sakti');
      if (rate === 0) return -(pv + fv) / nper;
      var p = Math.pow(1 + rate, nper);
      return -(pv * p + fv) * rate / ((1 + rate * type) * (p - 1));
    }
  });

  function wildToRe(pattern) {
    var out = '^';
    for (var i = 0; i < pattern.length; i++) {
      var ch = pattern[i];
      if (ch === '*') out += '[\\s\\S]*';
      else if (ch === '?') out += '[\\s\\S]';
      else if ('\\^$.|+()[]{}'.indexOf(ch) >= 0) out += '\\' + ch;
      else out += ch;
    }
    return new RegExp(out + '$', 'i');
  }
  function isBlankVal(v) { return v === null || v === undefined || v === ''; }
  // v1.37.0 - criteria ek baar taiyar karo, phir hazaron cell par chalao (SUMIFS/COUNTIFS speed)
  function prepCrit(crit) {
    if (isErr(crit)) return function () { return false; };
    if (typeof crit === 'string') {
      var m = /^(>=|<=|<>|>|<|=)\s*(.*)$/.exec(crit);
      if (m) {
        var op = m[1], rhs = m[2], rhsT = rhs.trim();
        var isNum = rhsT !== '' && !isNaN(Number(rhsT));
        if (isNum) {
          var num = Number(rhsT);
          return function (v) {
            if (isBlankVal(v) || typeof v === 'string') return op === '<>';
            var nv = typeof v === 'number' ? v : toNum(v);
            if (isErr(nv)) return op === '<>';
            switch (op) {
              case '=': return nv === num;
              case '<>': return nv !== num;
              case '>': return nv > num;
              case '<': return nv < num;
              case '>=': return nv >= num;
              case '<=': return nv <= num;
            }
            return false;
          };
        }
        var rhsLow = rhs.toLowerCase();
        return function (v) {
          var a = isBlankVal(v) ? '' : toStr(v).toLowerCase();
          switch (op) {
            case '=': return a === rhsLow;
            case '<>': return a !== rhsLow;
            case '>': return a > rhsLow;
            case '<': return a < rhsLow;
            case '>=': return a >= rhsLow;
            case '<=': return a <= rhsLow;
          }
          return false;
        };
      }
      if (/[*?]/.test(crit)) {
        var rx = wildToRe(crit);
        return function (v) { return isBlankVal(v) ? false : rx.test(toStr(v)); };
      }
      if (crit.trim() !== '' && !isNaN(Number(crit.trim()))) {
        var nEq = Number(crit.trim());
        return function (v) { return typeof v === 'number' && v === nEq; };
      }
      var lowEq = crit.toLowerCase();
      return function (v) { return isBlankVal(v) ? crit === '' : toStr(v).toLowerCase() === lowEq; };
    }
    if (typeof crit === 'number') return function (v) { return !isBlankVal(v) && typeof v === 'number' && v === crit; };
    return function () { return false; };
  }

  function matchCriteria(cellVal, crit) {
    if (isErr(crit)) return false;
    if (typeof crit === 'string') {
      var m = /^(>=|<=|<>|>|<|=)\s*(.*)$/.exec(crit);
      if (m) {
        var op = m[1], rhs = m[2];
        var isNumCmp = rhs.trim() !== '' && !isNaN(Number(rhs.trim()));
        if (isNumCmp) {
          // numeric comparison: khaali/text cell kabhi match nahi karta
          if (isBlankVal(cellVal) || typeof cellVal === 'string') return op === '<>';
          var nv = typeof cellVal === 'number' ? cellVal : toNum(cellVal);
          if (isErr(nv)) return op === '<>';
          var rn2 = Number(rhs.trim());
          switch (op) {
            case '=': return nv === rn2;
            case '<>': return nv !== rn2;
            case '>': return nv > rn2;
            case '<': return nv < rn2;
            case '>=': return nv >= rn2;
            case '<=': return nv <= rn2;
          }
        }
        var a = isBlankVal(cellVal) ? '' : toStr(cellVal).toLowerCase();
        var b = rhs.toLowerCase();
        switch (op) {
          case '=': return a === b;
          case '<>': return a !== b;
          case '>': return a > b;
          case '<': return a < b;
          case '>=': return a >= b;
          case '<=': return a <= b;
        }
      }
      if (/[*?]/.test(crit)) {
        if (isBlankVal(cellVal)) return false;
        return wildToRe(crit).test(toStr(cellVal));
      }
      if (isBlankVal(cellVal)) return crit === '';
      var critT = crit.trim();
      if (critT !== '' && !isNaN(Number(critT))) {
        // "5" jaisa criteria: sirf number cell match karta hai (text "5" nahi)
        return typeof cellVal === 'number' && cellVal === Number(critT);
      }
      return toStr(cellVal).toLowerCase() === crit.toLowerCase();
    }
    if (typeof crit === 'number') {
      if (isBlankVal(cellVal) || typeof cellVal !== 'number') return false;
      return cellVal === crit;
    }
    return false;
  }

  // ---------- evaluation ----------
  function evalAst(node, ctx) {
    switch (node.k) {
      case 'num': return node.v;
      case 'str': return node.v;
      case 'bool': return node.v;
      case 'blank': return null;
      case 'err': return err(node.v.replace(/[!?]$/, ''), 'Formula mein ' + node.v + ' hai');
      case 'neg': { var v = toNum(evalAst(node.v, ctx)); return isErr(v) ? v : -v; }
      case 'pct': { var p = toNum(evalAst(node.v, ctx)); return isErr(p) ? p : p / 100; }
      case 'ref': {
        if (node.sheet2) {
          var span = ctx.span(node.sheet, node.sheet2), vals = [];
          for (var si = 0; si < span.length; si++) vals.push(ctx.getVal(span[si], node.a.c, node.a.r, node.a.ac, node.a.ar));
          return vals;
        }
        return ctx.getVal(node.sheet, node.a.c, node.a.r, node.a.ac, node.a.ar);
      }
      case 'range': {
        var arr = [], sheet = node.sheet;
        var c1 = Math.min(node.a.c, node.b.c), c2 = Math.max(node.a.c, node.b.c);
        var r1 = Math.min(node.a.r, node.b.r), r2 = Math.max(node.a.r, node.b.r);
        var sheets = node.sheet2 ? ctx.span(node.sheet, node.sheet2) : [sheet];
        for (var s3 = 0; s3 < sheets.length; s3++) {
          for (var r = r1; r <= r2; r++) {
            var row = [];
            for (var c = c1; c <= c2; c++) row.push(ctx.getVal(sheets[s3], c, r));
            arr.push(row);
          }
        }
        return arr;
      }
      case 'rangeall': {
        var out = [];
        var lo = Math.min(node.a, node.b), hi = Math.max(node.a, node.b);
        var maxR = 200, maxC = 30;
        if (node.axis === 'col') {
          for (var rr = 1; rr <= maxR; rr++) {
            var rowv = [];
            for (var cc = lo; cc <= hi; cc++) rowv.push(ctx.getVal(null, cc, rr));
            out.push(rowv);
          }
        } else {
          for (var rr2 = lo; rr2 <= hi; rr2++) {
            var rowv2 = [];
            for (var cc2 = 1; cc2 <= maxC; cc2++) rowv2.push(ctx.getVal(null, cc2, rr2));
            out.push(rowv2);
          }
        }
        return out;
      }
      case 'call': {
        var upName = String(node.name || '').toUpperCase();
        if (upName === 'OFFSET' && node.args[0] && node.args[0].k === 'ref') {
          var baseNode = node.args[0];
          var dr0 = toNum(evalAst(node.args[1] || { k: 'num', v: 0 }, ctx));
          var dc0 = toNum(evalAst(node.args[2] || { k: 'num', v: 0 }, ctx));
          var h0 = node.args[3] ? toNum(evalAst(node.args[3], ctx)) : 1;
          var w0 = node.args[4] ? toNum(evalAst(node.args[4], ctx)) : 1;
          if (isErr(dr0) || isErr(dc0) || isErr(h0) || isErr(w0)) return err('#VALUE', 'OFFSET: number galat');
          if (h0 < 1 || w0 < 1) return err('#REF', 'OFFSET: height/width 1 se kam');
          var outO = [];
          for (var ro = 0; ro < h0; ro++) {
            var rowO = [];
            for (var co = 0; co < w0; co++) rowO.push(ctx.getVal(baseNode.sheet, baseNode.a.c + dc0 + co, baseNode.a.r + dr0 + ro));
            outO.push(rowO);
          }
          return (h0 === 1 && w0 === 1) ? outO[0][0] : outO;
        }
        if (upName === 'ISFORMULA') {
          var nf = node.args[0];
          if (nf && nf.k === 'ref') {
            var rawF = ctx.getRaw ? ctx.getRaw(nf.sheet, nf.a.c, nf.a.r) : null;
            return typeof rawF === 'string' && rawF.charAt(0) === '=';
          }
          if (nf && nf.k === 'range') {
            var rawF2 = ctx.getRaw ? ctx.getRaw(nf.sheet, nf.a.c, nf.a.r) : null;
            return typeof rawF2 === 'string' && rawF2.charAt(0) === '=';
          }
          return false;
        }
        if (upName === 'IFERROR' || upName === 'IFNA') {
          var firstVal;
          try { firstVal = evalAst(node.args[0], ctx); }
          catch (e1) { firstVal = (e1 instanceof XErr) ? e1 : err('#VALUE', String(e1 && e1.message || e1)); }
          var wantNA = (upName === 'IFNA');
          var caught = isErr(firstVal) && (!wantNA || String(firstVal.code).indexOf('#N/A') === 0);
          if (caught) return evalAst(node.args[1], ctx);
          return firstVal;
        }
        var fn = FUNCS[node.name];
        if (!fn && (node.name === 'ROW' || node.name === 'COLUMN' || node.name === 'ROWS' || node.name === 'COLUMNS')) {
          if (node.args.length && node.args[0].k === 'ref') {
            return node.name === 'ROW' ? node.args[0].a.r : node.name === 'COLUMN' ? node.args[0].a.c : 1;
          }
          if (node.args.length && node.args[0].k === 'range') {
            var a0 = node.args[0];
            if (node.name === 'ROWS') return Math.abs(a0.b.r - a0.a.r) + 1;
            if (node.name === 'COLUMNS') return Math.abs(a0.b.c - a0.a.c) + 1;
            return node.name === 'ROW' ? a0.a.r : a0.a.c;
          }
          if (!ctx.cur) return err('#VALUE', node.name + '() yahan nahi chalta');
          return node.name === 'ROW' ? ctx.cur.r : ctx.cur.c;
        }
        if (!fn) throw err('#NAME', 'Aisa function nahi hai: ' + node.name);
        var args = [];
        for (var i = 0; i < node.args.length; i++) args.push(evalAst(node.args[i], ctx));
        return fn(args, ctx);
      }
      case 'bin': {
        if (node.op === '&') return toStr(evalAst(node.l, ctx)) + toStr(evalAst(node.r, ctx));
        var L = evalAst(node.l, ctx), R = evalAst(node.r, ctx);
        if (Array.isArray(L) || Array.isArray(R)) {
          return mapBin(node.op, L, R, ctx);
        }
        if (isErr(L)) return L;
        if (isErr(R)) return R;
        if (['=', '<>', '<', '>', '<=', '>='].indexOf(node.op) >= 0) {
          var cmp = compareVals(L, R);
          var a = cmp.a, b = cmp.b;
          switch (node.op) {
            case '=': return a === b;
            case '<>': return a !== b;
            case '<': return a < b;
            case '>': return a > b;
            case '<=': return a <= b;
            case '>=': return a >= b;
          }
        }
        var x = toNum(L), y = toNum(R);
        if (isErr(x)) return x;
        if (isErr(y)) return y;
        switch (node.op) {
          case '+': return x + y;
          case '-': return x - y;
          case '*': return x * y;
          case '/': return y === 0 ? err('#DIV/0', '0 se divide nahi kar sakte') : x / y;
          case '%': return y === 0 ? err('#DIV/0', '0 se divide nahi kar sakte') : x % y;
          case '^': return Math.pow(x, y);
        }
        return err('#FORMULA', 'Operator samajh nahi aaya');
      }
    }
    return err('#FORMULA', 'Formula samajh nahi aaya');
  }

  // ---------- workbook evaluation ----------
  // sheets: { name: { cells: {ref: {raw}}, rows, cols } }
  function calcSheet(book, sheetName, cache, stack) {
    var sheet = book.sheets[sheetName];
    if (!sheet) return;
    var cells = sheet.cells;
    for (var ref in cells) {
      if (!Object.prototype.hasOwnProperty.call(cells, ref)) continue;
      calcCell(book, sheetName, ref, cache, stack);
    }
  }

  function cellValue(book, sheetName, ref, cache, stack) {
    var key = sheetName + '!' + ref;
    if (cache.has(key)) return cache.get(key);
    var sheet = book.sheets[sheetName];
    var cell = sheet && sheet.cells[ref];
    var out;
    if (!cell || cell.raw === undefined || cell.raw === null || cell.raw === '') {
      out = { v: null, display: '', error: null, kind: 'blank' };
    } else if (typeof cell.raw === 'string' && cell.raw[0] === '=') {
      out = { v: err('#CIRC', 'Formula ghoom raha hai'), display: '#CIRC!', error: 'Formula ek doosre ko ghoom raha hai (circular)', kind: 'error', formula: true };
      cache.set(key, out);
      if (stack.indexOf(key) >= 0) return out;
      stack.push(key);
      try {
        if (cell.raw.indexOf('#REF!') >= 0) throw err('#REF', 'Formula mein delete hui cell ka reference hai');
        var fsrc0 = cell.raw.slice(1);
        // v1.131.6: A1# = anchor ka poora spill range (Excel jaisa)
        if (fsrc0.indexOf('#') >= 0) {
          fsrc0 = fsrc0.replace(/(\$?[A-Za-z]{1,3}\$?[0-9]{1,7})#/g, function (m0, r0) {
            var pr0 = parseRef(String(r0).replace(/\$/g, ''));
            if (!pr0) return m0;
            var ac0 = sheet && sheet.cells[refStr(pr0.c, pr0.r)];
            var sp0 = ac0 && ac0.spill;
            // v1.132.4: spill block hai to E1# error de (Excel jaisa) - warna purana/pehla value chup-chaap aata tha
            if (sp0 && sp0.conflict) return '#REF!';
            if (!sp0 || !sp0.rows || !sp0.cols) return r0;
            return r0 + ':' + refStr(pr0.c + sp0.cols - 1, pr0.r + sp0.rows - 1);
          });
        }
        var fsrcL = fsrc0.indexOf('LET') >= 0 || fsrc0.indexOf('let') >= 0 ? expandLet(fsrc0) : fsrc0;
        var ast = parseCached(applyNames(fsrcL));
        var pos = parseRef(ref);
        var val = evalAst(ast, ctxFor(book, cache, stack, sheetName, pos));
        if (val === null && /^=\s*\$?[A-Za-z]{1,3}\$?\d+\s*$/.test(String(cell.raw))) val = 0;
        // v1.132.6: akela =E1# likhne par poora spill range neeche bhare (Excel jaisa)
        var mHash = /^\s*\$?([A-Za-z]{1,3})\$?([0-9]{1,7})\s*#\s*$/.exec(String(cell.raw).replace(/^=/, ''));
        if (mHash) {
          var aRef = refStr(colToNum(mHash[1]), parseInt(mHash[2], 10));
          var aRes = cache.get(sheetName + '!' + aRef);
          if (aRes && Array.isArray(aRes.v)) val = aRes.v;
        }
        if (isErr(val)) out = { v: val, display: errDisplay(val.code), error: val.msg, kind: 'error', formula: true };
        else out = { v: val, display: null, error: null, kind: typeof val === 'number' ? 'number' : typeof val === 'boolean' ? 'bool' : 'text', formula: true };
      } catch (e) {
        if (e instanceof XErr) out = { v: e, display: errDisplay(e.code), error: e.msg, kind: 'error', formula: true };
        else out = { v: err('#FORMULA', String(e && e.message || e)), display: '#FORMULA!', error: 'Formula mein galti hai', kind: 'error', formula: true };
      }
      stack.pop();
      cache.set(key, out);
      return out;
    } else {
      var raw = cell.raw;
      if (typeof raw === 'string' && /^(TRUE|FALSE)$/i.test(raw.trim())) {
        out = { v: raw.trim().toUpperCase() === 'TRUE', display: null, error: null, kind: 'bool' };
        cache.set(key, out);
        return out;
      }
      if (cell.type === 'text') {
        out = { v: String(raw), display: null, error: null, kind: 'text' };
        cache.set(key, out);
        return out;
      }
      if (cell.type === 'number' || (typeof raw === 'string' && raw.trim() !== '' && !isNaN(Number(raw.replace(/[₹,\s]/g, ''))))) {
        var num = Number(String(raw).replace(/[₹,\s]/g, ''));
        if (!isNaN(num)) out = { v: num, display: null, error: null, kind: 'number' };
        else out = { v: raw, display: null, error: null, kind: 'text' };
      } else {
        out = { v: raw, display: null, error: null, kind: 'text' };
      }
    }
    cache.set(key, out);
    return out;
  }

  function ctxFor(book, cache, stack, ownSheet, curPos) {
    return {
      cur: curPos || null,
      span: function (s1, s2) {
        var order = (book && book.order) || Object.keys(book.sheets || {});
        var i1 = order.indexOf(s1), i2 = order.indexOf(s2);
        if (i1 < 0 || i2 < 0) {
          if (book.sheets[s1] && book.sheets[s2]) return [s1, s2];
          throw err('#REF', 'Sheet nahi mila: ' + (i1 < 0 ? s1 : s2));
        }
        if (i1 > i2) { var t = i1; i1 = i2; i2 = t; }
        return order.slice(i1, i2 + 1);
      },
      getRaw: function (sheetName, c, r) {
        var sn2 = sheetName || ownSheet || book.activeSheet;
        var sh2 = book.sheets[sn2];
        if (!sh2) return null;
        var cl = sh2.cells[refStr(c, r)];
        if (!cl || cl.raw === undefined || cl.raw === null || cl.raw === '') return null;
        return String(cl.raw);
      },
      getVal: function (sheetName, c, r) {
        var sn = sheetName || ownSheet || book.activeSheet;
        var sheet = book.sheets[sn];
        if (!sheet) throw err('#REF', 'Sheet nahi mila: ' + sn);
        var ref = refStr(c, r);
        var res = cellValue(book, sn, ref, cache, stack);
        if (res.kind === 'error') return res.v;
        // v1.131.2: spill anchor ko reference se padho to pehla value (Excel jaisa) -
        // warna SUM(F60:F62) array + bhare cell dono gin leta tha (6 ki jagah 11)
        if (Array.isArray(res.v)) {
          var m0 = res.v.length ? res.v[0] : null;
          var s0 = Array.isArray(m0) ? m0[0] : m0;
          return (s0 === undefined) ? null : s0;
        }
        return res.v;
      }
    };
  }

  function recalc(book) {
    book._fRev = (book._fRev || 0) + 1;   // v1.92.0: dep index cache ko invalid karo
    var cache = new Map();
    var stack = [];
    for (var name in book.sheets) {
      if (!Object.prototype.hasOwnProperty.call(book.sheets, name)) continue;
      var cells = book.sheets[name].cells;
      for (var ref in cells) {
        if (!Object.prototype.hasOwnProperty.call(cells, ref)) continue;
        cellValue(book, name, ref, cache, stack);
      }
    }
    return cache;
  }

  // ---------- v1.92.0: incremental recalc (sirf badle cell aur unke dependents) ----------
  var VOLATILE_FNS = { TODAY: 1, NOW: 1, RAND: 1, RANDBETWEEN: 1, RANDARRAY: 1, OFFSET: 1, INDIRECT: 1 };

  function astDeps(ast, out, vol) {
    if (!ast || typeof ast !== 'object') return out;
    if (ast.k === 'ref' || ast.k === 'range') {
      if (ast.k === 'ref') out.push({ s: ast.sheet || null, r1: ast.a.r, c1: ast.a.c, r2: ast.a.r, c2: ast.a.c });
      else out.push({
        s: ast.sheet || null,
        r1: Math.min(ast.a.r, ast.b.r), c1: Math.min(ast.a.c, ast.b.c),
        r2: Math.max(ast.a.r, ast.b.r), c2: Math.max(ast.a.c, ast.b.c)
      });
      return out;
    }
    if (ast.k === 'call') {
      if (VOLATILE_FNS[String(ast.name || '').toUpperCase()]) vol.v = true;
      for (var i = 0; i < ast.args.length; i++) astDeps(ast.args[i], out, vol);
      return out;
    }
    if (ast.k === 'bin') { astDeps(ast.l, out, vol); astDeps(ast.r, out, vol); return out; }
    var keys = ['a', 'b', 'l', 'r', 'x', 'y', 'arg', 'args'];
    for (var j = 0; j < keys.length; j++) {
      var kid = ast[keys[j]];
      if (!kid) continue;
      if (Object.prototype.toString.call(kid) === '[object Array]') {
        for (var m = 0; m < kid.length; m++) astDeps(kid[m], out, vol);
      } else if (typeof kid === 'object') astDeps(kid, out, vol);
    }
    return out;
  }

  // formula cells ka reverse index: sheet + column -> kaun formula us column ko padhta hai
  function buildDepIndex(book) {
    var byCol = {}, vols = [], formulas = 0;
    for (var name in book.sheets) {
      if (!Object.prototype.hasOwnProperty.call(book.sheets, name)) continue;
      var cells = book.sheets[name].cells;
      for (var ref in cells) {
        if (!Object.prototype.hasOwnProperty.call(cells, ref)) continue;
        var cell = cells[ref];
        if (!cell || typeof cell.raw !== 'string' || cell.raw.charAt(0) !== '=') continue;
        formulas++;
        var ast;
        try { ast = parseCached(cell.raw.slice(1)); } catch (e) { continue; }
        var vol = { v: false };
        var deps = astDeps(ast, [], vol);
        var entry = { s: name, ref: ref, key: name + '!' + ref, deps: deps };
        if (vol.v) vols.push(entry.key);
        for (var d = 0; d < deps.length; d++) {
          var dep = deps[d];
          var target = dep.s || name;
          var bucket = byCol[target] || (byCol[target] = {});
          var c2 = Math.min(dep.c2, dep.c1 + 512);
          for (var cc = dep.c1; cc <= c2; cc++) {
            (bucket[cc] || (bucket[cc] = [])).push(entry);
          }
        }
      }
    }
    return { byCol: byCol, vols: vols, formulas: formulas };
  }

  function depNote(book, oldRaw, newRaw) {
    var a = typeof oldRaw === 'string' && oldRaw.charAt(0) === '=';
    var b = typeof newRaw === 'string' && newRaw.charAt(0) === '=';
    if (a || b) book._fRev = (book._fRev || 0) + 1;
  }

  function depWarm(book) {
    var run = function () {
      try {
        if (!book || !book.sheets) return;
        var rev = book._fRev || 0;
        if (!book._depIdx || book._depIdx.rev !== rev) {
          book._depIdx = buildDepIndex(book);
          book._depIdx.rev = rev;
        }
      } catch (e) { }
    };
    if (typeof requestIdleCallback === 'function') requestIdleCallback(run, { timeout: 2000 });
    else setTimeout(run, 400);
  }

  function recalcFrom(book, prevCache, dirtyCells) {
    var cache = new Map();
    if (prevCache) prevCache.forEach(function (v, k) { cache.set(k, v); });
    var rev = book._fRev || 0;
    if (!book._depIdx || book._depIdx.rev !== rev) {
      book._depIdx = buildDepIndex(book);
      book._depIdx.rev = rev;
    }
    var idx = book._depIdx;
    var dirty = {};       // key -> {s,r,c}
    var queue = [];
    function addDirty(sheet, ref, r, c) {
      var k = sheet + '!' + ref;
      if (dirty[k]) return;
      dirty[k] = { s: sheet, r: r, c: c };
      queue.push(dirty[k]);
    }
    var i, dc;
    for (i = 0; i < dirtyCells.length; i++) {
      dc = dirtyCells[i];
      var pr0 = parseRef(dc.ref);
      if (!pr0) continue;
      addDirty(dc.sheet, dc.ref, pr0.r, pr0.c);
    }
    for (i = 0; i < idx.vols.length; i++) {
      var vk = idx.vols[i];
      var vs = vk.slice(0, vk.lastIndexOf('!')), vr = vk.slice(vk.lastIndexOf('!') + 1);
      var pv = parseRef(vr);
      if (pv) addDirty(vs, vr, pv.r, pv.c);
    }
    // dependents: jo bhi formula is cell ko padhta hai, wo bhi dirty
    var guard = 0;
    while (queue.length && guard++ < 500000) {
      var cur = queue.shift();
      var bucket = idx.byCol[cur.s] && idx.byCol[cur.s][cur.c];
      if (!bucket) continue;
      for (i = 0; i < bucket.length; i++) {
        var f = bucket[i];
        var hit = false;
        for (var d2 = 0; d2 < f.deps.length; d2++) {
          var dp = f.deps[d2];
          if (dp.s && dp.s !== cur.s) continue;
          if (cur.r >= dp.r1 && cur.r <= dp.r2 && cur.c >= dp.c1 && cur.c <= dp.c2) { hit = true; break; }
        }
        if (hit) {
          var pr = parseRef(f.ref);
          if (pr) addDirty(f.s, f.ref, pr.r, pr.c);
        }
      }
    }
    var keys = Object.keys(dirty);
    for (i = 0; i < keys.length; i++) cache.delete(keys[i]);
    var stack = [];
    for (i = 0; i < keys.length; i++) {
      var d3 = dirty[keys[i]];
      try { cellValue(book, d3.s, EngineRef(d3.r, d3.c), cache, stack); } catch (e) { }
    }
    return cache;
  }
  function EngineRef(r, c) { return refStr(c, r); }

  var api = {
    parse: parse, parseCached: parseCached, evalAst: evalAst, recalc: recalc, recalcFrom: recalcFrom, depNote: depNote, depWarm: depWarm, cellValue: cellValue,
    colToNum: colToNum, numToCol: numToCol, refStr: refStr, parseRef: parseRef,
    toNum: toNum, toStr: toStr, fmtGeneral: fmtGeneral, serialToDate: serialToDate, dateSerial: dateSerial,
    parseDateStr: parseDateStr,
    XErr: XErr, isErr: isErr, FUNCS: FUNCS, errDisplay: errDisplay,
    setNames: function (m) { NAMES = m || {}; }, applyNames: applyNames
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Engine = api;
})(typeof window !== 'undefined' ? window : globalThis);

/* ===== icons.js ===== */
/* Sheetzy icons - ek hi inline SVG line-icon set (stroke 1.75, currentColor) */
(function () {
  'use strict';
  var P = {
    bold: '<path d="M7 5h6a4 4 0 0 1 0 8H7z"/><path d="M7 13h7a4 4 0 0 1 0 8H7z"/>',
    italic: '<path d="M14 5h-4"/><path d="M10 19H6"/><path d="M13 5 9 19"/>',
    underline: '<path d="M7 5v6a5 5 0 0 0 10 0V5"/><path d="M6 20h12"/>',
    fontColor: '<path d="M6 17 11 6l5 11"/><path d="M8 13h6"/><rect x="4" y="19.5" width="16" height="2.5" rx="1" fill="currentColor" stroke="none"/>',
    fill: '<path d="M5 13.5 12 6.5l7 7-7 7z"/><path d="M19 15.5c1 1.4 1.6 2.2 1.6 2.9a1.6 1.6 0 0 1-3.2 0c0-.7.6-1.5 1.6-2.9z"/>',
    fontSize: '<path d="M5 17 9.5 7 14 17"/><path d="M6.7 13.4h5.6"/><path d="M16.5 9v8"/><path d="M14.5 11h4"/><path d="M14.5 15h4"/>',
    align: '<path d="M4 6h16"/><path d="M4 10h10"/><path d="M4 14h16"/><path d="M4 18h7"/>',
    border: '<rect x="4" y="4" width="16" height="16" rx="1.5"/><path d="M4 12h16"/><path d="M12 4v16"/>',
    calendar: '<rect x="4" y="5.5" width="16" height="14.5" rx="2"/><path d="M8 3.5v4M16 3.5v4M4 10h16"/>',
    sum: '<path d="M17 6H8l5 6-5 6h9"/>',
    sort: '<path d="M8 4v16"/><path d="M5 7l3-3 3 3"/><path d="M16 20V4"/><path d="M13 17l3 3 3-3"/>',
    filter: '<path d="M4 5h16l-6 7v6l-4 2v-8z"/>',
    find: '<circle cx="11" cy="11" r="6"/><path d="M15.5 15.5 20 20"/>',
    chart: '<path d="M4 20V4"/><path d="M4 20h16"/><rect x="7" y="12" width="3" height="5" rx=".6"/><rect x="12" y="8" width="3" height="9" rx=".6"/><rect x="17" y="14" width="3" height="3" rx=".6"/>',
    line: '<path d="M4 20V4"/><path d="M4 20h16"/><path d="M6 16l4-5 4 3 4-6"/>',
    pie: '<path d="M12 3a9 9 0 1 0 9 9h-9z"/><path d="M14 2.5A8.5 8.5 0 0 1 21.5 10H14z"/>',
    save: '<path d="M12 4v10"/><path d="M8 11l4 4 4-4"/><path d="M5 19h14"/>',
    send: '<path d="M21 4 3 11l7 2.5L12.5 21z"/><path d="M10 13.5 21 4"/>',
    open: '<path d="M3.5 8.5V18a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2V9.5a1.5 1.5 0 0 0-1.5-1.5H12l-2-2.5H5A1.5 1.5 0 0 0 3.5 7z"/>',
    excel: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M9 9l6 6M15 9l-6 6"/>',
    file: '<path d="M6 3.5h7l5 5V20a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4.5a1 1 0 0 1 1-1z"/><path d="M13 3.5V9h5"/>',
    print: '<path d="M7 9V4h10v5"/><rect x="4" y="9" width="16" height="7" rx="2"/><path d="M7 16h10v4H7z"/>',
    photo: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="8.5" cy="10" r="1.5"/><path d="M21 16l-5-5-6 6"/>',
    clear: '<path d="M6 18h13"/><path d="M9 15 5 11l7-7 6 6-6 6z"/><path d="M12 18l3-3"/>',
    copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M15 6.5V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h1.5"/>',
    paste: '<rect x="6" y="5" width="12" height="15" rx="2"/><path d="M9 5V3.8a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1V5"/><path d="M9 11h6M9 15h4"/>',
    cut: '<circle cx="7" cy="18" r="2.4"/><circle cx="17" cy="18" r="2.4"/><path d="M8.6 16.2 17 4M15.4 16.2 7 4"/>',
    edit: '<path d="M4 20h4l10-10-4-4L4 16z"/><path d="M14.5 5.5l4 4"/>',
    trash: '<path d="M4 7h16"/><path d="M9 7V4.5h6V7"/><path d="M6 7l1 12.5a1 1 0 0 0 1 .9h8a1 1 0 0 0 1-.9L18 7"/>',
    colWidth: '<path d="M4 12h16"/><path d="M7 8l-4 4 4 4"/><path d="M17 8l4 4-4 4"/>',
    rowHeight: '<path d="M12 4v16"/><path d="M8 7l4-4 4 4"/><path d="M8 17l4 4 4-4"/>',
    freeze: '<path d="M12 3v18"/><path d="M5 8h14"/><path d="M8.5 12.5 12 9l3.5 3.5"/>',
    sheet: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 10h16M4 15h16M10 4v16M15 4v16"/>',
    help: '<circle cx="12" cy="12" r="8.5"/><path d="M9.6 9.4a2.5 2.5 0 1 1 3.3 2.4c-.6.3-.9.8-.9 1.4v.4"/><circle cx="12" cy="17" r=".9" fill="currentColor" stroke="none"/>',
    tour: '<path d="M3 9l9-4 9 4-9 4z"/><path d="M7 11v4.5c0 1.4 2.2 2.5 5 2.5s5-1.1 5-2.5V11"/>',
    money: '<circle cx="12" cy="12" r="8.5"/><path d="M9 8.5l3 7 3-7"/><path d="M10 13h4"/>',
    book: '<path d="M5 5.5A2.5 2.5 0 0 1 7.5 3H19v15H7.5A2.5 2.5 0 0 0 5 20.5z"/><path d="M5 20.5A2.5 2.5 0 0 1 7.5 18H19v3H7.5"/>',
    list: '<path d="M4.5 7l1.5 1.5L9 5.5"/><path d="M4.5 14l1.5 1.5L9 12.5"/><path d="M12 7h8M12 14h8M12 19h8"/>',
    broom: '<path d="M14 4l6 6"/><path d="M13 9l5 5-4.5 4.5-5-5z"/><path d="M8 14l-3.5 6 6-3.5"/>',
    undo: '<path d="M9 7 4 12l5 5"/><path d="M4 12h9a6 6 0 0 1 0 12"/>',
    redo: '<path d="M15 7l5 5-5 5"/><path d="M20 12h-9a6 6 0 0 0 0 12"/>',
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    close: '<path d="M6 6l12 12M18 6 6 18"/>',
    check: '<path d="M5 12.5 10 17.5 19 7"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    minus: '<path d="M5 12h14"/>',
    sortAsc: '<path d="M12 19V5"/><path d="M7 10l5-5 5 5"/>',
    sortDesc: '<path d="M12 5v14"/><path d="M7 14l5 5 5-5"/>',
    palette: '<path d="M12 3.5a8.5 8.5 0 0 0 0 17c1.4 0 2-.9 2-1.8 0-1.6-1.4-1.7-1.4-2.9 0-.8.7-1.3 1.6-1.3h1.3a4 4 0 0 0 4-4c0-3.9-3.6-7-7.5-7z"/><circle cx="8.5" cy="10" r="1" fill="currentColor" stroke="none"/><circle cx="12" cy="7.5" r="1" fill="currentColor" stroke="none"/><circle cx="15.5" cy="10" r="1" fill="currentColor" stroke="none"/>',
    dots: '<circle cx="6" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="18" cy="12" r="1.4" fill="currentColor" stroke="none"/>'
  };

  window.ICON = function (name, size, cls) {
    var d = P[name] || P.sheet;
    var s = size || 18;
    return '<svg class="ic ' + (cls || '') + '" viewBox="0 0 24 24" width="' + s + '" height="' + s +
      '" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>';
  };
  window.ICON_NAMES = Object.keys(P);
})();

/* ===== core.js ===== */
/* Sheetzy core - grid, state, editing, navigation */
(function () {
  'use strict';
  var LS_KEY = 'sheetzy.v1';
  window.SD_VERSION = '1.148.0';
  window.SD_LOGO_192 = window.SD_LOGO_192 || '';
  window.__SD_ERRORS = [];
  window.addEventListener('error', function (e) { window.__SD_ERRORS.push(String((e && e.message) || e)); });
  window.addEventListener('unhandledrejection', function (e) { window.__SD_ERRORS.push('promise: ' + String(e && e.reason)); });
  var DEFAULT_ROWS = 1000, DEFAULT_COLS = 20;
  var MAX_ROWS = 100000, MAX_COLS = 16384;
  var COL_W = 96, ROW_H = 34;

  var App = window.App = {
    book: null, sel: { r: 1, c: 1, r2: 1, c2: 1 },
    cache: null, editing: false, editorFor: null,
    undoStack: [], redoStack: [],
    tds: [], built: { rows: 0, cols: 0, sheet: '' },
    clip: null, saveTimer: null, hlCells: [], chart: null,
    composing: false
  };

  // ---------- helpers ----------
  function $(s) { return document.querySelector(s); }
  function el(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
  App.$ = $; App.el = el;
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  App.sheet = function () { return App.book.sheets[App.book.activeSheet]; };
  App.cellRef = function (r, c) { return Engine.refStr(c, r); };
  App.getCell = function (r, c, sheetName) {
    var sh = sheetName ? App.book.sheets[sheetName] : App.sheet();
    if (!sh) return null;
    return sh.cells[Engine.refStr(c, r)] || null;
  };
  App.ensureCell = function (r, c) {
    var ref = Engine.refStr(c, r), sh = App.sheet();
    if (!sh.cells[ref]) sh.cells[ref] = { raw: '', style: {} };
    return sh.cells[ref];
  };
  App.styleOf = function (r, c) {
    var cell = App.getCell(r, c);
    return (cell && cell.style) || {};
  };
  App.ensureStyle = function (r, c) {
    var cell = App.ensureCell(r, c);
    if (!cell.style) cell.style = {};
    return cell.style;
  };

  // ---------- book ----------
  App.newBook = function () {
    return {
      v: 1, name: 'Meri Sheet', order: ['Sheet1'], activeSheet: 'Sheet1',
      sheets: { Sheet1: { name: 'Sheet1', rows: DEFAULT_ROWS, cols: DEFAULT_COLS, cells: {}, colW: {}, rowH: {}, freezeRow: false, freezeCol: false, filter: null, hiddenRows: {}, hiddenCols: {}, tabColor: null, protect: false } },
      names: {}, easy: false, tourDone: false
    };
  };

  // ---------- v1.91.0: IndexedDB storage (bade sheet ke liye) ----------
  var IDB_NAME = 'sheetzy_db', IDB_STORE = 'kv';
  var _idb = null, _idbBad = false;
  function idbOpen(cb) {
    if (_idb) { cb(_idb); return; }
    if (_idbBad || typeof indexedDB === 'undefined') { cb(null); return; }
    var req;
    try { req = indexedDB.open(IDB_NAME, 1); } catch (e) { _idbBad = true; cb(null); return; }
    req.onupgradeneeded = function () {
      var db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) db.createObjectStore(IDB_STORE);
    };
    req.onsuccess = function () { _idb = req.result; cb(_idb); };
    req.onerror = function () { _idbBad = true; cb(null); };
  }
  function idbGet(key, cb) {
    idbOpen(function (db) {
      if (!db) return cb(null);
      try {
        var tr = db.transaction(IDB_STORE, 'readonly').objectStore(IDB_STORE).get(key);
        tr.onsuccess = function () { cb(tr.result == null ? null : tr.result); };
        tr.onerror = function () { cb(null); };
      } catch (e) { cb(null); }
    });
  }
  function idbSet(key, val, cb) {
    idbOpen(function (db) {
      if (!db) { if (cb) cb(false); return; }
      try {
        var tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put(val, key);
        tx.oncomplete = function () { if (cb) cb(true); };
        tx.onerror = function () { if (cb) cb(false); };
      } catch (e) { if (cb) cb(false); }
    });
  }
  App.storeInfo = function (cb) {
    idbGet('book', function (v) { cb({ idb: !!_idb, idbBytes: v ? v.length : 0 }); });
  };

  App.applyStored = function (raw) {
    if (!raw) return false;
    try {
      var b = JSON.parse(raw);
      if (!(b && b.sheets && b.order && b.order.length)) return false;
      b.order.forEach(function (n) {
        var sh = b.sheets[n];
        if (!sh) return;
        sh.cells = sh.cells || {}; sh.colW = sh.colW || {}; sh.rowH = sh.rowH || {};
        sh.rows = sh.rows || DEFAULT_ROWS; sh.cols = sh.cols || DEFAULT_COLS;
        for (var k in sh.cells) { if (sh.cells[k] && sh.cells[k].ast) { delete sh.cells[k].ast; delete sh.cells[k].astSrc; } }
      });
      b.order = b.order.filter(function (n, i) { return n && b.sheets[n] && b.order.indexOf(n) === i; });
      if (!b.order.length) { b.order = ['Sheet1']; b.sheets = { Sheet1: { name: 'Sheet1', rows: DEFAULT_ROWS, cols: DEFAULT_COLS, cells: {}, colW: {}, rowH: {} } }; }
      b.hiddenSheets = b.hiddenSheets || {};
      var vis = b.order.filter(function (n) { return !b.hiddenSheets[n]; });
      if (!vis.length) b.hiddenSheets = {};
      App.book = b;
      App._savedRaw = raw;
      if (!b.sheets[b.activeSheet]) b.activeSheet = b.order[0];
      return true;
    } catch (e) { return false; }
  };

  // IDB me book ho to wahan se, warna localStorage se (aur usko IDB me le jao)
  App.loadStored = function (cb) {
    idbGet('book', function (fromIdb) {
      if (fromIdb && App.applyStored(fromIdb)) { cb('idb'); return; }
      var ls = null;
      try { ls = localStorage.getItem(LS_KEY); } catch (e) { ls = null; }
      if (ls && App.applyStored(ls)) {
        idbSet('book', ls);
        cb('migrated');
        return;
      }
      App.book = App.newBook();
      cb('new');
    });
  };

  App.load = function () {
    var raw = null;
    try { raw = localStorage.getItem(LS_KEY); } catch (e) { raw = null; }
    if (raw) {
      try {
        var b = JSON.parse(raw);
        if (b && b.sheets && b.order && b.order.length) {
          // normalise
          b.order.forEach(function (n) {
            var sh = b.sheets[n];
            if (!sh) return;
            sh.cells = sh.cells || {}; sh.colW = sh.colW || {}; sh.rowH = sh.rowH || {};
            sh.rows = sh.rows || DEFAULT_ROWS; sh.cols = sh.cols || DEFAULT_COLS;
            for (var k in sh.cells) { if (sh.cells[k] && sh.cells[k].ast) { delete sh.cells[k].ast; delete sh.cells[k].astSrc; } }
          });
          // ghost sheet (order me hai par sheets me nahi) hata do
          b.order = b.order.filter(function (n, i) { return n && b.sheets[n] && b.order.indexOf(n) === i; });
          if (!b.order.length) { b.order = ['Sheet1']; b.sheets = { Sheet1: { name: 'Sheet1', rows: DEFAULT_ROWS, cols: DEFAULT_COLS, cells: {}, colW: {}, rowH: {} } }; }
          b.hiddenSheets = b.hiddenSheets || {};
          var vis = b.order.filter(function (n) { return !b.hiddenSheets[n]; });
          if (!vis.length) b.hiddenSheets = {};
          App.book = b;
          App._savedRaw = raw;   // 1.80.0: doosre tab ka conflict pata karne ke liye
          if (!b.sheets[b.activeSheet]) b.activeSheet = b.order[0];
          return;
        }
      } catch (e) { /* corrupt -> fresh */ }
    }
    App.book = App.newBook();
  };

  var HIST_KEY = 'sheetzy_history_v1';
  var _hist = null;   // v1.91.0: history IDB me (bade sheet ka backup localStorage me fit nahi hota)
  function histLoad(cb) {
    if (_hist) { cb(_hist); return; }
    idbGet('hist', function (v) {
      if (v) { try { _hist = JSON.parse(v); } catch (e) { _hist = []; } }
      if (!_hist) {
        try { _hist = JSON.parse(localStorage.getItem(HIST_KEY) || '[]'); } catch (e2) { _hist = []; }
        if (_hist.length) idbSet('hist', JSON.stringify(_hist));
      }
      cb(_hist);
    });
  }
  function snapshot() {
    var body = JSON.stringify(App.book);
    histLoad(function (hist) {
      if (hist.length && hist[hist.length - 1].body === body) return;
      hist.push({ ts: Date.now(), body: body });
      while (hist.length > 8) hist.shift();
      idbSet('hist', JSON.stringify(hist), function (ok) {
        if (!ok) { try { localStorage.setItem(HIST_KEY, JSON.stringify(hist)); } catch (e) { } }
        else { try { localStorage.removeItem(HIST_KEY); } catch (e2) { } }
      });
    });
  }
  App.historyList = function () { return _hist || []; };
  App.historyReady = function (cb) { histLoad(function () { cb(); }); };
  App.historyRestore = function (i) {
    var hist = App.historyList();
    if (!hist[i]) return false;
    try { App.book = JSON.parse(hist[i].body); } catch (e) { return false; }
    App._savedRaw = hist[i].body;
    idbSet('book', hist[i].body);
    try { localStorage.setItem(LS_KEY, hist[i].body); } catch (e3) { }
    if (App.cache && App.cache.clear) App.cache.clear();
    App.recalc(); App.paintAll();
    return true;
  };

  App.save = function (immediate) {
    var setState = function (txt) { var s = $('#saveState'); if (s) s.textContent = txt; };
    setState('Save ho raha…');
    if (App.saveTimer) clearTimeout(App.saveTimer);
    var doSave = function () {
      var txt;
      try { txt = JSON.stringify(App.book); } catch (e) { setState('Save nahi hua'); return; }
      idbGet('book', function (stored) {
        // 1.80.0 HIGH1: doosre tab ne isi file ko badal diya ho to chupchap overwrite mat karo
        if (stored && App._savedRaw != null && stored !== App._savedRaw && !App._overwriteOk) {
          setState('Doosre tab me naya version');
          App.saveConflict();
          return;
        }
        var finish = function () {
          App._savedRaw = txt;
          App._overwriteOk = false;
          if (!App._sizeWarned && txt.length > 12000000) {
            App._sizeWarned = true;
            App.toast('Sheet bahut badi ho gayi hai - .szy file save kar lo', 4000);
          }
          try { snapshot(); } catch (e2) { }
          setState('Sahi hai');
        };
        idbSet('book', txt, function (ok) {
          if (ok) {
            // chhoti file ka backup localStorage me bhi (purana browser / IDB band ho to)
            if (txt.length < 1500000) { try { localStorage.setItem(LS_KEY, txt); } catch (e1) { } }
            else { try { localStorage.removeItem(LS_KEY); } catch (e2) { } }
            finish();
            return;
          }
          try { localStorage.setItem(LS_KEY, txt); finish(); }
          catch (e3) { setState('Save nahi hua (jagah full)'); }
        });
      });
    };
    if (immediate) doSave(); else App.saveTimer = setTimeout(doSave, 450);
  };

  // 1.80.0 HIGH1: do tab ek hi file - doosre tab ka kaam bachao
  App.saveConflict = function () {
    if (App._conflictOpen) return;
    App._conflictOpen = true;
    var wrap = App.el('div');
    wrap.appendChild(App.el('p', 'hint', 'Isi file ko doosre tab me bhi khola hua hai aur wahan naya badlaav save ho chuka hai. Yahan save karne se wo badlaav mit jayega.'));
    wrap.appendChild(App.el('p', 'hint', 'Pehle "Naya version kholo" dabao (doosre tab ka kaam bachega), ya "Mera version rakho" se apna badlaav upar likh do.'));
    App.modal({
      title: 'Doosre tab me naya version hai',
      body: wrap,
      buttons: [
        { label: 'Naya version kholo', kind: 'primary', onClick: function () { App._overwriteOk = false; App._conflictOpen = false; App.toast('Naya version khul raha hai…'); setTimeout(function () { location.reload(); }, 200); } },
        { label: 'Mera version rakho', kind: 'ghost', onClick: function () { App._overwriteOk = true; App._conflictOpen = false; App.save(true); App.toast('Aapka version save ho gaya (doosre tab ka badlaav hat gaya)', 4000); } }
      ]
    });
  };

  // ---------- undo ----------
  // 1.79.0: undo ki memory par hard cap. Pehle sirf 100 snapshot rakhte the - badi sheet
  // (120x20) par ye ~15 MB tak ja sakta tha aur phone atak sakta tha. Ab total size bhi
  // dekhte hain (UNDO_BUDGET), isliye kitni bhi badi sheet ho memory cap se zyada nahi jati.
  // Chhoti sheet par pehle jaisa hi 100 step tak undo milta hai, badi par kam steps par
  // sabse purane snapshot nikal jate hain.
  var UNDO_BUDGET = 4 * 1024 * 1024;
  function trimStack(st) {
    var total = 0, i;
    function sizeOf(x) { return x && x.book ? x.book.length : 200; }
    for (i = 0; i < st.length; i++) total += sizeOf(st[i]);
    while (st.length > 1 && (st.length > 100 || total > UNDO_BUDGET)) {
      total -= sizeOf(st.shift());
    }
  }
  // v1.125.0: undo snapshot me photo ka poora data URL nahi jaata (warna har snapshot me
  // MBs copy hote the aur undo depth 100 se ~9 par gir jati thi). Snapshot me sirf photo ka
  // hash jaata hai; asli bytes ek hi jagah (_imgPool) rehte hain.
  var _imgPool = {};
  function imgHash(s) {
    var h1 = 5381, h2 = 52711, n = s.length, i;
    for (i = 0; i < n; i += 7) { var c = s.charCodeAt(i); h1 = (h1 * 33 + c) | 0; h2 = (h2 * 31 + c) | 0; }
    for (i = 3; i < n; i += 97) { h1 = (h1 * 17 + s.charCodeAt(i)) | 0; }
    return 'p' + n + '_' + (h1 >>> 0).toString(36) + (h2 >>> 0).toString(36);
  }
  function bookSnapBody() {
    return JSON.stringify(App.book, function (k, v) {
      if (k === 'src' && typeof v === 'string' && v.length > 200) {
        var h = imgHash(v);
        _imgPool[h] = v;
        return '__IMG__' + h;
      }
      return v;
    });
  }
  function bookSnapParse(body) {
    return JSON.parse(body, function (k, v) {
      if (k === 'src' && typeof v === 'string' && v.slice(0, 7) === '__IMG__') {
        var got = _imgPool[v.slice(7)];
        return got != null ? got : v;
      }
      return v;
    });
  }
  App.imgPoolSize = function () { return Object.keys(_imgPool).length; };
  App.pushUndo = function () {
    var snap = { book: bookSnapBody(), sel: JSON.stringify(App.sel) };
    App.undoStack.push(snap);
    trimStack(App.undoStack);
    App.redoStack = [];
    App.syncUndoBtns();
  };
  // v1.92.0: ek cell ka chhota undo (poora book JSON.stringify karne se bachao - bade sheet par 100ms bachte hain)
  App.pushUndoCell = function (sheetName, ref, prevRaw, prevStyle) {
    App.undoStack.push({
      cell: 1, s: sheetName, ref: ref,
      raw: prevRaw == null ? '' : String(prevRaw),
      style: prevStyle ? JSON.parse(JSON.stringify(prevStyle)) : null,
      tr: tableRngSnap(sheetName),
      sel: JSON.stringify(App.sel)
    });
    trimStack(App.undoStack);
    App.redoStack = [];
    App.syncUndoBtns();
  };
  // v1.133.5: table ka range bhi undo me - nayi row likhne ke baad undo karne par
  // table wapas purane size par aata hai (pehle range badhi hi reh jati thi)
  function tableRngSnap(sheetName) {
    var s0 = App.book && App.book.sheets && App.book.sheets[sheetName];
    var t0 = s0 && s0.tableRng;
    return t0 ? { r1: t0.r1, c1: t0.c1, r2: t0.r2, c2: t0.c2 } : null;
  }
  function applyCellSnap(snap) {
    var sh = App.book.sheets[snap.s];
    if (!sh) return { raw: '', style: null, tr: null };
    var cur = sh.cells[snap.ref];
    var prev = {
      raw: cur && cur.raw != null ? String(cur.raw) : '',
      style: cur && cur.style ? JSON.parse(JSON.stringify(cur.style)) : null
    };
    if (snap.raw === '') {
      if (cur) { delete sh.cells[snap.ref]; }
    } else {
      if (!cur) cur = sh.cells[snap.ref] = { raw: '', style: {} };
      cur.raw = snap.raw;
      delete cur.ast; delete cur.astSrc;
    }
    if (snap.style) {
      if (!sh.cells[snap.ref]) sh.cells[snap.ref] = { raw: '', style: {} };
      sh.cells[snap.ref].style = JSON.parse(JSON.stringify(snap.style));
    }
    if (snap.extra && snap.extra.length) {
      prev.extra = snap.extra.map(function (e) {
        var cur2 = sh.cells[e.ref];
        var cprev = { ref: e.ref, raw: cur2 && cur2.raw != null ? String(cur2.raw) : '', style: cur2 && cur2.style ? JSON.parse(JSON.stringify(cur2.style)) : null };
        if (e.raw === '') { if (cur2) delete sh.cells[e.ref]; }
        else {
          if (!cur2) cur2 = sh.cells[e.ref] = { raw: '', style: {} };
          cur2.raw = e.raw; delete cur2.ast; delete cur2.astSrc;
        }
        if (e.style) {
          if (!sh.cells[e.ref]) sh.cells[e.ref] = { raw: '', style: {} };
          sh.cells[e.ref].style = JSON.parse(JSON.stringify(e.style));
        }
        return cprev;
      });
    }
    if (snap.tr !== undefined) {
      prev.tr = tableRngSnap(snap.s);
      if (snap.tr) sh.tableRng = { r1: snap.tr.r1, c1: snap.tr.c1, r2: snap.tr.r2, c2: snap.tr.c2 };
      else delete sh.tableRng;
    }
    if (snap.sel) { try { App.sel = JSON.parse(snap.sel); } catch (e) { } }
    return prev;
  }

  App.syncUndoBtns = function () {
    var u = $('#undoBtn'), r = $('#redoBtn');
    if (u) u.style.opacity = App.undoStack.length ? 1 : .45;
    if (r) r.style.opacity = App.redoStack.length ? 1 : .45;
  };
  App.undo = function () {
    if (!App.undoStack.length) { App.toast('Peeche jaane ke liye kuch nahi hai'); return; }
    var cur = { book: bookSnapBody(), sel: JSON.stringify(App.sel) };
    App.redoStack.push(cur);
    trimStack(App.redoStack);
    var snap = App.undoStack.pop();
    var bookSnapParsed = snap && snap.book ? bookSnapParse(snap.book) : App.book;
    if (snap && snap.cell) {
      var prev = applyCellSnap(snap);
      App.redoStack.push({ cell: 1, s: snap.s, ref: snap.ref, raw: prev.raw, style: prev.style, tr: prev.tr, extra: prev.extra, sel: JSON.stringify(App.sel) });
      trimStack(App.redoStack);
      App.rebuild();
      App.toast('Peeche aa gaya (undo)');
      return;
    }
    App.book = bookSnapParsed;
    App.sel = JSON.parse(snap.sel);
    App.rebuild();
    App.toast('Peeche aa gaya (undo)');
  };
  App.redo = function () {
    if (!App.redoStack.length) { App.toast('Aage jaane ke liye kuch nahi hai'); return; }
    var cur = { book: bookSnapBody(), sel: JSON.stringify(App.sel) };
    App.undoStack.push(cur);
    trimStack(App.undoStack);
    var snap = App.redoStack.pop();
    var bookSnapParsed = snap && snap.book ? bookSnapParse(snap.book) : App.book;
    if (snap && snap.cell) {
      var prev2 = applyCellSnap(snap);
      App.undoStack.push({ cell: 1, s: snap.s, ref: snap.ref, raw: prev2.raw, style: prev2.style, tr: prev2.tr, extra: prev2.extra, sel: JSON.stringify(App.sel) });
      trimStack(App.undoStack);
      App.rebuild();
      App.toast('Aage aa gaya (redo)');
      return;
    }
    App.book = bookSnapParsed;
    App.sel = JSON.parse(snap.sel);
    App.rebuild();
    App.toast('Aage aa gaya (redo)');
  };

  // ---------- value + display ----------
  App.valueOf = function (r, c) {
    var key = App.book.activeSheet + '!' + Engine.refStr(c, r);
    var res = App.cache.get(key);
    return res || { v: null, display: '', error: null, kind: 'blank' };
  };

  function groupIN(n, dec) {
    try {
      return n.toLocaleString('en-IN', { minimumFractionDigits: dec, maximumFractionDigits: dec });
    } catch (e) { return n.toFixed(dec); }
  }
  function indianComma(n, dec) {
    // 1.77.0: bahut bade ya exponent wale number par comma grouping nahi lagti
    // (pehle 1e21 -> "1e,+21" jaisa kachra dikhta tha; Excel bhi 1E+21 dikhata hai)
    if (!isFinite(n)) return String(n);
    if (Math.abs(n) >= 1e15) return Engine.fmtGeneral(n);
    var neg = n < 0; n = Math.abs(n);
    var parts = n.toFixed(dec).split('.');
    var x = parts[0];
    var last3 = x.slice(-3), rest = x.slice(0, -3);
    if (rest) rest = rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',');
    var out = (rest ? rest + ',' : '') + last3 + (parts[1] ? '.' + parts[1] : '');
    return (neg ? '-' : '') + out;
  }
  App.indianComma = indianComma;

  App.displayText = function (r, c) {
    var cell = App.getCell(r, c), res = App.valueOf(r, c), st = (cell && cell.style) || {};
    if (cell && cell.spill && cell.spill.conflict) return '#SPILL!';
    // #59: Ctrl+` - formula dikhao mode
    var shf = App.sheet();
    if (shf && shf.showFormulas && cell && typeof cell.raw === 'string' && cell.raw.charAt(0) === '=') return cell.raw;
    if (res.kind === 'error') return res.display || res.v && res.v.code || '#ERROR';
    if (res.kind === 'blank' || res.v === null || res.v === undefined) {
      // Excel: khaali cell ka reference formula me 0 dikhata hai
      if (cell && typeof cell.raw === 'string' && cell.raw.charAt(0) === '=') return '0';
      return '';
    }
    if (res.kind === 'bool') return res.v ? 'TRUE' : 'FALSE';
    var fmt = st.fmt || 'general';
    var dfmOv = null;
    if (fmt === 'general' && cell && typeof cell.raw === 'string' && /^=\s*(TODAY|NOW)\s*\(\s*\)\s*$/i.test(cell.raw)) fmt = /NOW/i.test(cell.raw) ? 'time' : 'date';
    // 1.82.0 NEW-b: date cell par bana formula (=A30+1, =EOMONTH(A30,0)) ka result bhi date dikhe
    if (fmt === 'general' && cell && typeof cell.raw === 'string' && cell.raw.charAt(0) === '=' && res.kind === 'number') {
      dfmOv = formulaDateFmt(cell.raw);
      if (dfmOv) fmt = 'date';
    }
    if (res.kind === 'number') {
      var v = res.v;
      var decN = (st.dec === 0 || st.dec) ? Math.max(0, Math.min(4, st.dec)) : null;
      if (fmt === 'currency') {
        var cDec = decN == null ? (Number.isInteger(v) ? 0 : 2) : decN;
        return (v < 0 ? '-₹' : '₹') + groupIN(Math.abs(v), cDec);
      }
      if (fmt === 'percent') return (v * 100).toFixed(decN == null ? 0 : decN) + '%';
      if (fmt === 'decimal') return groupIN(v, decN == null ? 2 : decN);
      if (fmt === 'number') return groupIN(v, decN == null ? (Number.isInteger(v) ? 0 : 2) : decN);
      if (fmt === 'accounting') {
        var aN = decN == null ? 2 : decN;
        var aTxt = '₹' + groupIN(Math.abs(v), aN);
        return v < 0 ? '(' + aTxt + ')' : aTxt;
      }
      if (fmt === 'indian') return indianComma(v, Number.isInteger(v) ? 0 : 2);
      if (fmt === 'date') {
        var dtv = new Date(Date.UTC(1899, 11, 30) + Math.round(v * 86400000));
        if (isNaN(dtv.getTime())) return App.fmtDate(v);
        var dD = ('0' + dtv.getUTCDate()).slice(-2), dM = ('0' + (dtv.getUTCMonth() + 1)).slice(-2), dY = dtv.getUTCFullYear();
        var mons = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        var days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
        var dfm = dfmOv || st.dateFmt || 'dmy';
        if (dfm === 'dmmmy') return dD + '-' + mons[dtv.getUTCMonth()] + '-' + dY;
        if (dfm === 'dmmmyy') return dD + ' ' + mons[dtv.getUTCMonth()] + ' ' + dY;
        if (dfm === 'day') return days[dtv.getUTCDay()] + ', ' + dD + ' ' + mons[dtv.getUTCMonth()] + ' ' + dY;
        return dD + '/' + dM + '/' + dY;
      }
      if (fmt === 'time') return App.fmtTime(v);
      if (fmt === 'fraction') return App.fmtFraction(v);
      if (fmt === 'scientific') return v.toExponential(2).replace('e', 'E').replace('E+', 'E+');
      if (fmt === 'custom' && st.pattern) return App.fmtCustom(v, st.pattern);
      if (st.neg === 'bracket' && v < 0) return '(' + Engine.fmtGeneral(-v) + ')';
      return Engine.fmtGeneral(v);
    }
    if (Array.isArray(res.v)) {
      var ac = cell;
      if (ac && ac.spill && ac.spill.conflict) return '#SPILL!';
      var firstV = res.v.length ? (Array.isArray(res.v[0]) ? res.v[0][0] : res.v[0]) : '';
      if (firstV === null || firstV === undefined) return '';
      if (typeof firstV === 'number') return Engine.fmtGeneral(firstV);
      if (typeof firstV === 'object' && firstV && firstV.code) return String(firstV.code);
      return String(firstV);
    }
    return String(res.v == null ? '' : res.v);
  };
  // 1.82.0 NEW-b: formula jis date cell ko chhuye, uska date format result par lagta hai (Excel jaisa)
  function formulaDateFmt(raw) {
    var clean = String(raw).replace(/"[^"]*"/g, '""').replace(/[A-Za-z0-9_.\u0900-\u097F]+\s*\(/g, '(');
    var refs = clean.match(/\$?[A-Z]{1,3}\$?[0-9]{1,7}/g) || [];
    for (var i = 0; i < refs.length; i++) {
      var pr = Engine.parseRef(refs[i].replace(/\$/g, ''));
      if (!pr) continue;
      var cc = App.getCell(pr.r, pr.c);
      if (cc && cc.style && cc.style.fmt === 'date') return cc.style.dateFmt || 'dmy';
    }
    return null;
  }

  App.fmtTime = function (serial) {
    var mins = Math.round((serial % 1) * 1440);
    if (mins < 0) mins += 1440;
    var hh = Math.floor(mins / 60), mm = mins % 60;
    return (hh < 10 ? '0' : '') + hh + ':' + (mm < 10 ? '0' : '') + mm;
  };

  App.fmtFraction = function (v) {
    var sign = v < 0 ? '-' : '';
    v = Math.abs(v);
    var whole = Math.floor(v), frac = v - whole;
    if (frac < 0.01) return sign + whole;
    var bestP = 0, bestQ = 1, bestErr = 1;
    for (var q = 2; q <= 16; q++) {
      var p = Math.round(frac * q);
      var e = Math.abs(frac - p / q);
      if (e < bestErr - 1e-12) { bestErr = e; bestP = p; bestQ = q; }
    }
    if (bestP === 0) return sign + whole;
    return sign + (whole ? whole + ' ' : '') + bestP + '/' + bestQ;
  };

  App.fmtCustom = function (v, pattern) {
    pattern = String(pattern || '0.00');
    var pct = pattern.indexOf('%') >= 0;
    var num = pct ? v * 100 : v;
    var m = /0(\.(0+))?/.exec(pattern);
    var dec = (m && m[2]) ? m[2].length : 0;
    var body = num.toFixed(dec);
    if (pattern.indexOf(',') >= 0) {
      var parts = body.split('.');
      parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
      body = parts.join('.');
    }
    var prefix = '';
    var pre = /^"([^"]*)"/.exec(pattern);
    if (pre) prefix = pre[1];
    if (pattern.indexOf('₹') >= 0 && prefix.indexOf('₹') < 0) prefix = '₹' + prefix;
    return prefix + body + (pct ? '%' : '');
  };

  App.fmtDate = function (serial) {
    var d = Engine.serialToDate(serial);
    if (isNaN(d.getTime())) return String(serial);
    var dd = String(d.getDate()).padStart(2, '0'), mm = String(d.getMonth() + 1).padStart(2, '0');
    return dd + '/' + mm + '/' + d.getFullYear();
  };

  // ---------- recalc + paint ----------

  // v1.131.0: SPILL - array dene wale formula (SEQUENCE/FILTER/UNIQUE/SORT/SORTBY/TRANSPOSE/
  // TEXTSPLIT/HSTACK/VSTACK/TOCOL/TAKE/DROP/RANDARRAY) apne aap aas-paas ke cell bharte hain,
  // Excel jaisa. Anchor cell par spill info rehti hai; bhare hue cell cell.spillOf rakhte hain.
  App.applySpills = function () {
    if (!App.book || !App.book.sheets || !App.cache || !App.cache.forEach) return;
    var prev = App._spillPrev || null;
    var now = {}, newOnes = [], count = 0;
    App._spillConflict = false;   // v1.132.5: har pass apna conflict flag
    Object.keys(App.book.sheets).forEach(function (sn) {
      var sheet = App.book.sheets[sn];
      if (!sheet || !sheet.cells) return;
      Object.keys(sheet.cells).forEach(function (k) {
        var cc = sheet.cells[k];
        if (cc && cc.spillOf) delete sheet.cells[k];
      });
      var arrs = [];
      App.cache.forEach(function (res, key) {
        if (!res) return;
        if (key.indexOf(sn + '!') !== 0) return;
        // v1.131.4: cache me anchor ka v scalar ho chuka hota hai (spillV me pura array) -
        // sirf res.v dekhne se agle recalc par children dobara nahi bante the (QA FAIL)
        var arr0 = Array.isArray(res.v) ? res.v : (Array.isArray(res.spillV) ? res.spillV : null);
        if (!arr0) return;
        var ref0 = key.slice(sn.length + 1);
        var cell0 = sheet.cells[ref0];
        if (!cell0 || typeof cell0.raw !== 'string' || cell0.raw.charAt(0) !== '=') return;
        arrs.push({ ref: ref0, m: arr0 });
      });
      arrs.forEach(function (a) {
        var pr = Engine.parseRef(a.ref);
        if (!pr) return;
        var anchor = sheet.cells[a.ref];
        if (!anchor) return;
        var mat = a.m.map(function (row) { return Array.isArray(row) ? row : [row]; });
        var h = mat.length, w = 0;
        mat.forEach(function (row) { if (row.length > w) w = row.length; });
        if (!h || !w) { anchor.spill = { rows: 0, cols: 0, conflict: false }; return; }
        var conflict = false, at = null;
        for (var i = 0; i < h && !conflict; i++) {
          for (var j = 0; j < w; j++) {
            if (i === 0 && j === 0) continue;
            var rr0 = pr.r + i, cc0 = pr.c + j;
            if (rr0 > (sheet.rows || 1048576) || cc0 > (sheet.cols || 16384)) { conflict = true; at = Engine.refStr(cc0, rr0); break; }
            var oc = sheet.cells[Engine.refStr(cc0, rr0)];
            if (oc && oc.raw !== '' && oc.raw != null) { conflict = true; at = Engine.refStr(cc0, rr0); break; }
          }
        }
        anchor.spill = { rows: h, cols: w, conflict: conflict, at: at };
        if (conflict) { now[sn + '!' + a.ref] = 'x'; App._spillConflict = true; return; }
        for (var i2 = 0; i2 < h; i2++) {
          for (var j2 = 0; j2 < w; j2++) {
            if (i2 === 0 && j2 === 0) continue;
            var v = mat[i2][j2];
            var ref2 = Engine.refStr(pr.c + j2, pr.r + i2);
            var cell2 = sheet.cells[ref2];
            if (!cell2) cell2 = sheet.cells[ref2] = { raw: '', style: {} };
            var sv;
            if (v === null || v === undefined) sv = '';
            else if (typeof v === 'object' && v && v.code) sv = String(v.code);
            else sv = String(v);
            cell2.raw = sv;
            cell2.spillOf = a.ref;
            if (typeof v === 'number') { delete cell2.type; } else { cell2.type = 'text'; }
            count++;
          }
        }
        var akey = sn + '!' + a.ref;
        var ares = App.cache.get(akey);
        if (ares) {
          ares.spillV = mat;
          var f0 = mat[0][0];
          ares.v = f0;
          ares.display = null;
          if (f0 && typeof f0 === 'object' && f0.code) { ares.kind = 'error'; }
          else if (typeof f0 === 'number') { ares.kind = 'number'; }
          else if (typeof f0 === 'boolean') { ares.kind = 'bool'; }
          else { ares.kind = 'text'; }
        }
        var sig = sn + '!' + a.ref + ':' + h + 'x' + w;
        now[sig] = 'x';
        if (prev && !prev[sig]) newOnes.push(a.ref + ' (' + (h * w) + ' cell)');
      });
    });
    App._spillPrev = now;
    App._spillCount = count;
    var _hadConflict = !!App._spillConflict;
    // spill children pehle pass me nahi the - unko padhne wale formula dobara ginno
    if ((count > 0 || App._spillConflict) && !App._spillSecond) {
      App._spillSecond = true;
      try { App.cache = Engine.recalc(App.book); App.applySpills(); } catch (eSp3) { }
      App._spillSecond = false;
    }
    if (newOnes.length && !App._spillQuiet) {
      App.toast('Spill: ' + newOnes.join(', ') + ' bhare. Rokne ke liye cell par right-click -> "Spill hatao"', 4600);
    }
  };

  App.recalc = function (force) {
    if (App.book.calcMode === 'manual' && !force) { return; }
    if (!App.book.names) App.book.names = {};
    Engine.setNames(App.book.names);
    App.cache = Engine.recalc(App.book);
    App._calcSeq = (App._calcSeq || 0) + 1;   // v1.143.0: cf ke range-wide rules ka cache isse invalid hota hai
    try { App.applySpills(); } catch (eSp) { }
    if (Engine.depWarm) { try { Engine.depWarm(App.book); } catch (e) { } }
    if (window.Tools && Tools.restoreChart) {
      var cp2 = document.getElementById('chartPanel');
      if (cp2 && !cp2.classList.contains('hidden') && App.sheet() && App.sheet().chart) {
        if (App._chartTimer) clearTimeout(App._chartTimer);
        App._chartTimer = setTimeout(function () { try { Tools.restoreChart(); } catch (e) { } }, 400);
      }
    }
  };

  // v1.92.0: ek cell badla to sirf usko aur uske dependents ko dobara ginno
  App.recalcDirty = function (cells) {
    if (!cells || !cells.length) { App.recalc(); return; }
    if (App.book.calcMode === 'manual') return;
    if (!App.cache || !App.cache.size || !Engine.recalcFrom) { App.recalc(); return; }
    try { App.cache = Engine.recalcFrom(App.book, App.cache, cells); }
    catch (e) { App.recalc(); }
    try { App.applySpills(); } catch (eSp2) { }
  };

  App.paintAll = function () {
    var sh = App.sheet();
    if (!sh) return;
    var hasCf = !!(sh.cf && sh.cf.length);
    var cells = sh.cells;
    var frN = sh_freezeRow(), fcN = sh_freezeCol();
    for (var r = 1; r <= App.built.rows; r++) {
      var row = App.tds[r];
      if (!row) continue;
      for (var c = 1; c <= App.built.cols; c++) {
        var td = row[c];
        if (!td) continue;
        // khaali cell par poora format kaam mat karo - bade sheet ka speed isi se aata hai
        if (!hasCf && !cells[Engine.refStr(c, r)] && !(sh && sh.sparklines && sh.sparklines[Engine.refStr(c, r)]) && !(frN && r <= frN) && !(fcN && c <= fcN)) {
          if (td._txt !== '' || td._cls || td._spk) {
            if (td._spk) { td.innerHTML = ''; td._spk = null; td._txt = '__y__'; }
            if (td._txt !== '') { td.textContent = ''; td._txt = ''; }
            if (td._cls) { td.className = ''; td._cls = ''; }
          }
          continue;
        }
        paintCell(r, c, td);
      }
    }
    paintSelection();
  };

  // v1.144.0: rang rule ka custom formula - chhota evaluator (refs, + - * / &, comparison, MOD/ROW/COLUMN/LEN/ABS/INT/IF)
  function cfEval(expr, baseR, baseC, rg) {
    var s = String(expr || '').replace(/^=/, ''), i = 0;
    function ws() { while (i < s.length && /\s/.test(s.charAt(i))) i++; }
    function peek() { ws(); return s.charAt(i); }
    function num(x) { var n = Number(x); return isFinite(n) ? n : 0; }
    function cellAt(col, row) { var res2 = App.valueOf(row, col); return res2 ? (res2.kind === 'blank' ? '' : res2.v) : ''; }
    function parseCmp() {
      var a = parseConcat();
      ws();
      var two = s.substr(i, 2);
      if (two === '<>' || two === '>=' || two === '<=') {
        i += 2;
        var b = parseConcat();
        if (two === '<>') return String(a) !== String(b);
        if (two === '>=') return num(a) >= num(b);
        return num(a) <= num(b);
      }
      var c1 = s.charAt(i);
      if (c1 === '=') { i++; var b2 = parseConcat(); return String(a) === String(b2) || num(a) === num(b2); }
      if (c1 === '>') { i++; return num(a) > num(parseConcat()); }
      if (c1 === '<') { i++; return num(a) < num(parseConcat()); }
      return a;
    }
    function parseConcat() {
      var v = parseExpr();
      while (peek() === '&') { i++; var r2 = parseExpr(); v = String(v == null ? '' : v) + String(r2 == null ? '' : r2); }
      return v;
    }
    function parseExpr() {
      var v = parseTerm();
      while (true) {
        var c2 = peek();
        if (c2 === '+') { i++; v = num(v) + num(parseTerm()); }
        else if (c2 === '-') { i++; v = num(v) - num(parseTerm()); }
        else break;
      }
      return v;
    }
    function parseTerm() {
      var v = parseFactor();
      while (true) {
        var c3 = peek();
        if (c3 === '*') { i++; v = num(v) * num(parseFactor()); }
        else if (c3 === '/') { i++; var d = num(parseFactor()); v = d === 0 ? 0 : num(v) / d; }
        else break;
      }
      return v;
    }
    function parseFactor() {
      var c4 = peek();
      if (c4 === '-') { i++; return -num(parseFactor()); }
      if (c4 === '(') { i++; var v = parseCmp(); if (peek() === ')') i++; return v; }
      if (c4 === '"' || c4 === "'") {
        var q = c4; i++; var out = '';
        while (i < s.length && s.charAt(i) !== q) { out += s.charAt(i); i++; }
        i++; return out;
      }
      var rest = s.slice(i);
      var fm = /^([A-Za-z][A-Za-z0-9.]*)\s*\(/.exec(rest);
      if (fm) {
        var fn = fm[1].toUpperCase();
        i += fm[0].length;
        var args = [];
        if (peek() !== ')') {
          args.push(parseCmp());
          while (peek() === ',') { i++; args.push(parseCmp()); }
        }
        if (peek() === ')') i++;
        if (fn === 'MOD') { var dd = num(args[1]); return dd === 0 ? 0 : num(args[0]) % dd; }
        if (fn === 'ROW') return baseR;
        if (fn === 'COLUMN') return baseC;
        if (fn === 'LEN') return String(args[0] == null ? '' : args[0]).length;
        if (fn === 'ABS') return Math.abs(num(args[0]));
        if (fn === 'INT') return Math.floor(num(args[0]));
        if (fn === 'IF') return args[0] ? args[1] : args[2];
        if (fn === 'ISBLANK') return args[0] === '' || args[0] == null;
        return 0;
      }
      var rm = /^(\$?)([A-Za-z]{1,3})(\$?)([0-9]{1,7})/.exec(rest);
      if (rm) {
        var colN = Engine.colToNum(rm[2]), rowN = parseInt(rm[4], 10);
        var tgtR = rm[3] ? rowN : (baseR + (rowN - rg.r1));
        var tgtC = rm[1] ? colN : (baseC + (colN - rg.c1));
        i += rm[0].length;
        return cellAt(tgtC, tgtR);
      }
      var nm = /^(TRUE|FALSE)/i.exec(rest);
      if (nm) { i += nm[0].length; return nm[1].toUpperCase() === 'TRUE'; }
      var nm2 = /^[0-9]+(\.[0-9]+)?/.exec(rest);
      if (nm2) { i += nm2[0].length; return Number(nm2[0]); }
      i++;
      return 0;
    }
    return parseCmp();
  }
  App.cfEval = cfEval;
  App.cfFor = function (r, c, res) {
    var sh = App.sheet();
    var rules = sh && sh.cf;
    if (!rules || !rules.length) return null;
    for (var i = 0; i < rules.length; i++) {
      var ru = rules[i], g = ru.range;
      if (r < g.r1 || r > g.r2 || c < g.c1 || c > g.c2) continue;
      var v = res.kind === 'number' ? res.v : App.displayText(r, c);
      var txt = App.displayText(r, c);
      var t = ru.val;
      var num = typeof v === 'number' ? v : Number(String(v).replace(/[₹,%\s]/g, ''));
      var tnum = Number(String(t).replace(/[₹,%\s]/g, ''));
      var hit = false;
      if (ru.op === 'lt') hit = !isNaN(num) && !isNaN(tnum) && num < tnum;
      else if (ru.op === 'gt') hit = !isNaN(num) && !isNaN(tnum) && num > tnum;
      else if (ru.op === 'eq') hit = String(v).toLowerCase() === String(t).toLowerCase();
      else if (ru.op === 'contains') hit = String(v).toLowerCase().indexOf(String(t).toLowerCase()) >= 0;
      else if (ru.op === 'empty') hit = res.kind === 'blank';
      else if (ru.op === 'topn' || ru.op === 'bottomn') {
        // v1.143.0: range ke sabse bade / sabse chhote N
        if (ru._sig !== App._calcSeq) {
          var nums = [];
          for (var rr2 = g.r1; rr2 <= g.r2; rr2++) {
            for (var cc2 = g.c1; cc2 <= g.c2; cc2++) {
              var rv2 = App.valueOf(rr2, cc2);
              if (rv2 && rv2.kind === 'number') nums.push(rv2.v);
            }
          }
          nums.sort(function (a, b) { return ru.op === 'topn' ? b - a : a - b; });
          var nN = Math.max(1, Math.min(nums.length, parseInt(t, 10) || 3));
          ru._limit = nums.length ? nums[nN - 1] : null;
          ru._sig = App._calcSeq;
        }
        hit = ru._limit != null && res.kind === 'number' && (ru.op === 'topn' ? res.v >= ru._limit : res.v <= ru._limit);
      }
      else if (ru.op === 'formula') {
        // v1.144.0: custom formula - range ke pehle cell ke hisaab se shift hota hai
        try { hit = !!cfEval(ru.val, r, c, g); } catch (eF) { hit = false; }
      }
      else if (ru.op === 'dup' || ru.op === 'uniq') {
        // v1.143.0: duplicate / unique values
        if (ru._sig !== App._calcSeq) {
          var counts = {};
          for (var rr3 = g.r1; rr3 <= g.r2; rr3++) {
            for (var cc3 = g.c1; cc3 <= g.c2; cc3++) {
              var dt3 = App.displayText(rr3, cc3);
              var kk3 = String(dt3 == null ? '' : dt3).trim().toLowerCase();
              if (kk3 === '') continue;
              counts[kk3] = (counts[kk3] || 0) + 1;
            }
          }
          ru._counts = counts;
          ru._sig = App._calcSeq;
        }
        var myK = String(txt == null ? '' : txt).trim().toLowerCase();
        if (myK !== '' && ru._counts) hit = ru.op === 'dup' ? ru._counts[myK] > 1 : ru._counts[myK] === 1;
      }
      if (hit) return ru;
    }
    return null;
  };

  function paintCell(r, c, td) {
    if (!td) return;
    if (!td) return;
    var cell = App.getCell(r, c), res = App.valueOf(r, c), st = (cell && cell.style) || {};
    var cf = App.cfFor(r, c, res);
    var txt = App.displayText(r, c);
    var _shS = App.sheet();
    var spk = (_shS && _shS.sparklines) ? _shS.sparklines[Engine.refStr(c, r)] : null;
    if (spk) {
      var sv = [];
      var sr = String(spk.range).split(':');
      var q1 = Engine.parseRef(sr[0]), q2 = Engine.parseRef(sr[1] || sr[0]);
      if (q1 && q2) {
        for (var rr = Math.min(q1.r, q2.r); rr <= Math.max(q1.r, q2.r); rr++) {
          for (var cc = Math.min(q1.c, q2.c); cc <= Math.max(q1.c, q2.c); cc++) {
            var rv = App.valueOf(rr, cc);
            if (rv && rv.kind === 'number') sv.push(rv.v);
          }
        }
      }
      var svgHtml = App.sparkSvg(sv, spk.type);
      if (td._spk !== svgHtml) { td.innerHTML = svgHtml; td._spk = svgHtml; td._txt = ''; }
      var ariaS = Engine.refStr(c, r) + ', sparkline';
      if (td._aria !== ariaS) { td.setAttribute('aria-label', ariaS); td._aria = ariaS; }
    } else {
      if (td._spk) { td._spk = null; td._txt = '__x__'; }
      if (td._txt !== txt) { td.textContent = txt; td._txt = txt; }
    }
    var ttl = (cell && cell.note) ? String(cell.note) : (cell && cell.link ? String(cell.link) : '');
    if (td._ttl !== ttl) { if (ttl) td.setAttribute('title', ttl); else td.removeAttribute('title'); td._ttl = ttl; }
    // v1.135.0: sparkline wale cell ka label "khaali" nahi bole - blind user ko "sparkline" sunayi de
    var ariaLbl = spk ? (Engine.refStr(c, r) + ', sparkline') : (Engine.refStr(c, r) + (txt ? ', ' + txt : ', khaali'));
    if (td._aria !== ariaLbl) { td.setAttribute('aria-label', ariaLbl); td._aria = ariaLbl; }
    var cls = 'cell';
    if (res.kind === 'number') cls += ' num';
    else if (res.kind === 'bool') cls += ' bool';
    else if (res.kind === 'error') cls += ' err';
    if (st.wrap) cls += ' wrap';
    if (st.b) cls += ' b';
    if (st.i) cls += ' i';
    if (st.u) cls += ' u';
    if (st.st) cls += ' st';
    if (App.sheet().tableStyle && (r % 2 === 0)) cls += ' stripe';
    if (cell && cell.link) cls += ' link';
    if (cell && cell.note) cls += ' note';
    var frN = sh_freezeRow(), fcN = sh_freezeCol();
    var topOff = 0, leftOff = 0;
    if (frN && r <= frN) {
      cls += ' frozen-row';
      topOff = 26;
      for (var fr = 1; fr < r; fr++) topOff += (App.sheet().rowH[fr] || 34);
    }
    if (fcN && c <= fcN) {
      cls += ' frozen-col';
      leftOff = 42;
      for (var fcx = 1; fcx < c; fcx++) leftOff += (App.sheet().colW[fcx] || 96);
    }
    // v1.118.2: column page break ki dashed line (paint class reset kar deta tha)
    var shCB = App.sheet();
    if (shCB && shCB.colBreaks && shCB.colBreaks.indexOf(c + 1) >= 0 && cls.indexOf('pb-breakcol') < 0) cls += ' pb-breakcol';
    if (td._ftop !== topOff) { td.style.top = topOff ? topOff + 'px' : ''; td._ftop = topOff; }
    if (td._fleft !== leftOff) { td.style.left = leftOff ? leftOff + 'px' : ''; td._fleft = leftOff; }
    if (td._cls !== cls) { td.className = cls.trim(); td._cls = cls; }
    var bg = (cf && cf.bg) || st.bg || '', fc = (cf && cf.fc) || st.fc || '', fs = st.fs || '', al = st.al || '', bd = st.bd || '';
    var cellRes = App.cache ? App.cache.get(App.book.activeSheet + '!' + Engine.refStr(c, r)) : null;
    var negRed = st.neg === 'red' && cellRes && cellRes.kind === 'number' && cellRes.v < 0;
    if (negRed) fc = '#dc2626';
    var ff = st.ff || '', ind = st.indent || 0, rot = st.rot || 0;
    if (td._bg !== bg) { td.style.backgroundColor = bg || ''; td._bg = bg; }
    // data bars (value ke hisaab se rang ki patti)
    var dbImg = '';
    var dbars = App.sheet().databars;
    if (dbars && dbars.length && res.kind === 'number') {
      for (var dbi = 0; dbi < dbars.length; dbi++) {
        var dbr = dbars[dbi], dg = dbr.range;
        if (r < dg.r1 || r > dg.r2 || c < dg.c1 || c > dg.c2) continue;
        if (dbr._max === undefined) {
          var mx = 0;
          for (var dr = dg.r1; dr <= dg.r2; dr++) for (var dc = dg.c1; dc <= dg.c2; dc++) {
            var dv = App.valueOf(dr, dc);
            if (dv.kind === 'number' && Math.abs(dv.v) > mx) mx = Math.abs(dv.v);
          }
          dbr._max = mx || 1;
        }
        var pct = Math.max(2, Math.min(100, Math.round(Math.abs(res.v) / dbr._max * 100)));
        if (dbr.type === 'icons') {
          if (dbr._lo === undefined) {
            var lo2 = null, hi2 = null;
            for (var ir = dg.r1; ir <= dg.r2; ir++) for (var ic2 = dg.c1; ic2 <= dg.c2; ic2++) {
              var iv = App.valueOf(ir, ic2);
              if (iv.kind === 'number') { if (lo2 === null || iv.v < lo2) lo2 = iv.v; if (hi2 === null || iv.v > hi2) hi2 = iv.v; }
            }
            dbr._lo = lo2 === null ? 0 : lo2; dbr._hi = hi2 === null ? 1 : hi2;
          }
          var frac = (dbr._hi === dbr._lo) ? 0.5 : Math.max(0, Math.min(1, (res.v - dbr._lo) / (dbr._hi - dbr._lo)));
          var shp = dbr.shape || 'tri';
          var col2 = frac >= 0.66 ? '#16a34a' : (frac >= 0.33 ? '#d97706' : '#dc2626');
          var glyph = shp === 'circle' ? "<circle cx='6' cy='6' r='5' fill='" + col2 + "'/>" : (shp === 'arrow' ? (frac >= 0.66 ? "<path d='M6 1 L11 10 L1 10 Z' fill='" + col2 + "'/>" : (frac >= 0.33 ? "<rect x='2' y='5' width='8' height='3' fill='" + col2 + "'/>" : "<path d='M6 11 L1 2 L11 2 Z' fill='" + col2 + "'/>")) : (frac >= 0.66 ? "<path d='M6 1 L11 10 L1 10 Z' fill='" + col2 + "'/>" : (frac >= 0.33 ? "<rect x='2' y='4' width='8' height='4' fill='" + col2 + "'/>" : "<path d='M6 11 L1 2 L11 2 Z' fill='" + col2 + "'/>")));
          var svg = "<svg xmlns='http://www.w3.org/2000/svg' width='12' height='12'>" + glyph + "</svg>";
          var enc = encodeURIComponent(svg).replace(/'/g, '%27').replace(/"/g, '%22');
          var bgUrl = 'url("data:image/svg+xml;charset=utf-8,' + enc + '")';
          try { td.style.setProperty('background-image', bgUrl); } catch (e3) { }
          td.style.backgroundImage = bgUrl;
          td.style.backgroundRepeat = 'no-repeat';
          td.style.backgroundPosition = '4px center';
          td.style.backgroundSize = '10px 10px';
          td.style.paddingLeft = '17px';
          break;
        }
        if (dbr.type === 'scale') {
          var lo = dbr._min === undefined ? 0 : dbr._min;
          var hi = dbr._max || 1;
          var f2 = hi === lo ? 0.5 : Math.max(0, Math.min(1, (Math.abs(res.v) - lo) / (hi - lo)));
          var rr = Math.round(232 + (18 - 232) * f2), gg = Math.round(240 + (67 - 240) * f2), bb = Math.round(238 + (61 - 238) * f2);
          dbImg = '';
          td.style.backgroundColor = 'rgb(' + rr + ',' + gg + ',' + bb + ')';
          td._bg = 'rgb(' + rr + ',' + gg + ',' + bb + ')';
          break;
        }
        dbImg = 'linear-gradient(to right, ' + (dbr.color || 'rgba(18,67,61,0.28)') + ' ' + pct + '%, transparent ' + pct + '%)';
        break;
      }
    }
    if (td._db !== dbImg) { td.style.backgroundImage = dbImg; td._db = dbImg; }
    if (td._fc !== fc) { td.style.color = fc || ''; td._fc = fc; }
    if (td._fs !== fs) { td.style.fontSize = fs ? fs + 'px' : ''; td._fs = fs; }
    if (td._al !== al) { td.style.textAlign = al || ''; td._al = al; }
    var va = st.va || '';
    if (td._va !== va) { td.style.verticalAlign = va || ''; td._va = va; }
    if (td._bd !== bd) {
      if (st.bdS) {
        var bCol = st.bdc || '#0f766e';
        var bW = bd === 'medium' ? '2px' : '1px';
        var bSt = bd === 'dashed' ? 'dashed' : (bd === 'dotted' ? 'dotted' : (bd === 'double' ? 'double' : 'solid'));
        var line = bW + ' ' + bSt + ' ' + bCol;
        var sides = st.bdS;
        if (sides === 'top' || sides === 'outline') td.style.borderTop = line;
        if (sides === 'left' || sides === 'outline') td.style.borderLeft = line;
        if (sides === 'bottom' || sides === 'outline') td.style.borderBottom = line;
        if (sides === 'right' || sides === 'outline') td.style.borderRight = line;
        if (sides === 'topbottom') { td.style.borderTop = line; td.style.borderBottom = line; }
        if (sides === 'leftright') { td.style.borderLeft = line; td.style.borderRight = line; }
      }
      else if (bd === 'all') td.style.border = '1px solid ' + (st.bdc || '#0f766e');
      else if (bd === 'medium') td.style.border = '2px solid ' + (st.bdc || '#0f766e');
      else if (bd === 'dashed') td.style.border = '1px dashed ' + (st.bdc || '#0f766e');
      else if (bd === 'dotted') td.style.border = '1px dotted ' + (st.bdc || '#0f766e');
      else if (bd === 'double') td.style.border = '3px double ' + (st.bdc || '#0f766e');
      else td.style.border = '';
      td._bd = bd;
    }
    if (td._ff !== ff) { td.style.fontFamily = ff || ''; td._ff = ff; }
    if (td._ind !== ind) { td.style.paddingLeft = ind ? (6 + ind * 8) + 'px' : ''; td._ind = ind; }
    if (td._rot !== rot) {
      if (rot) {
        td.style.transform = 'rotate(' + rot + 'deg)';
        td.style.transformOrigin = 'center';
        td.style.whiteSpace = 'nowrap';
      } else { td.style.transform = ''; }
      td._rot = rot;
    }
  }
  function sh_freezeRow() { var s = App.sheet(); if (!s) return 0; return s.freezeRowN || (s.freezeRow ? 1 : 0); }
  function sh_freezeCol() { var s = App.sheet(); if (!s) return 0; return s.freezeColN || (s.freezeCol ? 1 : 0); }

  // ---------- selection ----------
  App.range = function () {
    var s = App.sel;
    return {
      r1: Math.min(s.r, s.r2), r2: Math.max(s.r, s.r2),
      c1: Math.min(s.c, s.c2), c2: Math.max(s.c, s.c2)
    };
  };
  // #3: Ctrl+click se kai alag-alag range
  App.sels = [];
  App.ranges = function () {
    var out = [App.range()];
    (App.sels || []).forEach(function (x) { out.push(x); });
    return out;
  };
  App.setSel = function (r, c, r2, c2, keepScroll, keepSels) {
    if (!keepSels && App.sels && App.sels.length) App.sels = [];
    var _cells = (Math.abs((r2 || r) - r) + 1) * (Math.abs((c2 || c) - c) + 1);
    if (_cells > 4000 && !App._bigSelWarned) {
      App._bigSelWarned = true;
      App.toast('Bada range chuna (' + _cells + ' cell) - highlight halka rahega, kaam phir bhi hoga', 2600);
    }
    var sh = App.sheet();
    var hit = App.mergeAt(r, c);
    if (hit && r2 == null && c2 == null) { r = hit.r; c = hit.c; }
    App.sel = {
      r: clamp(r, 1, sh.rows), c: clamp(c, 1, sh.cols),
      r2: clamp(r2 == null ? r : r2, 1, sh.rows), c2: clamp(c2 == null ? c : c2, 1, sh.cols)
    };
    paintSelection();
    updateNameBox();
    syncFormula();
    updateQuickTotal();
    announceSel();
    if (!keepScroll) App.ensureVisible(App.sel.r, App.sel.c);
  };

  // #362: screen reader ko selection batao
  function announceSel() {
    var el = document.getElementById('srLive');
    if (!el) return;
    var a = App.sel;
    if (!a) { el.textContent = ''; return; }
    var ref = Engine.refStr(a.c, a.r) + (a.r2 !== a.r || a.c2 !== a.c ? ':' + Engine.refStr(a.c2, a.r2) : '');
    var txt = App.displayText(a.r, a.c);
    el.textContent = 'Chuna: ' + ref + (txt ? ', value ' + txt : ', khaali');
  }
  App.announceSel = announceSel;

  // #212: status bar par quick total (SUM / AUSAT / GINTI)
  function updateQuickTotal() {
    var el = document.getElementById('quickTotal');
    if (!el) return;
    var a = App.sel;
    if (!a) { el.textContent = ''; return; }
    var cells = (a.r2 - a.r + 1) * (a.c2 - a.c + 1);
    if (cells > 20000) { el.textContent = ''; return; }
    var sum = 0, num = 0, cnt = 0;
    for (var r = a.r; r <= a.r2; r++) {
      for (var c = a.c; c <= a.c2; c++) {
        var res = App.valueOf(r, c);
        if (!res) continue;
        if (res.kind === 'number' && typeof res.v === 'number') { sum += res.v; num++; cnt++; }
        else if (res.kind === 'bool') cnt++;
        else if (res.kind === 'string' && String(res.v).length) cnt++;
      }
    }
    if (!num && !cnt) { el.textContent = ''; return; }
    var f = function (n) { return Engine.fmtGeneral(Math.round(n * 10000) / 10000); };
    el.textContent = (cells > 1 ? 'Jod ' + f(sum) + '  •  Ausat ' + (num ? f(sum / num) : '0') + '  •  Ginti ' + cnt : '');
  }
  App.updateQuickTotal = updateQuickTotal;

  function paintSelection() {
    var i, prev = App.hlCells;
    for (i = 0; i < prev.length; i++) {
      var t = cellTd(prev[i][0], prev[i][1]);
      if (t) { t.classList.remove('sel', 'inrange', 'active'); }
    }
    App.hlCells = [];
    var rg = App.range(), s = App.sel, sh = App.sheet();
    var total = (rg.r2 - rg.r1 + 1) * (rg.c2 - rg.c1 + 1);
    if (total > 4000) { rg = { r1: s.r, r2: s.r, c1: s.c, c2: s.c }; }
    // #3: extra ranges bhi highlight karo
    (App.sels || []).forEach(function (xr) {
      for (var xr2 = xr.r1; xr2 <= xr.r2; xr2++) {
        var xrow = App.tds[xr2]; if (!xrow) continue;
        for (var xc = xr.c1; xc <= xr.c2; xc++) {
          var xtd = xrow[xc]; if (!xtd) continue;
          xtd.classList.add('inrange');
          App.hlCells.push([xr2, xc]);
        }
      }
    });
    for (var r = rg.r1; r <= rg.r2; r++) {
      var row = App.tds[r]; if (!row) continue;
      for (var c = rg.c1; c <= rg.c2; c++) {
        var td = row[c]; if (!td) continue;
        if (r === s.r && c === s.c) {
          td.classList.add('active');
          if (!td.querySelector('.fill-handle')) {
            var h = document.createElement('span');
            h.className = 'fill-handle';
            h.title = 'Kheencho - copy ya series banao';
            td.appendChild(h);
          }
        }
        else if (total === 1) td.classList.add('sel');
        else td.classList.add('inrange');
        App.hlCells.push([r, c]);
      }
    }
    // highlight headers of active column/row
    var heads = document.querySelectorAll('#gridHead th.colhead');
    for (i = 0; i < heads.length; i++) heads[i].classList.toggle('hl', (i + 1) === s.c);
    var rn = document.querySelectorAll('#gridBody th.rownum');
    for (i = 0; i < rn.length; i++) rn[i].classList.toggle('hl', (i + 1) === s.r);
  }

  function cellTd(r, c) {
    var row = App.tds[r];
    return row ? row[c] : null;
  }
  App.cellTd = cellTd;

  function updateNameBox() {
    var s = App.sel, a = Engine.refStr(s.c, s.r);
    var b = Engine.refStr(s.c2, s.r2);
    $('#nameBox').textContent = (a === b) ? a : a + ':' + b;
  }

  function syncFormula() {
    var inp = $('#formulaInput');
    if (!inp) return;
    var cell = App.getCell(App.sel.r, App.sel.c);
    inp.value = cell ? (cell.raw == null ? '' : String(cell.raw)) : '';
  }
  App.syncFormula = syncFormula;

  App.ensureVisible = function (r, c) {
    var sc = $('#scroller'), td = cellTd(r, c);
    if (!sc || !td) return;
    var headH = 26, rowNumW = 42;
    var tr = td.parentNode;
    var top = tr.offsetTop, h = tr.offsetHeight;
    var left = td.offsetLeft, w = td.offsetWidth;
    if (top - headH < sc.scrollTop) sc.scrollTop = Math.max(0, top - headH - 2);
    else if (top + h > sc.scrollTop + sc.clientHeight) sc.scrollTop = top + h - sc.clientHeight + 4;
    if (left - rowNumW < sc.scrollLeft) sc.scrollLeft = Math.max(0, left - rowNumW - 2);
    else if (left + w > sc.scrollLeft + sc.clientWidth) sc.scrollLeft = left + w - sc.clientWidth + 4;
  };

  // ---------- grid build ----------
  App.rebuild = function () {
    App.recalc();
    buildGrid();
    if (window.Tools && window.Tools.renderImages) { try { window.Tools.renderImages(); } catch (e) { } }
    renderSheetTabs();
    App.save();
    App.syncUndoBtns();
    App.applyEasy();
    if (window.Tools && window.Tools.applyFilter) { try { window.Tools.applyFilter(); } catch (e) { } }
  };
  App.repaint = function () {
    App.recalc();
    App.paintAll();
    if (window.Tools && window.Tools.applyFilter) { try { window.Tools.applyFilter(); } catch (e) { } }
    App.save();
  };

  // ---------- virtual grid: sirf dikhne wali row DOM me (bade sheet ka speed) ----------
  var VIRT_MIN_ROWS = 200;   // is se chhote sheet poore render hote hain
  var VIRT_BUFFER = 6;

  function virtEnabled() {
    var sh = App.sheet();
    return !!(sh && sh.rows > VIRT_MIN_ROWS);
  }

  function rowsHtml(sh, from, to, cols) {
    var out = [];
    for (var r = from; r <= to; r++) {
      if (sh.hiddenRows[r]) continue;
      var rh = sh.rowH[r] || ROW_H;
      var grpIdx = -1;
      (sh.groups || []).forEach(function (g, gi) { if (g.r1 === r) grpIdx = gi; });
      var rnInner = (grpIdx >= 0) ? '<button class="grp-btn" data-g="' + grpIdx + '" title="Group kholo / band karo" aria-label="Group toggle">' + ((sh.groups[grpIdx].collapsed) ? '+' : '\u2212') + '</button>' + r : String(r);
      // v1.118.0: page break (row ke pehle) - pichhli row ke neeche dashed line
      var pbHere = (sh.rowBreaks || []).indexOf(r + 1) >= 0;
      var parts = ['<tr data-r="' + r + '" role="row"' + (pbHere ? ' class="pb-break"' : '') + ' style="height:' + rh + 'px">', '<th class="rownum" data-r="' + r + '" scope="row">' + rnInner + '</th>'];
      var cbSet = sh.colBreaks || [];
      for (var c2 = 1; c2 <= cols; c2++) {
        if (sh.hiddenCols[c2]) continue;
        parts.push('<td data-r="' + r + '" data-c="' + c2 + '" role="gridcell"' + (cbSet.indexOf(c2 + 1) >= 0 ? ' class="pb-breakcol"' : '') + '></td>');
      }
      parts.push('</tr>');
      out.push(parts.join(''));
    }
    return out;
  }

  function visibleWindow(sh) {
    var sc = document.getElementById('scroller');
    var top = sc ? sc.scrollTop : 0;
    var h = sc ? sc.clientHeight : 600;
    var acc = 0, first = 1, last = sh.rows;
    for (var r = 1; r <= sh.rows; r++) {
      if (sh.hiddenRows[r]) continue;
      acc += (sh.rowH[r] || ROW_H);
      if (acc > top) { first = r; break; }
    }
    var acc2 = 0;
    for (var r2 = first; r2 <= sh.rows; r2++) {
      if (sh.hiddenRows[r2]) continue;
      acc2 += (sh.rowH[r2] || ROW_H);
      if (acc2 > h) { last = r2; break; }
    }
    return { first: first, last: last };
  }

  // v1.110.0: freeze wali rows ke liye alag thead (tbody me sticky td row ke andar hi
  // ruk jata hai, isliye scroll par gayab ho jata tha)
  function frozenHeadEl() {
    var t = document.getElementById('grid');
    if (!t) return null;
    var fh = document.getElementById('frozenHead');
    if (!fh) {
      fh = document.createElement('thead');
      fh.id = 'frozenHead';
      var gh = document.getElementById('gridHead');
      if (gh && gh.parentNode === t) t.insertBefore(fh, gh.nextSibling);
      else t.insertBefore(fh, t.firstChild);
    }
    return fh;
  }
  function renderFrozenRows(sh, cols) {
    var fh = frozenHeadEl();
    if (!fh) return 0;
    var n = Math.min(sh.rows, (typeof sh_freezeRow === 'function' ? sh_freezeRow() : (sh.freezeRowN || (sh.freezeRow ? 1 : 0))));
    if (!n) { fh.innerHTML = ''; return 0; }
    fh.innerHTML = rowsHtml(sh, 1, n, cols).join('');
    var trs = fh.rows;
    // v1.110.2: row-number cell bhi apni jagah sticky (warna thead th top:0 par chadh jata hai)
    // v1.117.0: poora thead sticky hai (CSS), isliye har row ka top offset nahi chahiye
    for (var k = 0; k < trs.length; k++) {
      var thn = trs[k].querySelector('th.rownum');
      if (thn) {
        thn.style.position = 'sticky';
        thn.style.top = 'auto';
        thn.style.left = '0';
        thn.style.zIndex = '19';
        thn.style.background = '#eef4f3';
      }
    }
    for (var i = 0; i < trs.length; i++) {
      var rno = +(trs[i].getAttribute('data-r') || 0);
      if (!rno) continue;
      var row = [];
      for (var j = 0; j < trs[i].cells.length; j++) {
        var dc = trs[i].cells[j].getAttribute('data-c');
        if (dc) row[+dc] = trs[i].cells[j];
      }
      App.tds[rno] = row;
    }
    return n;
  }

  function renderWindow() {
    var sh = App.sheet();
    if (!sh) return;
    var body = $('#gridBody');
    var cols = sh.cols;
    var win = visibleWindow(sh);
    // v1.109.0: freeze wali row hamesha render rahe (scroll par gayab na ho)
    var frzN = Math.min(sh.rows, (typeof sh_freezeRow === 'function' ? sh_freezeRow() : (sh.freezeRowN || (sh.freezeRow ? 1 : 0))));
    var from = Math.max(1 + frzN, win.first - VIRT_BUFFER);
    var to = Math.min(sh.rows, win.last + VIRT_BUFFER);
    var html = [];
    var above = 0, below = 0;
    for (var r = 1 + frzN; r < from; r++) if (!sh.hiddenRows[r]) above += (sh.rowH[r] || ROW_H);
    for (var r3 = to + 1; r3 <= sh.rows; r3++) if (!sh.hiddenRows[r3]) below += (sh.rowH[r3] || ROW_H);
    if (above) html.push('<tr class="virt-spacer" aria-hidden="true" style="height:' + above + 'px"><td style="padding:0;border:0;height:' + above + 'px"></td></tr>');
    html = html.concat(rowsHtml(sh, from, to, cols));
    if (below) html.push('<tr class="virt-spacer" aria-hidden="true" style="height:' + below + 'px"><td style="padding:0;border:0;height:' + below + 'px"></td></tr>');
    body.innerHTML = html.join('');
    App.tds = [];
    var trs = body.rows;
    for (var i = 0; i < trs.length; i++) {
      var tr = trs[i];
      var rowNo = +tr.getAttribute('data-r');
      if (!rowNo) continue;
      var row = [];
      var cells = tr.cells;
      for (var j = 0; j < cells.length; j++) {
        var dc2 = cells[j].getAttribute('data-c');
        if (dc2) row[+dc2] = cells[j];
      }
      App.tds[rowNo] = row;
    }
    App.virtWindow = { from: from, to: to };
    renderFrozenRows(sh, cols);
    App.applyMerges();
    App.paintAll();
    reapplyFilter();
  }
  App.renderWindow = renderWindow;

  // v1.94.3: filter reload ke baad bhi lagna chahiye (aur scroll par bhi)
  function reapplyFilter() {
    if (window.Tools && window.Tools.applyFilter) { try { window.Tools.applyFilter(); } catch (e) { } }
  }

  function buildGrid() {
    var sh = App.sheet();
    var head = $('#gridHead'), body = $('#gridBody');
    var rows = sh.rows, cols = sh.cols;
    var hh = '<tr><th class="corner"></th>';
    sh.hiddenRows = sh.hiddenRows || {}; sh.hiddenCols = sh.hiddenCols || {};
    for (var c = 1; c <= cols; c++) {
      if (sh.hiddenCols[c]) continue;
      var w = sh.colW[c] || COL_W;
      var _fOn = (sh.filters && sh.filters[c]) ? ' hasfilter' : '';
      hh += '<th class="colhead' + _fOn + '" data-c="' + c + '" aria-label="Column ' + Engine.numToCol(c) + '" style="width:' + w + 'px;min-width:' + w + 'px;max-width:' + w + 'px">' + Engine.numToCol(c) + '</th>';
    }
    hh += '</tr>';
    head.innerHTML = hh;
    App.built = { rows: rows, cols: cols, sheet: App.book.activeSheet };
    App.recalc();
    if (virtEnabled()) {
      renderWindow();
    } else {
      App.virtWindow = null;
      var frzN2 = Math.min(rows, (typeof sh_freezeRow === 'function' ? sh_freezeRow() : (sh.freezeRowN || (sh.freezeRow ? 1 : 0))));
      var bh = rowsHtml(sh, 1 + frzN2, rows, cols);
      body.innerHTML = bh.join('');
      App.tds = [];
      var trs = body.rows;
      for (var i = 0; i < trs.length; i++) {
        var rno = +(trs[i].getAttribute('data-r') || 0);
        if (!rno) continue;
        var row = [];
        var cells = trs[i].cells;
        for (var j = 0; j < cells.length; j++) {
          var dc = cells[j].getAttribute('data-c');
          if (dc) row[+dc] = cells[j];
        }
        App.tds[rno] = row;
      }
      renderFrozenRows(sh, cols);
      App.applyMerges();
      App.paintAll();
    }
    reapplyFilter();
  }
  App.buildGrid = buildGrid;

  App.applyMerges = function () {
    var sh = App.sheet();
    if (!sh) return;
    (sh.merges || []).forEach(function (m) {
      var anchor = cellTd(m.r1, m.c1);
      if (!anchor) return;
      anchor.colSpan = m.c2 - m.c1 + 1;
      anchor.rowSpan = m.r2 - m.r1 + 1;
      anchor.classList.add('merged-anchor');
      for (var r = m.r1; r <= m.r2; r++) {
        for (var c = m.c1; c <= m.c2; c++) {
          if (r === m.r1 && c === m.c1) continue;
          var td = cellTd(r, c);
          if (td) { td.style.display = 'none'; td.dataset.merged = '1'; }
        }
      }
    });
  };

  App.mergeAt = function (r, c) {
    var sh = App.sheet();
    var list = sh.merges || [];
    for (var i = 0; i < list.length; i++) {
      var m = list[i];
      if (r >= m.r1 && r <= m.r2 && c >= m.c1 && c <= m.c2) return { r: m.r1, c: m.c1, m: m };
    }
    return null;
  };

  // ---------- sheet tabs ----------
  function renderSheetTabs() {
    var wrap = $('#sheetTabs');
    wrap.innerHTML = '';
    App.book.hiddenSheets = App.book.hiddenSheets || {};
    App.book.order.forEach(function (name) {
      if (App.book.hiddenSheets[name]) return;
      var b = el('button', 'sheet-tab' + (name === App.book.activeSheet ? ' active' : ''), name);
      var tsh = App.book.sheets[name];
      if (tsh && tsh.tabColor) {
        b.style.borderBottom = '3px solid ' + tsh.tabColor;
        b.style.color = tsh.tabColor;
      }
      b.title = 'Sheet: ' + name + (tsh && tsh.protect ? ' (locked)' : '');
      b.onclick = function () { if (App.__tabDragged) { App.__tabDragged = false; return; } if (App.editing) App.commitEdit(); App.setSheet(name); };
      b.ondblclick = function () { Tools.renameSheet(); };
      // #251: sheet tab ko drag karke order badlo
      b.draggable = true;
      b.addEventListener('dragstart', function (ev) {
        App.__dragSheet = name;
        try { ev.dataTransfer.setData('text/plain', name); ev.dataTransfer.effectAllowed = 'move'; } catch (e2) { }
        b.style.opacity = '0.5';
      });
      b.addEventListener('dragend', function () { b.style.opacity = ''; });
      b.addEventListener('dragover', function (ev) { ev.preventDefault(); b.style.outline = '2px dashed var(--teal)'; });
      b.addEventListener('dragleave', function () { b.style.outline = ''; });
      b.addEventListener('drop', function (ev) {
        ev.preventDefault(); b.style.outline = '';
        var from = App.__dragSheet;
        if (!from || from === name) return;
        var ord = App.book.order;
        var fi = ord.indexOf(from), ti = ord.indexOf(name);
        if (fi < 0 || ti < 0) return;
        ord.splice(fi, 1);
        ord.splice(ti, 0, from);
        App.__tabDragged = true;
        App.renderSheetTabs(); App.save();
        App.toast('Sheet "' + from + '" ab "' + name + '" ke paas hai');
      });
      wrap.appendChild(b);
    });
    var act = wrap.querySelector('.sheet-tab.active');
    if (act && act.scrollIntoView) act.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  }
  App.renderSheetTabs = renderSheetTabs;

  App.setSheet = function (name) {
    if (!App.book.sheets[name]) return;
    var cp = document.getElementById('chartPanel');
    if (cp && !cp.classList.contains('hidden')) { cp.classList.add('hidden'); if (window.App) App.chart = null; }
    App.book.activeSheet = name;
    App.sel = { r: 1, c: 1, r2: 1, c2: 1 };
    buildGrid();
    renderSheetTabs();
    App.save();
    App.syncFormula();
    updateNameBox();
    $('#scroller').scrollTop = 0; $('#scroller').scrollLeft = 0;
    if (window.Tools && Tools.renderImages) { try { Tools.renderImages(); } catch (e) { } }
    if (App.sheet() && App.sheet().chart && window.Tools && Tools.restoreChart) {
      setTimeout(function () { try { Tools.restoreChart(); } catch (e) { } }, 60);
    }
  };

  // doosre tab me badlaav - warning
  try {
    window.addEventListener('storage', function (e) {
      if (e && e.key === LS_KEY && e.newValue) {
        App.toast('Doosre tab me isi file me badlaav hua hai - reload karo, warna aapka kaam mit sakta hai', 6000);
      }
    });
  } catch (e) { }

  // ---------- editing ----------
  App.beginEdit = function (initial) {
    if (App.editing) App.commitEdit();
    var s = App.sel, td = cellTd(s.r, s.c);
    if (!td) return;
    var val = App.validationFor(s.r, s.c);
    if (val && initial == null) { App.pickValidation(val); return; }
    var ed = $('#cellEditor');
    var cell = App.getCell(s.r, s.c);
    var raw = cell ? (cell.raw == null ? '' : String(cell.raw)) : '';
    App.editing = true;
    App.editorFor = { r: s.r, c: s.c };
    ed.hidden = false;
    ed.value = initial != null ? initial : raw;
    ed.style.left = td.offsetLeft + 'px';
    ed.style.top = td.offsetTop + 'px';
    ed.style.width = Math.max(td.offsetWidth, 90) + 'px';
    ed.style.height = td.offsetHeight + 'px';
    ed.style.fontSize = (App.styleOf(s.r, s.c).fs || 13.5) + 'px';
    ed.focus();
    if (initial != null) ed.setSelectionRange(ed.value.length, ed.value.length);
    else { ed.select(); }
    // keep the formula bar in sync while typing
    ed.oninput = function () {
      $('#formulaInput').value = ed.value;
      if (window.Tools && window.Tools.autosuggest) window.Tools.autosuggest(ed);
      if (window.Tools && window.Tools.textSuggest) window.Tools.textSuggest(ed);
    };
  };

  // #10: edit ke dauran cell par click -> uska reference formula mein daalo
  function insertRefWhileEditing(pos) {
    var ed = $('#cellEditor');
    if (!ed || ed.hidden) return;
    var ref = Engine.refStr(pos.c, pos.r);
    var start = ed.selectionStart == null ? ed.value.length : ed.selectionStart;
    var end = ed.selectionEnd == null ? start : ed.selectionEnd;
    ed.value = ed.value.slice(0, start) + ref + ed.value.slice(end);
    var caret = start + ref.length;
    ed.focus();
    ed.setSelectionRange(caret, caret);
    $('#formulaInput').value = ed.value;
    App.lastRefClick = { r: pos.r, c: pos.c };
    App.toast('Reference daala: ' + ref, 900);
  }
  App.insertRefWhileEditing = insertRefWhileEditing;


  // #6: F4 se $ ka chakkar (A1 -> $A$1 -> A$1 -> $A1 -> A1)
  function toggleAnchors(ed) {
    var val = ed.value || '';
    var caret = ed.selectionStart == null ? val.length : ed.selectionStart;
    var re = /(\$?)([A-Za-z]{1,3})(\$?)(\d{1,7})/g, m, best = null;
    while ((m = re.exec(val))) {
      var start = m.index, end = start + m[0].length;
      if (caret >= start && caret <= end) { best = m; break; }
      if (end <= caret) best = m;
    }
    if (!best) { App.toast('Pehle koi cell reference likho (jaise A1)'); return; }
    var cAbs = best[1] === '$', rAbs = best[3] === '$';
    var nc, nr;
    if (!cAbs && !rAbs) { nc = true; nr = true; }
    else if (cAbs && rAbs) { nc = true; nr = false; }
    else if (cAbs && !rAbs) { nc = false; nr = false; }
    else { nc = false; nr = true; }
    var fresh = (nc ? '$' : '') + best[2].toUpperCase() + (nr ? '$' : '') + best[4];
    var start2 = best.index, end2 = start2 + best[0].length;
    ed.value = val.slice(0, start2) + fresh + val.slice(end2);
    var c2 = start2 + fresh.length;
    ed.focus();
    ed.setSelectionRange(c2, c2);
    var fi = document.querySelector('#formulaInput');
    if (fi) fi.value = ed.value;
    App.toast('Reference: ' + fresh, 1200);
  }
  App.toggleAnchors = toggleAnchors;

  // #9: fill handle se copy ya series (1,2 -> 3,4)
  App.fillSeries = function (src, target) {
    var WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    var WDF = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    var MO = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    var MOF = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    function textStep(v, k) {
      var t = String(v);
      var m = /^(.*?)(\d+)$/.exec(t);
      if (m) {
        var num = m[2], nv = parseInt(num, 10) + k;
        if (nv < 0) return t;
        var out = String(nv), pad = (num.length > 1 && num.charAt(0) === '0') ? num.length : 0;
        while (pad && out.length < pad) out = '0' + out;
        return m[1] + out;
      }
      // v1.129.0: chhote/baarre akshar ka farak na pade (Excel jaisa: "mon" -> "tue", "MON" -> "TUE")
      var tr = String(v).trim();
      var lowT = tr.toLowerCase();
      function sameCase(word) {
        if (tr === tr.toUpperCase() && tr !== tr.toLowerCase()) return word.toUpperCase();
        if (tr === tr.toLowerCase()) return word.toLowerCase();
        return word;
      }
      var i1 = WD.map(function (x) { return x.toLowerCase(); }).indexOf(lowT);
      if (i1 >= 0) return sameCase(WD[((i1 + k) % 7 + 7) % 7]);
      var i2 = WDF.map(function (x) { return x.toLowerCase(); }).indexOf(lowT);
      if (i2 >= 0) return sameCase(WDF[((i2 + k) % 7 + 7) % 7]);
      var i3 = MO.map(function (x) { return x.toLowerCase(); }).indexOf(lowT);
      if (i3 >= 0) return sameCase(MO[((i3 + k) % 12 + 12) % 12]);
      var i4 = MOF.map(function (x) { return x.toLowerCase(); }).indexOf(lowT);
      if (i4 >= 0) return sameCase(MOF[((i4 + k) % 12 + 12) % 12]);
      return null;
    }
    function isSeriesText(v) { return textStep(v, 1) != null && textStep(v, 1) !== String(v); }
    function decimalsOf(v) {
      var t = String(v);
      var i = t.indexOf('.');
      return i < 0 ? 0 : (t.length - i - 1);
    }
    function roundTo(v, d) { var f = Math.pow(10, d); return Math.round(v * f) / f; }

    App.pushUndo();
    var changed = 0;
    // v1.129.0: Excel jaisa - fill karne par source cell ka format/style bhi jata hai
    // (warna date/currency/percent wale cell fill hone par number dikhte the)
    function copyCellStyle(sr, sc, dr, dc) {
      var sCell = App.getCell(sr, sc);
      var sSt = (sCell && sCell.style) ? sCell.style : null;
      if (!sSt) return;
      var dst = App.ensureStyle(dr, dc);
      Object.keys(dst).forEach(function (kk) { delete dst[kk]; });
      Object.keys(sSt).forEach(function (kk) { dst[kk] = sSt[kk]; });
      if (sCell.type) { var dcCell = App.getCell(dr, dc); if (dcCell) dcCell.type = sCell.type; }
    }

    function plan(vals) {
      // vals: source values in order (top->bottom ya left->right)
      var allNum = vals.length > 0 && vals.every(function (v) { return v !== '' && v != null && !isNaN(Number(v)); });
      if (allNum) {
        var nums = vals.map(Number);
        var step = nums.length >= 2 ? nums[nums.length - 1] - nums[nums.length - 2] : 1;
        var dec = 0;
        vals.forEach(function (v) { dec = Math.max(dec, decimalsOf(v)); });
        dec = Math.min(8, dec + 1);
        return { kind: 'num', step: step, dec: dec, last: nums[nums.length - 1] };
      }
      var allText = vals.length > 0 && vals.every(isSeriesText);
      if (allText) {
        var st = 1;
        if (vals.length >= 2) {
          var a = vals[vals.length - 2], b = vals[vals.length - 1];
          for (var d = 1; d <= 12; d++) { if (textStep(a, d) === b) { st = d; break; } }
        }
        return { kind: 'text', step: st };
      }
      return { kind: 'copy' };
    }

    function formulaFor(base, dRow, dCol) {
      return '=' + base.slice(1).replace(/(\$?)([A-Za-z]{1,3})(\$?)([0-9]{1,7})/g, function (m, cabs, col, rabs, row) {
        var nc = Engine.colToNum(col) + (cabs ? 0 : dCol);
        var nr = parseInt(row, 10) + (rabs ? 0 : dRow);
        if (nc < 1 || nr < 1) return '#REF!';
        return cabs + Engine.numToCol(nc) + rabs + nr;
      });
    }

    // ---- vertical (row ke neeche / upar) ----
    for (var c = src.c1; c <= src.c2; c++) {
      var vals = [];
      for (var r = src.r1; r <= src.r2; r++) {
        var cell = App.getCell(r, c);
        vals.push(cell ? (cell.raw == null ? '' : String(cell.raw)) : '');
      }
      var pl = plan(vals);
      // neeche fill
      for (var rr = src.r2 + 1; rr <= target.r2; rr++) {
        var k = rr - src.r1;                       // series index
        var baseIdx = (k % vals.length);
        var out;
        if (pl.kind === 'num') out = String(roundTo(pl.last + pl.step * (k - vals.length + 1), pl.dec));
        else if (pl.kind === 'text') out = textStep(vals[baseIdx], pl.step * (k - baseIdx)) || vals[baseIdx];
        else {
          var base = vals[baseIdx];
          out = (base && base.charAt(0) === '=') ? formulaFor(base, rr - (src.r1 + baseIdx), c - c) : base;
        }
        App.setRaw(rr, c, out); copyCellStyle(src.r1 + baseIdx, c, rr, c); changed++;
      }
      // upar fill (series peeche ki taraf)
      for (var ru = src.r1 - 1; ru >= target.r1; ru--) {
        var k2 = src.r1 - ru;                      // 1,2,3...
        var baseIdx2 = ((vals.length - 1) - ((k2 - 1) % vals.length));
        var out2;
        if (pl.kind === 'num') {
          var first = Number(vals[0]);
          out2 = String(roundTo(first - pl.step * k2, pl.dec));
        } else if (pl.kind === 'text') {
          // v1.131.5: reverse fill me base PEHLA value hona chahiye (Tue,Wed upar -> Mon,Sun)
          out2 = textStep(vals[0], -pl.step * k2) || vals[0];
        } else {
          var base2 = vals[baseIdx2];
          out2 = (base2 && base2.charAt(0) === '=') ? formulaFor(base2, ru - (src.r1 + baseIdx2), 0) : base2;
        }
        App.setRaw(ru, c, out2); copyCellStyle(src.r1 + baseIdx2, c, ru, c); changed++;
      }
    }

    // ---- horizontal (column ke daayein / baayein) ----
    for (var r2 = src.r1; r2 <= src.r2; r2++) {
      var hvals = [];
      for (var c2 = src.c1; c2 <= src.c2; c2++) {
        var hc = App.getCell(r2, c2);
        hvals.push(hc ? (hc.raw == null ? '' : String(hc.raw)) : '');
      }
      var hp = plan(hvals);
      for (var cc = src.c2 + 1; cc <= target.c2; cc++) {
        var kk = cc - src.c1, bidx = kk % hvals.length, hout;
        if (hp.kind === 'num') hout = String(roundTo(Number(hvals[hvals.length - 1]) + hp.step * (kk - hvals.length + 1), hp.dec));
        else if (hp.kind === 'text') hout = textStep(hvals[bidx], hp.step * (kk - bidx)) || hvals[bidx];
        else {
          var hb = hvals[bidx];
          hout = (hb && hb.charAt(0) === '=') ? formulaFor(hb, 0, cc - (src.c1 + bidx)) : hb;
        }
        App.setRaw(r2, cc, hout); copyCellStyle(r2, src.c1 + bidx, r2, cc); changed++;
      }
      for (var cl = src.c1 - 1; cl >= target.c1; cl--) {
        var kk2 = src.c1 - cl, bidx2 = ((hvals.length - 1) - ((kk2 - 1) % hvals.length)), hout2;
        if (hp.kind === 'num') hout2 = String(roundTo(Number(hvals[0]) - hp.step * kk2, hp.dec));
        else if (hp.kind === 'text') hout2 = textStep(hvals[0], -hp.step * kk2) || hvals[0];
        else {
          var hb2 = hvals[bidx2];
          hout2 = (hb2 && hb2.charAt(0) === '=') ? formulaFor(hb2, 0, cl - (src.c1 + bidx2)) : hb2;
        }
        App.setRaw(r2, cl, hout2); copyCellStyle(r2, src.c1 + bidx2, r2, cl); changed++;
      }
    }
    App.recalc();
    App.repaint();
    App.toast(changed + ' cell bhar diye (fill handle)');
  };

  // v1.128.0: validation ab entry par bhi lagti hai (Excel jaisa) - galat value save nahi hoti
  App.validationCheck = function (r, c, text) {
    // validationFor sirf list wali rules deta hai - yahan seedha map se padho (number limit bhi)
    var shC = App.sheet();
    var mapC = shC && shC.validations;
    var v = mapC ? mapC[Engine.refStr(c, r)] : null;
    if (!v) return null;
    var t = String(text == null ? '' : text).trim();
    if (t === '') return null;                 // khaali = cell saaf, chalega
    if (t.charAt(0) === '=') return null;      // formula chhod do
    if (v.values && v.values.length) {
      var low = t.toLowerCase(), hit = false;
      for (var i = 0; i < v.values.length; i++) {
        if (String(v.values[i]).trim().toLowerCase() === low) { hit = true; break; }
      }
      if (!hit) return 'Is cell me sirf list ki values: ' + v.values.join(', ');
    }
    var hasMin = v.min != null && v.min !== '', hasMax = v.max != null && v.max !== '';
    if (hasMin || hasMax) {
      var num = Number(String(t).replace(/,/g, ''));
      if (!isFinite(num)) {
        return 'Is cell me number chahiye' + ((hasMin && hasMax) ? (' (' + v.min + ' se ' + v.max + ' ke beech)') : '');
      }
      var mn2 = hasMin ? Number(v.min) : null, mx2 = hasMax ? Number(v.max) : null;
      var okMin2 = !hasMin || (v.minOp === 'gt' ? (num > mn2) : (num >= mn2));
      var okMax2 = !hasMax || (v.maxOp === 'lt' ? (num < mx2) : (num <= mx2));
      if (!okMin2 || !okMax2) {
        if (hasMin && hasMax) return 'Is cell me ' + v.min + ' se ' + v.max + ' ke beech value chahiye';
        if (hasMin) return 'Is cell me ' + v.min + (v.minOp === 'gt' ? ' se zyada' : ' ya usse zyada') + ' value chahiye';
        return 'Is cell me ' + v.max + (v.maxOp === 'lt' ? ' se kam' : ' ya usse kam') + ' value chahiye';
      }
    }
    return null;
  };
  App.commitEdit = function (move) {
    if (!App.editing) return;
    var ed = $('#cellEditor'), target = App.editorFor;
    var val = ed.value;
    // v1.128.0: galat value (list se bahar / limit se bahar) save mat karo - editor khula rakho
    if (target) {
      var vErr = App.validationCheck(target.r, target.c, val);
      if (vErr) { App.toast(vErr, 4200); return; }
    }
    App.editing = false;
    App.editorFor = null;
    App.composing = false;
    ed.hidden = true;
    ed.oninput = null;
    if (target) {
      var prev = App.getCell(target.r, target.c);
      var prevRaw = prev ? (prev.raw == null ? '' : String(prev.raw)) : '';
      var prevStyle = prev && prev.style ? JSON.parse(JSON.stringify(prev.style)) : null;
      if (prevRaw !== val) App.pushUndoCell(App.book.activeSheet, Engine.refStr(target.c, target.r), prevRaw, prevStyle);
      if (!App.setTyped(target.r, target.c, val)) App.setRaw(target.r, target.c, val);
      if (Engine.depNote) { try { Engine.depNote(App.book, prevRaw, val); } catch (e0) { } }
      App.recalcDirty([{ sheet: App.book.activeSheet, ref: Engine.refStr(target.c, target.r), r: target.r, c: target.c }]);
      try { if (App.tableAutoExpand(target.r, target.c)) App.recalc(); } catch (eT) { }
      App.paintAll();
      App.save();
      if (move === 'down') App.setSel(target.r + 1, target.c);
      else if (move === 'right') App.setSel(target.r, target.c + 1);
      else if (move === 'up') App.setSel(target.r - 1, target.c);
      else if (move === 'left') App.setSel(target.r, target.c - 1);
      else App.setSel(target.r, target.c, null, null, true);
    }
    App.syncFormula();
  };
  App.cancelEdit = function () {
    if (!App.editing) return;
    App.editing = false; App.editorFor = null; App.composing = false;
    var ed = $('#cellEditor'); ed.hidden = true; ed.oninput = null;
    App.syncFormula();
  };

  // #7: "5%" aur "12-03-2027" jaisa typed input asli number / date bane
  // 1.74.0: "2027-01-05" (yyyy-mm-dd) bhi - dono format Engine.parseDateStr jaanta hai
  App.setTyped = function (r, c, text) {
    var t = String(text == null ? '' : text).trim();
    var pm = /^(-?\d+(?:\.\d+)?)\s*%$/.exec(t);
    if (pm) {
      App.setRaw(r, c, pm[1] === '' ? 0 : Number(pm[1]) / 100);
      var st1 = App.ensureStyle(r, c);
      st1.fmt = 'percent';
      return true;
    }
    // 1.82.0: "₹1,234.50" / "Rs 1234.5" / "-₹99" jaisa rupaya - number bane, currency format rahe
    var cm = /^(-)?\s*(?:\u20b9|Rs\.?|INR)\s*([0-9][0-9,]*(?:\.[0-9]+)?)$/i.exec(t);
    if (cm) {
      var cnum = Number(cm[2].replace(/,/g, ''));
      if (isFinite(cnum)) {
        App.setRaw(r, c, cm[1] ? -cnum : cnum);
        var stc = App.ensureStyle(r, c);
        stc.fmt = 'currency';
        return true;
      }
    }
    var dm = /^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})$/.exec(t);
    var ym = /^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})$/.exec(t);
    if (dm || ym) {
      var y1, m1, d1;
      if (ym) { y1 = +ym[1]; m1 = +ym[2]; d1 = +ym[3]; }
      else { d1 = +dm[1]; m1 = +dm[2]; y1 = +dm[3]; if (y1 < 100) y1 += 2000; }
      if (d1 >= 1 && d1 <= 31 && m1 >= 1 && m1 <= 12 && y1 >= 1900 && y1 <= 2200) {
        var ser = Engine.parseDateStr(t);
        if (ser !== null && isFinite(ser)) {
          App.setRaw(r, c, ser);
          var st2 = App.ensureStyle(r, c);
          st2.fmt = 'date';
          if (!st2.dateFmt) st2.dateFmt = 'dmy';
          return true;
        }
      }
    }
    return false;
  };

  App.setRaw = function (r, c, raw) {
    if (typeof raw === 'string' && raw.length > 32767) {
      raw = raw.slice(0, 32767);
      App.toast('Ek cell me 32,767 se zyada character nahi aa sakte - baaki kaat diya', 2600);
    }
    var sh = App.sheet();
    if (sh && sh.protect) {
      var pc = sh.cells[Engine.refStr(c, r)];
      var open = sh.allowUnlocked !== false && pc && pc.lock === false;
      if (!open) { App.toast('Ye cell locked hai - sirf khule (unlocked) cell badal sakte ho', 2400); return; }
    }
    if (r > sh.rows || c > sh.cols) return;
    var ref = Engine.refStr(c, r);
    var cell = sh.cells[ref];
    if (raw === '' || raw == null) {
      if (cell) { cell.raw = ''; delete cell.ast; delete cell.astSrc; if (!cell.style || !Object.keys(cell.style).length) delete sh.cells[ref]; }
      return;
    }
    if (!cell) { cell = sh.cells[ref] = { raw: '', style: {} }; }
    // v1.131.6: spill ke bhare cell me user kuch likhe to wo aam cell ban jata hai,
    // isliye anchor turant #SPILL! dikhata hai (pehle purana result wapas aa jata tha)
    if (cell.spillOf) { delete cell.spillOf; delete cell.type; }
    var rawStr = String(raw);
    // Excel jaisa: ' se shuru karo to text (apostrophe dikhta nahi)
    if (rawStr.charAt(0) === "'" && rawStr.length > 1) { cell.type = 'text'; rawStr = rawStr.slice(1); }
    else if (cell.type === 'text') delete cell.type;
    cell.raw = rawStr;
    delete cell.ast; delete cell.astSrc;
  };

  // ---------- input wiring ----------
  function pageRows() {
    var sc = document.getElementById('scroller');
    var h = (sc && sc.clientHeight) || window.innerHeight || 600;
    var rh = App.sheet().rowH[1] || 34;
    return Math.max(5, Math.min(60, Math.floor(h / rh) - 1));
  }

  function wireGrid() {
    var body = $('#gridBody'), head = $('#gridHead');
    var dragging = false;

    function cellFromEvent(e) {
      var t = e.target;
      while (t && t !== document && !(t.dataset && t.dataset.r && t.dataset.c)) t = t.parentNode;
      if (!t || !t.dataset || !t.dataset.r || !t.dataset.c) return null;
      return { r: +t.dataset.r, c: +t.dataset.c };
    }

    // ---- cell link: Ctrl/Cmd + click kholta hai ----
    body.addEventListener('pointerdown', function (e) {
      if (!(e.ctrlKey || e.metaKey)) return;
      var cc = cellFromEvent(e);
      if (!cc) return;
      var cl = App.getCell(cc.r, cc.c);
      if (cl && cl.link) { e.preventDefault(); e.stopPropagation(); window.open(cl.link, '_blank', 'noopener'); }
    }, true);

    // ---- #269: selection ko drag karke move karo ----
    body.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'touch') return;
      if (e.ctrlKey || e.metaKey || e.shiftKey) return;
      var td = e.target && e.target.closest ? e.target.closest('td') : null;
      if (!td || !td.dataset || !td.dataset.r) return;
      if (td.classList.contains('active') === false) return;
      var rect = td.getBoundingClientRect();
      var nearL = e.clientX - rect.left <= 6, nearT = e.clientY - rect.top <= 6;
      var nearR = rect.right - e.clientX <= 6, nearB = rect.bottom - e.clientY <= 6;
      if (!(nearL || nearT || nearR || nearB)) return;
      if (nearR && nearB) return; // fill handle wala corner
      e.preventDefault();
      e.stopPropagation();
      var rg = App.range();
      var startPos = cellFromEvent(e);
      App.moveDrag = { from: rg, start: startPos, done: false };
      var ghost = document.createElement('div');
      ghost.id = 'moveGhost';
      ghost.style.cssText = 'position:fixed;pointer-events:none;border:2px dashed var(--teal);border-radius:4px;z-index:9999;opacity:.7';
      document.body.appendChild(ghost);
      function mv(ev) {
        var pos = cellFromEvent(ev);
        if (!pos) return;
        var t2 = cellTd(pos.r, pos.c);
        if (!t2) return;
        var r2 = t2.getBoundingClientRect();
        ghost.style.left = r2.left + 'px'; ghost.style.top = r2.top + 'px';
        ghost.style.width = r2.width + 'px'; ghost.style.height = r2.height + 'px';
        App.moveDrag.to = pos;
      }
      function up() {
        document.removeEventListener('pointermove', mv);
        document.removeEventListener('pointerup', up);
        ghost.remove();
        var md = App.moveDrag;
        App.moveDrag = null;
        if (!md || !md.to) return;
        var dr = md.to.r - md.start.r, dc = md.to.c - md.start.c;
        if (!dr && !dc) return;
        if (window.Tools && Tools.moveSelection) Tools.moveSelection(md.from, dr, dc);
      }
      document.addEventListener('pointermove', mv);
      document.addEventListener('pointerup', up);
    }, true);

    // ---- #9 fill handle drag ----
    body.addEventListener('pointerdown', function (e) {
      var handle = e.target && e.target.classList && e.target.classList.contains('fill-handle');
      if (handle) {
        e.preventDefault();
        e.stopPropagation();
        var rg0 = App.range();
        App.fillDrag = { src: rg0, to: { r: rg0.r2, c: rg0.c2 }, active: true };
        return;
      }
    }, true);

    document.addEventListener('pointermove', function (e) {
      if (!App.fillDrag || !App.fillDrag.active) return;
      var el = document.elementFromPoint(e.clientX, e.clientY);
      while (el && el !== document && !(el.dataset && el.dataset.r && el.dataset.c)) el = el.parentNode;
      if (!el || !el.dataset || !el.dataset.r) return;
      var r = +el.dataset.r, c = +el.dataset.c;
      var src = App.fillDrag.src;
      App.fillDrag.to = { r: r, c: c };
      App.setSel(src.r1, src.c1, Math.max(src.r2, r), Math.max(src.c2, c), true);
    });

    document.addEventListener('pointerup', function () {
      if (!App.fillDrag || !App.fillDrag.active) return;
      App.fillDrag.active = false;
      var src = App.fillDrag.src, to = App.fillDrag.to;
      App.fillDrag = null;
      if (to.r >= src.r1 && to.r <= src.r2 && to.c >= src.c1 && to.c <= src.c2) return;
      App.fillSeries(src, {
        r1: Math.min(src.r1, to.r), c1: Math.min(src.c1, to.c),
        r2: Math.max(src.r2, to.r), c2: Math.max(src.c2, to.c)
      });
    });

    body.addEventListener('pointerdown', function (e) {
      var pos = cellFromEvent(e);
      if (!pos) return;
      if (App.editing) { e.preventDefault(); insertRefWhileEditing(pos); return; }
      var s = App.sel;
      var wasActive = (s.r === pos.r && s.c === pos.c && s.r2 === s.r && s.c2 === s.c);
      var now = Date.now();
      var isTouch = e.pointerType === 'touch';
      var secondTap = wasActive && (now - (App._lastTap || 0) < 420);
      App._lastTap = now;
      // #3: Ctrl+click se alag cell jodo / hatao
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey) {
        var cl2 = App.getCell(pos.r, pos.c);
        if (!(cl2 && cl2.link)) {
          e.preventDefault();
          var hitIdx = -1;
          (App.sels || []).forEach(function (x, xi) { if (x.r1 === pos.r && x.c1 === pos.c && x.r2 === pos.r && x.c2 === pos.c) hitIdx = xi; });
          if (hitIdx >= 0) App.sels.splice(hitIdx, 1);
          else { App.sels = App.sels || []; App.sels.push({ r1: pos.r, r2: pos.r, c1: pos.c, c2: pos.c }); }
          paintSelection();
          updateNameBox();
          App.toast(App.sels.length ? (App.sels.length + ' alag cell chune hue') : 'Extra selection hata di', 1800);
          return;
        }
      }
      // #3: Shift+click se range badhao
      if (e.shiftKey) {
        e.preventDefault();
        App.setSel(App.sel.r, App.sel.c, pos.r, pos.c, false, true);
        return;
      }
      App.setSel(pos.r, pos.c);
      if (isTouch) {
        if (secondTap) { App.beginEdit(); }
        return;
      }
      dragging = true;
      try { e.preventDefault(); } catch (err) { }
      window.getSelection && window.getSelection().removeAllRanges();
    });

    body.addEventListener('pointermove', function (e) {
      if (!dragging) return;
      var pos = cellFromEvent(e);
      if (!pos) return;
      if (pos.r === App.sel.r2 && pos.c === App.sel.c2) return;
      App.setSel(App.sel.r, App.sel.c, pos.r, pos.c, true);
    });
    window.addEventListener('pointerup', function () { dragging = false; });
    body.addEventListener('dblclick', function (e) {
      var pos = cellFromEvent(e);
      if (pos) App.beginEdit();
    });
    body.addEventListener('contextmenu', function (e) {
      var pos = cellFromEvent(e);
      if (pos) { e.preventDefault(); App.setSel(pos.r, pos.c); Tools.cellMenu(); }
    });

    // #11: column width drag (header ke right edge se)
    head.addEventListener('pointerdown', function (e) {
      var th = e.target.closest('th.colhead');
      if (!th) return;
      var rect = th.getBoundingClientRect();
      if (e.clientX < rect.right - 10) return;
      e.preventDefault();
      var c = +th.dataset.c, startX = e.clientX, startW = App.sheet().colW[c] || 96;
      function move(ev) {
        var w = Math.max(40, Math.min(400, startW + (ev.clientX - startX)));
        App.sheet().colW[c] = w;
        th.style.width = w + 'px'; th.style.minWidth = w + 'px'; th.style.maxWidth = w + 'px';
        App.tds.forEach(function (row) { if (row && row[c]) { row[c].style.width = w + 'px'; } });
      }
      function up() {
        document.removeEventListener('pointermove', move);
        document.removeEventListener('pointerup', up);
        App.buildGrid(); App.save();
        App.toast('Column ' + Engine.numToCol(c) + ' ki chaudai ' + Math.round(App.sheet().colW[c]) + 'px');
      }
      document.addEventListener('pointermove', move);
      document.addEventListener('pointerup', up);
    });

    // #11: row height drag (row number ke bottom edge se)
    document.addEventListener('pointerdown', function (e) {
      var th = e.target && e.target.closest ? e.target.closest('th.rownum') : null;
      if (!th) return;
      var rect = th.getBoundingClientRect();
      if (e.clientY < rect.bottom - 8) return;
      e.preventDefault();
      var r = +th.dataset.r, startY = e.clientY, startH = App.sheet().rowH[r] || 34;
      function move(ev) {
        var h = Math.max(20, Math.min(200, startH + (ev.clientY - startY)));
        App.sheet().rowH[r] = h;
        var tr = th.parentNode;
        tr.style.height = h + 'px';
      }
      function up() {
        document.removeEventListener('pointermove', move);
        document.removeEventListener('pointerup', up);
        App.buildGrid(); App.save();
        App.toast('Row ' + r + ' ki unchai ' + Math.round(App.sheet().rowH[r]) + 'px');
      }
      document.addEventListener('pointermove', move);
      document.addEventListener('pointerup', up);
    });

    // #4: column header par drag karke kai column select
    head.addEventListener('pointerdown', function (e) {
      var th = e.target.closest('th.colhead');
      if (!th) return;
      var rect = th.getBoundingClientRect();
      if (e.clientX > rect.right - 10) return;
      var c0 = +th.dataset.c, moved = false;
      App.__hdrDrag = false;
      function move(ev) {
        var el = document.elementFromPoint(ev.clientX, ev.clientY);
        var th2 = el && el.closest ? el.closest('th.colhead') : null;
        if (!th2) return;
        var c1 = +th2.dataset.c;
        if (!moved && c1 === c0) return;
        moved = true; App.__hdrDrag = true;
        App.setSel(1, Math.min(c0, c1), App.sheet().rows, Math.max(c0, c1));
      }
      function up() {
        document.removeEventListener('pointermove', move);
        document.removeEventListener('pointerup', up);
      }
      document.addEventListener('pointermove', move);
      document.addEventListener('pointerup', up);
    });

    head.addEventListener('click', function (e) {
      var th = e.target.closest('th.colhead');
      if (!th) return;
      if (App.__hdrDrag) { App.__hdrDrag = false; return; }
      var c = +th.dataset.c;
      App.setSel(1, c, App.sheet().rows, c);
      Tools.colMenu(c);
    });

    // #4: row header par drag karke kai row select
    document.querySelector('#gridBody').addEventListener('pointerdown', function (e) {
      var th = e.target.closest('th.rownum');
      if (!th) return;
      var rect = th.getBoundingClientRect();
      if (e.clientY > rect.bottom - 8) return;
      var r0 = +th.dataset.r, moved = false;
      App.__hdrDrag = false;
      function move(ev) {
        var el = document.elementFromPoint(ev.clientX, ev.clientY);
        var th2 = el && el.closest ? el.closest('th.rownum') : null;
        if (!th2) return;
        var r1 = +th2.dataset.r;
        if (!moved && r1 === r0) return;
        moved = true; App.__hdrDrag = true;
        App.setSel(Math.min(r0, r1), 1, Math.max(r0, r1), App.sheet().cols);
      }
      function up() {
        document.removeEventListener('pointermove', move);
        document.removeEventListener('pointerup', up);
      }
      document.addEventListener('pointermove', move);
      document.addEventListener('pointerup', up);
    });

    // #204: group ka + / - button
    document.querySelector('#gridBody').addEventListener('click', function (e) {
      var gb = e.target && e.target.closest ? e.target.closest('.grp-btn') : null;
      if (!gb) return;
      e.stopPropagation();
      if (window.Tools && Tools.toggleGroup) Tools.toggleGroup(+gb.dataset.g);
    });

    // row header click
    document.querySelector('#gridBody').addEventListener('click', function (e) {
      var th = e.target.closest('th.rownum');
      if (!th) return;
      if (App.__hdrDrag) { App.__hdrDrag = false; return; }
      var r = +th.dataset.r;
      App.setSel(r, 1, r, App.sheet().cols);
      Tools.rowMenu(r);
    });

    // keyboard
    document.addEventListener('keydown', function (e) {
      if ($('#modalWrap') && !$('#modalWrap').classList.contains('hidden')) {
        // 1.88.0: Escape se khula modal band ho (pehle keyboard hi kaam nahi karta tha)
        if (e.key === 'Escape') { e.preventDefault(); App.closeModal(); }
        return;
      }
      if ($('#tourLayer') && !$('#tourLayer').classList.contains('hidden')) {
        // 1.88.3: Seekho tour bhi Escape se band hota hai, aur tour khula ho to peeche ke cell me typing na jaye
        if (e.key === 'Escape') { e.preventDefault(); if (window.Tour) Tour.stop(); }
        return;
      }
      if (e.key === 'Escape' && $('#drawerWrap') && !$('#drawerWrap').classList.contains('hidden')) {
        e.preventDefault(); Tools.closeDrawer(); return;
      }
      // 1.75.0: Hindi/IME typing - composition ke beech Enter ya shortcut se cell commit mat karo
      if (App.composing || e.isComposing || e.keyCode === 229) return;
      // #258: F5 / Ctrl+G - cell par jao
      if (e.key === 'F5' || ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (e.key === 'g' || e.key === 'G'))) {
        e.preventDefault();
        if (window.Tools && Tools.gotoDialog) Tools.gotoDialog();
        return;
      }
      // #352: F9 - manual mode me calculate
      if (e.key === 'F9') {
        e.preventDefault();
        App.recalc(true); App.paintAll();
        App.toast('Calculate ho gaya (F9)');
        return;
      }
      // #59: Ctrl+` - saare formula dikhao (toggle)
      if (e.key === '`' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        if (window.Tools && Tools.toggleShowFormulas) Tools.toggleShowFormulas();
        return;
      }
      if (App.editing) {
        var ed = $('#cellEditor');
        var multi = ed.value.indexOf('\n') >= 0;
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          var fillVal = ed.value;
          var rr = App.range();
          for (var fr2 = rr.r1; fr2 <= rr.r2; fr2++) {
            for (var fc2 = rr.c1; fc2 <= rr.c2; fc2++) App.setRaw(fr2, fc2, fillVal);
          }
          App.cancelEdit(); App.recalc(); App.paintAll(); App.pushUndo && App.pushUndo();
          App.toast('Value chune hue sab cells mein bhar di (Ctrl+Enter)');
          return;
        }
        if (e.key === 'Enter' && e.altKey) {
          e.preventDefault();
          var p0 = ed.selectionStart, p1 = ed.selectionEnd;
          ed.value = ed.value.slice(0, p0) + '\n' + ed.value.slice(p1);
          ed.selectionStart = ed.selectionEnd = p0 + 1;
          $('#formulaInput').value = ed.value;
          return;
        }
        if (e.key === 'F4') { e.preventDefault(); toggleAnchors(ed); return; }
        if (e.key === 'Enter') { e.preventDefault(); App.commitEdit(e.shiftKey ? 'up' : 'down'); }
        else if (e.key === 'Tab') { e.preventDefault(); App.commitEdit(e.shiftKey ? 'left' : 'right'); }
        else if (e.key === 'Escape') { e.preventDefault(); App.cancelEdit(); }
        else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !e.shiftKey && !multi) {
          e.preventDefault(); App.commitEdit(e.key === 'ArrowDown' ? 'down' : 'up');
        }
        else if (e.key === 'ArrowRight' && !multi && ed.selectionStart === ed.value.length) { e.preventDefault(); App.commitEdit('right'); }
        else if (e.key === 'ArrowLeft' && !multi && ed.selectionStart === 0) { e.preventDefault(); App.commitEdit('left'); }
        return;
      }
      if (e.key === 'F9') {
        e.preventDefault();
        App.recalc(); App.paintAll();
        App.toast('Sab formula dobara calculate ho gaye (F9)');
        return;
      }
      if (e.altKey && e.key === '=') {
        e.preventDefault();
        if (window.Tools && Tools.quickSum) Tools.quickSum();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'L' || e.key === 'l')) {
        e.preventDefault();
        if (window.Tools && Tools.filterDialog) Tools.filterDialog();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) {
        e.preventDefault();
        if (window.Tools && Tools.linkDialog) Tools.linkDialog();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && (e.key === '1' || e.key === '!')) {
        e.preventDefault();
        if (window.Tools && Tools.customFormatDialog) Tools.customFormatDialog();
        return;
      }
      var active = document.activeElement;
      if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.tagName === 'SELECT')) {
        if (active.id === 'formulaInput') {
          if (e.key === 'Enter') { e.preventDefault(); App.applyFormulaBar(); active.blur(); }
          if (e.key === 'Escape') { e.preventDefault(); syncFormula(); active.blur(); }
        }
        return;
      }
      if (App.chart && !$('#chartPanel').classList.contains('hidden')) {
        if (e.key === 'Escape') {
          if (App.sels && App.sels.length) { App.sels = []; paintSelection(); }
          else { $('#chartPanel').classList.add('hidden'); App.chart = null; }
        }
      }
      var s = App.sel, meta = e.ctrlKey || e.metaKey;
      var key = e.key, k = key.length === 1 ? key.toLowerCase() : key;
      if (meta) {
        if (k === 'z') { e.preventDefault(); if (e.shiftKey) App.redo(); else App.undo(); return; }
        if (k === 'y') { e.preventDefault(); App.redo(); return; }
        if (k === 'c') { e.preventDefault(); Tools.copySelection(); return; }
        if (k === 'x') { e.preventDefault(); Tools.cutSelection(); return; }
        if (k === 'v') { return; }
        if (k === 'd') { e.preventDefault(); Tools.fillDown(); return; }
        if (k === 'r') { e.preventDefault(); Tools.fillRight(); return; }
        if (k === 'b') { e.preventDefault(); Tools.toggleStyle('b'); return; }
        if (k === 'i') { e.preventDefault(); Tools.toggleStyle('i'); return; }
        if (k === 'u') { e.preventDefault(); Tools.toggleStyle('u'); return; }
        if (k === 'f' || k === 'h') { e.preventDefault(); Tools.findReplace(); return; }
        if (k === 's') { e.preventDefault(); Tools.saveSZY(); return; }
        if (k === 'o') { e.preventDefault(); Tools.pickFile(); return; }
        if (k === 'a') { e.preventDefault(); App.setSel(1, 1, App.sheet().rows, App.sheet().cols); return; }
        if (k === ';') { e.preventDefault(); Tools.insertToday(); return; }
        if (k === 'Home') { e.preventDefault(); App.setSel(1, 1); return; }
        if (k === 'End') { e.preventDefault(); var uu = Tools.usedRange(); App.setSel(uu.r2, uu.c2); return; }
        if (k === 'PageDown' || k === 'PageUp') {
          e.preventDefault();
          var order = App.book.order, i = order.indexOf(App.book.activeSheet);
          var ni = k === 'PageDown' ? (i + 1) % order.length : (i - 1 + order.length) % order.length;
          App.setSheet(order[ni]);
          return;
        }
        if (k === ' ') { e.preventDefault(); App.setSel(1, s.c, App.sheet().rows, s.c); return; }
        if (k === 'ArrowUp' || k === 'ArrowDown' || k === 'ArrowLeft' || k === 'ArrowRight') {
          e.preventDefault();
          var tg = jumpTarget(k, e.shiftKey ? s.r2 : s.r, e.shiftKey ? s.c2 : s.c);
          if (e.shiftKey) App.setSel(s.r, s.c, tg.r, tg.c);
          else App.setSel(tg.r, tg.c);
          return;
        }
      }
      if (e.shiftKey && key === ' ') { e.preventDefault(); App.setSel(s.r, 1, s.r, App.sheet().cols); return; }
      if (e.altKey && key === 'Enter') { e.preventDefault(); App.beginEdit(); return; }
      switch (key) {
        case 'ArrowUp': e.preventDefault(); App.moveSel(-1, 0, e.shiftKey); break;
        case 'ArrowDown': e.preventDefault(); App.moveSel(1, 0, e.shiftKey); break;
        case 'ArrowLeft': e.preventDefault(); App.moveSel(0, -1, e.shiftKey); break;
        case 'ArrowRight': e.preventDefault(); App.moveSel(0, 1, e.shiftKey); break;
        case 'Tab': e.preventDefault(); App.setSel(s.r, s.c + (e.shiftKey ? -1 : 1)); break;
        case 'Enter': e.preventDefault(); if (e.shiftKey) App.setSel(s.r - 1, s.c); else { App.setSel(s.r, s.c); App.beginEdit(); } break;
        case 'F2': e.preventDefault(); App.beginEdit(); break;
        case 'Delete': case 'Backspace': e.preventDefault(); Tools.clearSelection(); break;
        case 'Home':
          e.preventDefault();
          if (e.shiftKey) App.setSel(s.r, s.c, s.r, 1); else App.setSel(s.r, 1);
          break;
        case 'End':
          e.preventDefault();
          if (e.shiftKey) App.setSel(s.r, s.c, s.r, App.sheet().cols); else App.setSel(s.r, App.sheet().cols);
          break;
        case 'PageDown': e.preventDefault(); App.setSel(s.r + pageRows(), s.c); break;
        case 'PageUp': e.preventDefault(); App.setSel(s.r - pageRows(), s.c); break;
        default:
          if (!meta && !e.altKey && key.length === 1) { e.preventDefault(); App.beginEdit(key); }
      }
    });

    function jumpTarget(dir, fromR, fromC) {
      var sh = App.sheet();
      var dr = dir === 'ArrowUp' ? -1 : dir === 'ArrowDown' ? 1 : 0;
      var dc = dir === 'ArrowLeft' ? -1 : dir === 'ArrowRight' ? 1 : 0;
      var r = fromR, c = fromC, last = null;
      for (var i = 0; i < 4000; i++) {
        r += dr; c += dc;
        if (r < 1 || c < 1 || r > sh.rows || c > sh.cols) break;
        var cell = App.getCell(r, c);
        if (cell && cell.raw !== '' && cell.raw != null) last = { r: r, c: c };
        else if (last) break;
      }
      return last || { r: fromR, c: fromC };
    }
    App.jumpTarget = jumpTarget;

    // paste
    document.addEventListener('paste', function (e) {
      if (App.editing) return;
      var active = document.activeElement;
      if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) return;
      var txt = (e.clipboardData || window.clipboardData).getData('text');
      if (!txt) return;
      e.preventDefault();
      Tools.pasteText(txt);
    });

    $('#formulaInput').addEventListener('keydown', function (e) {
      // 1.75.0: IME composition ke beech Enter se formula mat lagao
      if (App.composing || e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Enter') { e.preventDefault(); App.applyFormulaBar(); this.blur(); }
      if (e.key === 'Escape') { e.preventDefault(); syncFormula(); this.blur(); }
    });
    // #61: formula type karte waqt argument hint
    $('#formulaInput').addEventListener('input', function () {
      if (window.Tools && Tools.updateFnHint) Tools.updateFnHint(this.value);
    });
    $('#formulaInput').addEventListener('blur', function () {
      var fh = document.getElementById('fnHint');
      if (fh) fh.classList.add('hidden');
    });
    $('#formulaOk').addEventListener('click', function () { App.applyFormulaBar(); });
    $('#nameBox').addEventListener('click', function () { Tools.gotoDialog(); });
    // #247: row / column jodo ke seedhe button
    var irb = document.getElementById('insRowBtn');
    if (irb) irb.addEventListener('click', function () { if (window.Tools) Tools.insertRows(1); });
    var icb = document.getElementById('insColBtn');
    if (icb) icb.addEventListener('click', function () { if (window.Tools) Tools.insertCols(1); });

    $('#cellEditor').addEventListener('input', function () {
      if (window.Tools && Tools.updateFnHint) Tools.updateFnHint(this.value);
    });
    $('#cellEditor').addEventListener('blur', function () {
      var fh2 = document.getElementById('fnHint');
      if (fh2) fh2.classList.add('hidden');
      if (App.editing) App.commitEdit();
    });
    // 1.75.0: IME (Hindi) - composition khatam hone tak cell commit nahi hoga
    var ceEl = $('#cellEditor');
    ceEl.addEventListener('compositionstart', function () { App.composing = true; });
    ceEl.addEventListener('compositionend', function () {
      App.composing = false;
      var fi = $('#formulaInput'); if (fi) fi.value = ceEl.value;
      if (window.Tools && Tools.updateFnHint) Tools.updateFnHint(ceEl.value);
    });
  }

  App.applyFormulaBar = function () {
    var v = $('#formulaInput').value;
    var cell = App.getCell(App.sel.r, App.sel.c);
    var cur = cell ? (cell.raw == null ? '' : String(cell.raw)) : '';
    if (v === cur) return;
    App.pushUndo();
    if (!App.setTyped(App.sel.r, App.sel.c, v)) App.setRaw(App.sel.r, App.sel.c, v);
    App.recalc();
    App.paintAll();
    App.save();
    var res = App.valueOf(App.sel.r, App.sel.c);
    if (res.kind === 'error' && res.error) App.toast(res.error, 3200);
  };

  App.moveSel = function (dr, dc, extend) {
    var s = App.sel;
    if (extend) App.setSel(s.r, s.c, s.r2 + dr, s.c2 + dc);
    else App.setSel(s.r + dr, s.c + dc);
  };

  // ---------- toast / modal ----------
  var toastTimer = null;
  App.toast = function (msg, ms) {
    var t = $('#toast');
    t.textContent = msg;
    t.classList.remove('hidden');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.add('hidden'); }, ms || 1900);
  };

  App.modal = function (opts) {
    $('#modalTitle').textContent = opts.title || '';
    var body = $('#modalBody');
    body.innerHTML = '';
    if (typeof opts.body === 'string') body.innerHTML = opts.body;
    else if (opts.body) body.appendChild(opts.body);
    var foot = $('#modalFoot');
    foot.innerHTML = '';
    (opts.buttons || []).forEach(function (b) {
      var btn = el('button', 'btn ' + (b.kind || ''), b.label);
      btn.onclick = function () { if (b.onClick) { if (b.onClick() === false) return; } if (b.keepOpen) return; App.closeModal(); };
      foot.appendChild(btn);
    });
    $('#modalWrap').classList.remove('hidden');
    if (opts.onOpen) opts.onOpen(body);
    var first = body.querySelector('input,select,textarea');
    if (first && opts.focus !== false) setTimeout(function () { first.focus(); }, 60);
  };
  App.closeModal = function () { $('#modalWrap').classList.add('hidden'); $('#modalBody').innerHTML = ''; $('#modalFoot').innerHTML = ''; };

  App.validationFor = function (r, c) {
    var sh = App.sheet();
    var map = sh && sh.validations;
    if (!map) return null;
    var v = map[Engine.refStr(c, r)];
    return v && v.values && v.values.length ? v : null;
  };

  App.pickValidation = function (val) {
    var wrap = App.el('div');
    wrap.appendChild(App.el('p', 'hint', 'Is cell ke liye chuni hui value (dropdown):'));
    var row = App.el('div', 'chip-row');
    val.values.forEach(function (v) {
      var b = App.el('button', 'chip', v);
      b.onclick = function () {
        App.pushUndo();
        App.setRaw(App.sel.r, App.sel.c, v);
        App.repaint();
        App.closeModal();
        App.toast('"' + v + '" daal diya');
      };
      row.appendChild(b);
    });
    wrap.appendChild(row);
    App.modal({ title: 'Value chuno', body: wrap, buttons: [{ label: 'Kuch nahi', kind: 'ghost' }] });
  };

  App.applyDark = function () {
    document.body.classList.toggle('dark', !!App.book.dark);
    var b = App.$('#darkBtn');
    if (b) b.classList.toggle('primary', !!App.book.dark);
  };

  App.applyEasy = function () {
    document.body.classList.toggle('easy', !!App.book.easy);
    var b = $('#easyBtn');
    if (b) b.classList.toggle('primary', !!App.book.easy);
  };

  // ---------- boot ----------
  window.SheetzyBoot = function () {
    // v1.91.0: pehle IndexedDB dekho (bada book), phir UI banao
    var started = false;
    var start = function () {
      if (started) return;
      started = true;
      bootUI();
    };
    try {
      App.loadStored(function (src) { App._storeSrc = src; start(); });
      setTimeout(start, 1200);   // IDB atak jaye to bhi page khule
    } catch (e) {
      App.load();
      start();
    }
  };
  function bootUI() {
    App.applyEasy();
    App.applyDark();
    if (App.book.noGrid) document.body.classList.add('no-grid');
    if (App.book.hc) document.body.classList.add('hc');
    if (App.book.noFx) { var _fb = document.querySelector('.formula-bar'); if (_fb) _fb.style.display = 'none'; }
    buildGrid();
    renderSheetTabs();
    Tools.buildToolbar();
    Tools.buildDrawer();
    wireGrid();
    updateNameBox();
    syncFormula();
    App.syncUndoBtns();
    if (!App.book.tourDone && !hasAnyData()) setTimeout(function () { App.welcome(); }, 250);
    window.addEventListener('resize', function () { if (App.editing) App.commitEdit(); });

    // virtual grid: scroll par sirf dikhne wali row dobara banao
    var sc = document.getElementById('scroller');
    if (sc) {
      var vt = null;
      var lastGrow = 0;
      var growOnScroll = function () {
        var sh2 = App.sheet();
        if (!sh2) return;
        var now = Date.now();
        if (now - lastGrow < 500) return;
        if (sh2.rows >= MAX_ROWS) return;
        if (sc.scrollTop + sc.clientHeight < sc.scrollHeight - 40) return;
        lastGrow = now;
        sh2.rows = Math.min(MAX_ROWS, sh2.rows + 200);
        if (App.virtWindow) renderWindow();
        App.save();
      };
      // v1.117.1: scroll par window turant (same frame) update karo - 60ms debounce se
      // ek frame ke liye frozen overlay ke neeche purani row atak jati thi
      var rafPend = false;
      var snapping = false;
      sc.addEventListener('scroll', function () {
        growOnScroll();
        if (snapping) return;
        if (!App.virtWindow) return;
        if (rafPend) return;
        rafPend = true;
        var run = function () {
          rafPend = false;
          var sh = App.sheet();
          if (!sh || !App.virtWindow) return;
          // v1.118.1: scroll ko row boundary par snap karo - is se frozen rows ke bilkul
          // neeche wali row hamesha poori dikhti hai (aadhi row overlay ke peeche nahi chhupti)
          try {
            var uniform = !Object.keys(sh.rowH || {}).length && !Object.keys(sh.hiddenRows || {}).length;
            if (uniform) {
              var snapped = Math.round(sc.scrollTop / ROW_H) * ROW_H;
              if (Math.abs(snapped - sc.scrollTop) > 0.5) {
                snapping = true;
                sc.scrollTop = snapped;
                setTimeout(function () { snapping = false; }, 0);
              }
            }
          } catch (eSnap) { }
          var win = visibleWindow(sh);
          if (win.first < App.virtWindow.from + VIRT_BUFFER || win.last > App.virtWindow.to - VIRT_BUFFER) renderWindow();
        };
        if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run); else run();
      }, { passive: true });
    }
    document.addEventListener('visibilitychange', function () { if (document.hidden) App.save(true); });
    window.addEventListener('beforeunload', function () { App.save(true); });
    $('#undoBtn').onclick = App.undo;
    $('#redoBtn').onclick = App.redo;
    $('#easyBtn').onclick = function () {
      App.book.easy = !App.book.easy;
      App.applyEasy();
      App.save();
      App.toast(App.book.easy ? 'Aasan mode chalu - sab bada aur saaf' : 'Aasan mode band');
    };
    $('#tourBtn').onclick = function () { Tour.start(); };
    $('#menuBtn').onclick = function () { Tools.openDrawer(); };
    $('#drawerClose').onclick = Tools.closeDrawer;
    $('#drawerBackdrop').onclick = Tools.closeDrawer;
    $('#modalClose').onclick = App.closeModal;
    $('#modalBackdrop').onclick = App.closeModal;
    $('#addSheetBtn').onclick = function () { Tools.addSheet(); };
    $('#sheetMenuBtn').onclick = function () { Tools.sheetMenu(); };
  };

  function hasAnyData() {
    for (var n in App.book.sheets) {
      var cells = App.book.sheets[n].cells;
      for (var k in cells) if (cells[k] && cells[k].raw) return true;
    }
    return false;
  }
  App.hasAnyData = hasAnyData;

  App.welcome = function () {
    var body = el('div');
    body.innerHTML =
      '<div style="text-align:center;margin:2px 0 10px"><img src="' + window.SD_LOGO_192 + '" alt="Sheetzy" style="width:76px;height:76px;border-radius:18px"></div>' +
      '<p class="hint" style="margin-top:0">Namaste! <b>Sheetzy</b> Excel jaisa hai par bilkul aasan. ' +
      'Shuru karo - khaali sheet se ya ready sample se.</p>' +
      '<div class="welcome-grid">' +
      '<button class="wcard" data-s="blank"><span class="we">' + ICON('sheet', 26) + '</span><b>Khaali sheet</b><small>Apna hisaab khud banao</small></button>' +
      '<button class="wcard" data-s="kharche"><span class="we">' + ICON('money', 26) + '</span><b>Kharche ka hisaab</b><small>Mahine ka kharcha - ready formula ke saath</small></button>' +
      '<button class="wcard" data-s="marks"><span class="we">' + ICON('book', 26) + '</span><b>Marks sheet</b><small>Exam ke marks, total aur percentage</small></button>' +
      '<button class="wcard" data-s="kaam"><span class="we">' + ICON('list', 26) + '</span><b>Kaam ki list</b><small>Roz ke kaam - tick karte jao</small></button>' +
      '</div>' +
      '<p class="hint" style="margin:12px 0 0">Sab kuch aapke phone mein hi save hota hai. Login ki zaroorat nahi.</p>';
    App.modal({
      title: 'Sheetzy mein aapka swagat',
      body: body,
      buttons: [{ label: 'Baad mein', kind: 'ghost' }],
      onOpen: function (b) {
        b.querySelectorAll('.wcard').forEach(function (card) {
          card.onclick = function () {
            var k = card.dataset.s;
            App.closeModal();
            App.book.tourDone = true;
            if (k === 'blank') { App.toast('Khaali sheet ready - cell par tap karke likho'); App.save(); }
            else { Tools.loadSample(k); }
          };
        });
      }
    });
  };
})();

/* ===== tools.js ===== */
/* Sheetzy tools - toolbar, formatting, data ops, menus */
(function () {
  'use strict';
  var T = window.Tools = {};
  var MAX_ROWS = 100000, MAX_COLS = 16384;
  var App = window.App;

  var COLORS = ['#000000', '#374151', '#6b7280', '#b91c1c', '#dc2626', '#ea580c', '#d97706', '#ca8a04',
    '#15803d', '#16a34a', '#0f766e', '#0891b2', '#1d4ed8', '#4f46e5', '#7c3aed', '#db2777',
    '#ffffff', '#f3f4f6', '#fee2e2', '#ffedd5', '#fef9c3', '#dcfce7', '#ccfbf1', '#dbeafe'];

  // ---------------- toolbar ----------------
  var TOOLS = [
    { id: 'b', ico: 'B', lbl: 'Mota', tip: 'Mota akshar (Bold) - Ctrl+B', style: 'b', bold: true },
    { id: 'i', ico: 'I', lbl: 'Tircha', tip: 'Tircha akshar (Italic) - Ctrl+I', style: 'i', italic: true },
    { id: 'u', ico: 'U', lbl: 'Rekha', tip: 'Neeche rekha (Underline) - Ctrl+U', style: 'u', under: true },
    { sep: 1 },
    { id: 'fc', ico: ICON('fontColor'), lbl: 'Rang', tip: 'Akshar ka rang badlo', fn: function () { T.colorDialog('fc'); } },
    { id: 'bg', ico: ICON('fill'), lbl: 'Bharni', tip: 'Cell ka background rang bharo', fn: function () { T.colorDialog('bg'); } },
    { id: 'fs', ico: ICON('fontSize'), lbl: 'Akshar', tip: 'Akshar ka size bada-chhota karo', fn: function () { T.sizeDialog(); } },
    { id: 'al', ico: ICON('align'), lbl: 'Align', tip: 'Text ko baayein / beech / daayein rakho', fn: function () { T.alignDialog(); } },
    { id: 'bd', ico: ICON('border'), lbl: 'Border', tip: 'Cell par border lagao / hatao', fn: function () { T.toggleStyle('bd'); } },
    { sep: 1 },
    { id: 'rup', ico: '₹', lbl: 'Rupaya', tip: 'Number ko rupaye (₹) mein dikhao', fn: function () { T.setFmt('currency'); } },
    { id: 'pct', ico: '%', lbl: 'Pratishat', tip: 'Number ko pratishat (%) mein dikhao', fn: function () { T.setFmt('percent'); } },
    { id: 'dec', ico: '.0', lbl: 'Dasamlav', tip: '2 dasamlav jagah (jaise 12.50)', fn: function () { T.setFmt('decimal'); } },
    { id: 'date', ico: ICON('calendar'), lbl: 'Tareekh', tip: 'Number ko tareekh (dd/mm/yyyy) mein dikhao', fn: function () { T.setFmt('date'); } },
    { sep: 1 },
    { id: 'sum', ico: ICON('sum'), lbl: 'Jod', tip: 'Chuni hui value ka jod (SUM) neeche likh do', fn: function () { T.quickSum(); } },
    { id: 'sort', ico: ICON('sort'), lbl: 'Sort', tip: 'Chadhta ya utarta kram mein lagao', fn: function () { T.sortDialog(); } },
    { id: 'filter', ico: ICON('filter'), lbl: 'Filter', tip: 'Sirf chuni hui value wali rows dikhao', fn: function () { T.filterDialog(); } },
    { id: 'merge', ico: ICON('border'), lbl: 'Merge', tip: 'Chune hue cell jodo / todo (merge cells)', fn: function () { T.mergeToggle(); } },
    { id: 'cf', ico: ICON('palette'), lbl: 'Rang rule', tip: 'Conditional formatting - jaise 33 se kam marks lal', fn: function () { T.cfManager(); } },
    { id: 'dv', ico: ICON('list'), lbl: 'Dropdown', tip: 'Cell ke liye chuni hui values (data validation)', fn: function () { T.validationDialog(); } },
    { id: 'addon', ico: ICON('palette'), lbl: 'Add-on', tip: '12 ready tool - GST, EMI, unit, age, text, random, duplicate, chart', fn: function () { T.addonPanel(); } },
    { id: 'rowcol', ico: ICON('border'), lbl: 'Row/Col', tip: 'Row-column chhupao, auto-fit, fix karo', fn: function () { T.rowColDialog(); } },
    { id: 'pivot', ico: ICON('sheet'), lbl: 'Pivot', tip: 'Data ka summary table banao (group by + sum/count/average)', fn: function () { T.pivotDialog(); } },
    { id: 'find', ico: ICON('find'), lbl: 'Dhoondo', tip: 'Kuch bhi dhoondo aur badlo (Find & Replace)', fn: function () { T.findReplace(); } },
    { sep: 1 },
    { id: 'chart', ico: ICON('chart'), lbl: 'Chart', tip: 'Chuni hui value ka bar / line / pie chart banao', fn: function () { T.chartDialog(); } },
    { id: 'save', ico: ICON('save'), lbl: 'Save', tip: 'Apni file (.szy) download karo - saari sheet, formula, rang, chart andar', fn: function () { T.saveSZY(); } },
    { id: 'share', ico: ICON('send'), lbl: 'Bhejo', tip: 'Apni sheet WhatsApp ya kisi bhi app se bhejo (.szy) - Kholo se wapas khulegi', fn: function () { T.shareSZY(); } },
    { id: 'open', ico: ICON('open'), lbl: 'Kholo', tip: 'Kholo - .szy, Excel, CSV ya recent file', fn: function () { T.openMenu(); } },
    { id: 'xlsx', ico: ICON('excel'), lbl: 'Excel', tip: 'Excel (.xlsx) banao - dusre app ya WhatsApp mein bhejne ke liye', fn: function () { T.exportXLSX(); } },
    { id: 'csv', ico: ICON('file'), lbl: 'CSV', tip: 'CSV file mein save karo (Google Sheets mein bhi khulti hai)', fn: function () { T.exportCSV(); } },
    { id: 'print', ico: ICON('print'), lbl: 'Print', tip: 'Page layout, print area, print ya PDF', fn: function () { T.pageLayout(); } },
    { sep: 1 },
    { id: 'clear', ico: ICON('clear'), lbl: 'Saaf', tip: 'Chune hue cell khaali karo (Delete)', fn: function () { T.clearSelection(); } }
  ];

  T.buildToolbar = function () {
    var bar = App.$('#toolbar');
    bar.innerHTML = '';
    TOOLS.forEach(function (t) {
      if (t.sep) { bar.appendChild(App.el('div', 'tool-sep')); return; }
      var b = App.el('button', 'tool');
      b.title = t.tip;
      b.dataset.tip = t.tip;
      b.id = 'tool-' + t.id;
      var ico = App.el('span', 't-ico');
      if (/^</.test(String(t.ico))) ico.innerHTML = t.ico; else ico.textContent = t.ico;
      if (t.bold) ico.style.fontWeight = '800';
      if (t.italic) ico.style.fontStyle = 'italic';
      if (t.under) ico.style.textDecoration = 'underline';
      b.appendChild(ico);
      b.appendChild(App.el('span', 't-lbl', t.lbl));
      b.onclick = function () {
        if (App.editing) App.commitEdit();
        if (t.style) T.toggleStyle(t.style);
        else if (t.fn) t.fn();
      };
      bar.appendChild(b);
    });
  };

  T.syncToolStates = function () {
    var st = App.styleOf(App.sel.r, App.sel.c);
    ['b', 'i', 'u'].forEach(function (k) {
      var b = App.$('#tool-' + k);
      if (b) b.classList.toggle('on', !!st[k]);
    });
    var bd = App.$('#tool-bd');
    if (bd) bd.classList.toggle('on', st.bd === 'all');
    [['rup', 'currency'], ['pct', 'percent'], ['dec', 'decimal'], ['date', 'date']].forEach(function (p) {
      var b = App.$('#tool-' + p[0]);
      if (b) b.classList.toggle('on', (st.fmt || 'general') === p[1]);
    });
  };

  // ---------------- drawer ----------------
  var DRAWER = [
    {
      title: 'Akshar aur rang', items: [
        { ico: 'B', t: 'Mota akshar', s: 'Bold - Ctrl+B', fn: function () { T.toggleStyle('b'); } },
        { ico: 'I', t: 'Tircha akshar', s: 'Italic - Ctrl+I', fn: function () { T.toggleStyle('i'); } },
        { ico: 'U', t: 'Neeche rekha', s: 'Underline - Ctrl+U', fn: function () { T.toggleStyle('u'); } },
        { ico: ICON('fontSize'), t: 'Akshar ka size', s: 'Chhota ya bada karo', fn: function () { T.sizeDialog(); } },
        { ico: ICON('align'), t: 'Align', s: 'Baayein / beech / daayein', fn: function () { T.alignDialog(); } },
        { ico: ICON('palette'), t: 'Akshar ka rang', s: 'Text colour', fn: function () { T.colorDialog('fc'); } },
        { ico: ICON('fill'), t: 'Background rang', s: 'Cell bharni', fn: function () { T.colorDialog('bg'); } },
        { ico: ICON('border'), t: 'Border', s: 'Cell ke chaaro taraf line', fn: function () { T.toggleStyle('bd'); } },
        { ico: ICON('copy'), t: 'Copy karo', s: 'Chune hue cell copy', fn: function () { T.copySelection(); } },
        { ico: ICON('paste'), t: 'Paste karo', s: 'Copy ki hui cheez yahan chipkao', fn: function () { T.pasteFromClipboard(); } },
        { ico: ICON('paste'), t: 'Paste special', s: 'Sirf value / formula / format / ulta', fn: function () { T.pasteSpecialDialog(); } },
        { ico: ICON('edit'), t: 'Number/text saaf karo', s: 'Text ko number, number ko text, apostrophe hatao', fn: function () { T.cleanNumbers(); } },
        { ico: ICON('sort'), t: 'Apne order se sort', s: 'Jaise Chhota, Madhya, Bada - apni list se', fn: function () { T.customSortDialog(); } },
        { ico: ICON('chart'), t: 'Sparkline (cell ke andar)', s: 'Chhoti line/bar trend cell me', fn: function () { T.sparkDialog(); } },
        { ico: ICON('clear'), t: 'Sparkline hatao', s: 'Is cell se chhota chart hatao', fn: function () { T.sparkClear(); } },
        { ico: ICON('list'), t: 'Table banao (auto-expand)', s: 'Neeche nayi row likho to table khud badhega', fn: function () { T.makeTable(); } },
        { ico: ICON('list'), t: 'Table hatao', s: 'Table ka nishan hatao, data rahega', fn: function () { T.removeTable(); } }
      ]
    },
    {
      title: 'Number ka roop', items: [
        { ico: '₹', t: 'Rupaya', s: '1,234.50 ki tarah', fn: function () { T.setFmt('currency'); } },
        { ico: '%', t: 'Pratishat', s: '0.45 ko 45% dikhao', fn: function () { T.setFmt('percent'); } },
        { ico: '.0', t: 'Dasamlav (2 jagah)', s: '12.5 ko 12.50', fn: function () { T.setFmt('decimal'); } },
        { ico: '#', t: 'Hazaar ka comma', s: '1234 ko 1,234', fn: function () { T.setFmt('number'); } },
        { ico: ICON('calendar'), t: 'Tareekh', s: 'dd/mm/yyyy', fn: function () { T.setFmt('date'); } },
        { ico: 'Aa', t: 'Seedha text', s: 'Koi format nahi', fn: function () { T.setFmt('general'); } },
        { ico: '#', t: 'Indian comma', s: '1234567 ko 12,34,567', fn: function () { T.setFmt('indian'); } },
        { ico: 'Aa', t: 'Wrap text', s: 'Lamba text cell mein tod do', fn: function () { T.toggleWrap(); } },
        { ico: 'Aa', t: 'Time format', s: '0.75 ko 18:00', fn: function () { T.setFmt('time'); } },
        { ico: '#', t: 'Fraction', s: '1.5 ko 1 1/2', fn: function () { T.setFmt('fraction'); } },
        { ico: '#', t: 'Scientific', s: '1234 ko 1.23E+3', fn: function () { T.setFmt('scientific'); } },
        { ico: '#', t: 'Apna format (custom)', s: 'Jaise 0.00 ya #,##0', fn: function () { T.customFormatDialog(); } },
        { ico: '.0', t: 'Dasamlav ke ank (0-4)', s: 'Kitne ank dasamlav ke baad', fn: function () { T.decDialog(); } },
        { ico: ICON('calendar'), t: 'Tareekh ke format', s: 'mmm aur din ke naam wale', fn: function () { T.dateFmtDialog(); } },
        { ico: '₹', t: 'Accounting format', s: 'Khaate jaisa - minus bracket me', fn: function () { T.setFmt('accounting'); } },
        { ico: ICON('border'), t: 'Cell jodo / todo (merge)', s: 'Do ya zyada cell ek bana do', fn: function () { T.mergeToggle(); } },
        { ico: 'Aa', t: 'Font badlo', s: 'Akshar ka type (font family)', fn: function () { T.fontDialog(); } },
        { ico: ICON('border'), t: 'Border style + rang', s: 'Thin / mota / dashed / dotted / double', fn: function () { T.borderDialog(); } },
        { ico: ICON('align'), t: 'Indent (andar khol)', s: 'Text ko andar sarako', fn: function () { T.indentStep(1); } },
        { ico: ICON('sortAsc'), t: 'Text ghumaо', s: 'Text ko 45 / 90 degree ghumao', fn: function () { T.rotateDialog(); } },
        { ico: ICON('palette'), t: 'Rang rule (conditional)', s: 'Chhoti-badi value par rang', fn: function () { T.cfManager(); } },
        { ico: ICON('list'), t: 'Dropdown banao', s: 'Cell ke liye chuni hui values', fn: function () { T.validationDialog(); } },
        { ico: ICON('sheet'), t: 'Pivot table', s: 'Data ka summary - kis column se, kya jodna hai', fn: function () { T.pivotDialog(); } }
      ]
    },
    {
      title: 'Rows aur columns', items: [
        { ico: ICON('plus'), t: 'Row jodo', s: 'Chuni hui jagah ke upar', fn: function () { T.insertRows(1); } },
        { ico: ICON('trash'), t: 'Row hatao', s: 'Chuni hui row delete', fn: function () { T.deleteRows(1); } },
        { ico: ICON('colWidth'), t: 'Column jodo', s: 'Baayein taraf naya column', fn: function () { T.insertCols(1); } },
        { ico: ICON('sort'), t: 'Column hatao', s: 'Chuna hua column delete', fn: function () { T.deleteCols(1); } },
        { ico: ICON('colWidth'), t: 'Column chaudai', s: 'Column ko chauda ya patla karo', fn: function () { T.widthDialog(); } },
        { ico: ICON('rowHeight'), t: 'Row unchai', s: 'Row ko uncha ya nicha karo', fn: function () { T.heightDialog(); } },
        { ico: ICON('freeze'), t: 'Freeze (row/column)', s: 'Jitni row-column chahiye fix karo', fn: function () { T.freezeDialog(); } },
        { ico: ICON('freeze'), t: 'Freeze hatayo', s: 'Saara freeze hata do', fn: function () { var s3 = App.sheet(); s3.freezeRow = false; s3.freezeRowN = 0; s3.freezeCol = false; s3.freezeColN = 0; App.buildGrid(); App.save(); App.toast('Freeze hata diya'); } },
        { ico: ICON('clear'), t: 'Duplicate hatao', s: 'Ek jaise rows hata do', fn: function () { T.removeDuplicates(); } }
      ]
    },
    {
      title: 'Sheet aur file', items: [
        { ico: ICON('list'), t: 'Data tools', s: 'Go To, text to columns, paste special, format painter', fn: function () { T.dataTools(); } },
        { ico: ICON('border'), t: 'Row / Column', s: 'Chhupao, auto-fit, chaudai, fix', fn: function () { T.rowColDialog(); } },
        { ico: ICON('colWidth'), t: 'Sheet ka size', s: 'Kitni row aur column chahiye', fn: function () { T.sheetSize(); } },
        { ico: ICON('sheet'), t: 'Sheet copy karo', s: 'Poori sheet ki copy', fn: function () { T.copySheet(); } },
        { ico: ICON('sort'), t: 'Sheet aage / peeche', s: 'Tab ka kram badlo', fn: function () { T.moveSheet(-1); } },
        { ico: ICON('file'), t: 'Sheet chhupao / dikhao', s: 'Tab chhupa do', fn: function () { T.hideSheet(); } },
        { ico: ICON('palette'), t: 'Sheet tab ka rang', s: 'Tab ko rang do', fn: function () { T.tabColor(); } },
        { ico: ICON('help'), t: 'Sheet lock / unlock', s: 'Galti se badalne se bachao', fn: function () { T.toggleProtect(); } },
        { ico: ICON('print'), t: 'Print / Page layout', s: 'Print area, titles, scaling, header, PDF', fn: function () { T.printLayout(); } },
        { ico: ICON('plus'), t: 'Nayi sheet', s: 'Ek aur sheet banao', fn: function () { T.addSheet(); } },
        { ico: ICON('edit'), t: 'Saare note', s: 'Is sheet ke note ek jagah dekho', fn: function () { T.notesList(); } },
        { ico: ICON('edit'), t: 'Sheet ka naam badlo', s: 'Rename', fn: function () { T.renameSheet(); } },
        { ico: ICON('trash'), t: 'Sheet delete', s: 'Poori sheet hatao', fn: function () { T.deleteSheet(); } },
        { ico: ICON('save'), t: 'Save karo (.szy)', s: 'Apni file - saara kaam andar (Ctrl+S)', fn: function () { T.saveSZY(); } },
        { ico: ICON('save'), t: 'Password wali .szy save karo', s: 'File lock ho jayegi - password ke bina nahi khulegi', fn: function () { T.saveSZYEnc(); } },
        { ico: ICON('open'), t: 'File kholo', s: '.szy, Excel, CSV ya recent (Ctrl+O)', fn: function () { T.openMenu(); } },
        { ico: ICON('plus'), t: 'Naya (khaali / template / paste)', s: 'Naya kaam shuru karo', fn: function () { T.newMenu(); } },
        { ico: ICON('sheet'), t: 'Template gallery (31)', s: 'Ready sheet - bill, salary, marksheet...', fn: function () { T.templateGallery(); } },
        { ico: ICON('save'), t: 'Save as (naam ke saath)', s: 'File ka naam khud do', fn: function () { T.saveAs(); } },
        { ico: ICON('excel'), t: 'Convert to Excel', s: '.szy ya ye sheet se .xlsx banao', fn: function () { T.exportXLSX(); } },
        { ico: ICON('file'), t: 'CSV save karo', s: 'CSV file download', fn: function () { T.exportCSV(); } },
        { ico: ICON('print'), t: 'Print / PDF', s: 'Kaagaz par ya PDF mein', fn: function () { T.printSheet(); } },
        { ico: ICON('print'), t: 'Kai sheet print', s: 'Ek saath kai sheet, har ek nayi page par', fn: function () { T.printMultiSheets(); } },
        { ico: ICON('photo'), t: 'Photo ya logo', s: 'Sheet par chhavi lagao', fn: function () { T.insertImage(); } },
        { ico: ICON('broom'), t: 'Sab khaali karo', s: 'Naya kaam shuru karo (naya sheet)', fn: function () { T.freshStart(); } }
      ]
    },
    {
      title: 'Sikho aur madad', items: [
        { ico: ICON('tour'), t: 'Seekho (5 minute)', s: 'Chhota guided tour', fn: function () { window.Tour.start(); } },
        { ico: ICON('align'), t: 'Vertical align', s: 'Text upar / beech / neeche', fn: function () { T.valignDialog(); } },
        { ico: ICON('money'), t: 'Negative number', s: 'Laal rang ya bracket', fn: function () { T.negativeDialog(); } },
        { ico: ICON('palette'), t: 'Add-on (12 tool)', s: 'GST, EMI, unit converter, age, text, random, duplicate', fn: function () { T.addonPanel(); } },
        { ico: ICON('palette'), t: 'Dark mode', s: 'Aankhon ke liye aaram (raat mein)', fn: function () { T.toggleDark(); } },
        { ico: ICON('border'), t: 'Gridlines', s: 'Cell ki lines dikhao ya chhupao', fn: function () { T.toggleGridlines(); } },
        { ico: ICON('palette'), t: 'Theme aur dark mode', s: 'Teal / neela / jamuni, raat ka dark', fn: function () { T.themeDialog(); } },
        { ico: '#', t: 'Icon set (▲■▼)', s: 'Bada-beech-chhota ke icon', fn: function () { T.iconSetDialog(); } },
        { ico: ICON('sum'), t: 'Calculation: auto / manual', s: 'Bade file ke liye manual (F9)', fn: function () { T.calcModeDialog(); } },
        { ico: ICON('list'), t: 'Rows ka group (outline)', s: 'Chuni hui rows ko + / - se band-kholo', fn: function () { T.groupRows(); } },
        { ico: ICON('print'), t: 'Page layout view', s: 'Page ki seema dikhao (A4 jaisa)', fn: function () { T.pageLayoutToggle(); } },
        { ico: ICON('sum'), t: 'Group ke jod (subtotal)', s: 'Har group ke baad jod ki row', fn: function () { T.subtotalInsert(); } },
        { ico: ICON('sum'), t: 'Goal Seek (target value)', s: 'Ek cell badal ke target par pahuncho', fn: function () { T.goalSeek(); } },
        { ico: ICON('open'), t: 'Data import + safai (CSV/JSON)', s: 'Chipkao, saaf karo, sheet me daalo', fn: function () { T.dataImportDialog(); } },
        { ico: ICON('rowHeight'), t: 'Row ki unchai auto (autofit)', s: 'Wrap wale text ke hisaab se row khud lambi ho jaye', fn: function () { T.autofitRows(); } },
        { ico: ICON('edit'), t: 'Flash fill (pattern se bharo)', s: 'Ek example likho, baaki column apne aap bhar jayega', fn: function () { T.flashFill(); } },
        { ico: ICON('sortAsc'), t: 'Khaali cell upar se bharo', s: 'Jo cell khaali hai unme upar wali value daal do', fn: function () { T.fillBlanksFromAbove(); } },
        { ico: ICON('sortDesc'), t: 'Random shuffle / sample', s: 'Rows ka order random karo ya kuch row chuno', fn: function () { T.randomRows(); } },
        { ico: ICON('list'), t: 'Query banao (Power Query jaisa)', s: 'Range par steps lagao, nayi sheet me natija + refresh', fn: function () { T.queryDialog(); } },
        { ico: ICON('redo'), t: 'Query refresh', s: 'Saved query dobara chalao (source badla ho to)', fn: function () { T.queryRefresh(); } },
        { ico: ICON('merge'), t: 'Do range jodo (Append / Merge)', s: 'Neeche-neeche jodo ya common column se merge karo', fn: function () { T.queryJoinDialog(); } },
        { ico: ICON('chart'), t: 'Pivot chart', s: 'Pivot sheet se seedha chart', fn: function () { T.pivotChartCurrent(); } },
        { ico: ICON('bold'), t: 'High contrast', s: 'Gehri lines, saaf dikhne ke liye', fn: function () { T.toggleContrast(); } },
        { ico: ICON('list'), t: 'Table style', s: 'Ek-ek row ka halka rang (striped)', fn: function () { T.toggleTableStyle(); } },
        { ico: ICON('undo'), t: 'Purane version', s: 'Pichhle 8 save wapas laao', fn: function () { T.historyDialog(); } },
        { ico: ICON('find'), t: 'Khaas cell dhoondo', s: 'Khaali / formula / number wale cell', fn: function () { T.gotoSpecial(); } },
        { ico: ICON('sheet'), t: 'Custom view', s: 'Freeze/chhupi row wala view save karo', fn: function () { T.viewDialog(); } },
        { ico: ICON('print'), t: 'Print preview', s: 'Page break ke saath print dekho', fn: function () { T.printPreview(); } },
        { ico: ICON('print'), t: 'Page break', s: 'Naya page yahan se shuru karo', fn: function () { T.pageBreakDialog(); } },
        { ico: ICON('chart'), t: 'Data bar', s: 'Value ke hisaab se rang ki patti', fn: function () { T.dataBarDialog(); } },
        { ico: ICON('palette'), t: 'Quick analysis', s: 'Sum, chart, rang, filter - ek tap me', fn: function () { T.quickAnalysis(); } },
        { ico: ICON('edit'), t: 'Formula bar', s: 'Upar ki fx line dikhao ya chhupao', fn: function () { T.toggleFormulaBar(); } },
        { ico: ICON('help'), t: 'Madad - saare button ka matlab', s: 'Ek jagah poori list', fn: function () { T.helpSheet(); } },
        { ico: ICON('money'), t: 'Kharche ka hisaab sample', s: 'Ready sheet - try karo', fn: function () { T.loadSample('kharche'); } },
        { ico: ICON('book'), t: 'Marks sheet sample', s: 'Total aur percentage ready', fn: function () { T.loadSample('marks'); } },
        { ico: ICON('list'), t: 'Kaam ki list sample', s: 'Roz ke kaam', fn: function () { T.loadSample('kaam'); } }
      ]
    }
  ];

  T.buildDrawer = function () {
    var body = App.$('#drawerBody');
    body.innerHTML = '';
    DRAWER.forEach(function (g) {
      var wrap = App.el('div', 'drawer-group');
      wrap.appendChild(App.el('h4', null, g.title));
      g.items.forEach(function (it) {
        var b = App.el('button', 'dbtn');
        var diEl = App.el('span', 'di');
        if (/^</.test(String(it.ico))) diEl.innerHTML = it.ico; else diEl.textContent = it.ico;
        b.appendChild(diEl);
        var txt = App.el('span');
        txt.appendChild(App.el('b', null, it.t));
        txt.appendChild(App.el('small', null, it.s));
        b.appendChild(txt);
        b.onclick = function () { T.closeDrawer(); if (App.editing) App.commitEdit(); it.fn(); };
        wrap.appendChild(b);
      });
      body.appendChild(wrap);
    });
  };
  T.openDrawer = function () { App.$('#drawerWrap').classList.remove('hidden'); };
  T.closeDrawer = function () { App.$('#drawerWrap').classList.add('hidden'); };

  // ---------------- formatting ----------------
  function eachSelected(fn) {
    var seen = {};
    App.ranges().forEach(function (rg) {
      for (var r = rg.r1; r <= rg.r2; r++) for (var c = rg.c1; c <= rg.c2; c++) {
        var k = r + ':' + c;
        if (seen[k]) continue;
        seen[k] = 1;
        fn(r, c);
      }
    });
  }

  T.toggleStyle = function (key) {
    App.pushUndo();
    var st = App.styleOf(App.sel.r, App.sel.c);
    var on;
    if (key === 'bd') on = st.bd !== 'all';
    else on = !st[key];
    eachSelected(function (r, c) {
      var s = App.ensureStyle(r, c);
      if (key === 'bd') { if (on) s.bd = 'all'; else delete s.bd; }
      else { if (on) s[key] = true; else delete s[key]; }
    });
    App.paintAll(); App.save(); T.syncToolStates();
    var names = { b: 'Mota akshar', i: 'Tircha akshar', u: 'Neeche rekha', bd: 'Border' };
    App.toast(names[key] + (on ? ' chalu' : ' band'));
  };

  T.setFmt = function (fmt) {
    App.pushUndo();
    eachSelected(function (r, c) {
      var s = App.ensureStyle(r, c);
      if (fmt === 'general') delete s.fmt; else s.fmt = fmt;
    });
    App.paintAll(); App.save(); T.syncToolStates();
    var names = { currency: 'Rupaya format', percent: 'Pratishat format', decimal: 'Dasamlav format', number: 'Comma wala number', date: 'Tareekh format', general: 'Simple text', accounting: 'Accounting format (khaata)', indian: 'Indian comma format', time: 'Time format', fraction: 'Fraction format', scientific: 'Scientific format', custom: 'Apna format' };
    App.toast(names[fmt] + ' lag gaya');
  };

  T.toggleShowFormulas = function () {
    var sh = App.sheet();
    sh.showFormulas = !sh.showFormulas;
    App.paintAll(); App.save();
    App.toast(sh.showFormulas ? 'Ab har cell me formula dikh raha hai (Ctrl+` se wapas)' : 'Ab result dikh raha hai', 2600);
  };

  T.decDialog = function () {
    var wrap = App.el('div');
    wrap.appendChild(App.el('p', 'hint', 'Dasamlav (decimal) ke baad kitne ank dikhein? 0 se 4 tak.'));
    var row = App.el('div', 'chip-row');
    [0, 1, 2, 3, 4].forEach(function (n) {
      var b = App.el('button', 'chip', String(n));
      var cur = App.styleOf(App.sel.r, App.sel.c);
      var curN = (cur.dec === 0 || cur.dec) ? cur.dec : null;
      if (curN === n) b.classList.add('on');
      b.onclick = function () {
        App.pushUndo();
        eachSelected(function (r, c) { var st = App.ensureStyle(r, c); st.dec = n; });
        App.paintAll(); App.save(); App.closeModal();
        App.toast('Dasamlav: ' + n + ' ank');
      };
      row.appendChild(b);
    });
    wrap.appendChild(row);
    wrap.appendChild(App.el('p', 'hint', 'Rupaya, Pratishat aur Dasamlav format par lagta hai. Jaise 2 ank = 45.00%.'));
    App.modal({ title: 'Dasamlav ke ank', body: wrap, buttons: [{ label: 'Band karo', kind: 'ghost' }] });
  };

  T.dateFmtDialog = function () {
    var wrap = App.el('div');
    wrap.appendChild(App.el('p', 'hint', 'Tareekh kaise dikhe? (cell me asli date hi rehti hai)'));
    var row = App.el('div', 'chip-row');
    [['dmy', 'dd/mm/yyyy (30/12/2026)'], ['dmmmy', 'dd-mmm-yyyy (30-Dec-2026)'], ['dmmmyy', 'dd mmm yyyy (30 Dec 2026)'], ['day', 'Din ke saath (Wed, 30 Dec 2026)']].forEach(function (o) {
      var b = App.el('button', 'chip', o[1]);
      var cur = App.styleOf(App.sel.r, App.sel.c);
      if ((cur.dateFmt || 'dmy') === o[0] && (cur.fmt === 'date')) b.classList.add('on');
      b.onclick = function () {
        App.pushUndo();
        eachSelected(function (r, c) { var st = App.ensureStyle(r, c); st.fmt = 'date'; st.dateFmt = o[0]; });
        App.paintAll(); App.save(); App.closeModal();
        App.toast('Tareekh ka format lag gaya');
      };
      row.appendChild(b);
    });
    wrap.appendChild(row);
    App.modal({ title: 'Tareekh ka format', body: wrap, buttons: [{ label: 'Band karo', kind: 'ghost' }] });
  };

  T.applyTheme = function () {
    try {
      var th = localStorage.getItem('szy_theme') || 'teal';
      var dk = localStorage.getItem('szy_dark') || 'auto';
      document.documentElement.setAttribute('data-theme', th);
      if (dk === 'on') document.documentElement.setAttribute('data-dark', '1');
      else if (dk === 'off') document.documentElement.setAttribute('data-dark', '0');
      else document.documentElement.removeAttribute('data-dark');
    } catch (e) { }
  };

  try { T.applyTheme(); } catch (e) { }

  T.themeDialog = function () {
    var wrap = App.el('div');
    wrap.appendChild(App.el('p', 'hint', 'Rang ka theme chuno:'));
    var row = App.el('div', 'chip-row');
    var cur = 'teal';
    try { cur = localStorage.getItem('szy_theme') || 'teal'; } catch (e) { }
    [['teal', 'Teal (default)'], ['blue', 'Neela'], ['violet', 'Jamuni']].forEach(function (o) {
      var b = App.el('button', 'chip', o[1]);
      if (cur === o[0]) b.classList.add('on');
      b.onclick = function () {
        try { localStorage.setItem('szy_theme', o[0]); } catch (e) { }
        T.applyTheme(); App.toast('Theme: ' + o[1]);
        Array.from(row.children).forEach(function (x) { x.classList.remove('on'); });
        b.classList.add('on');
      };
      row.appendChild(b);
    });
    wrap.appendChild(row);
    wrap.appendChild(App.el('p', 'hint', 'Dark mode (raat ka kaala roop):'));
    var drow = App.el('div', 'chip-row');
    var curD = 'auto';
    try { curD = localStorage.getItem('szy_dark') || 'auto'; } catch (e) { }
    [['auto', 'Phone ki setting follow kare'], ['on', 'Hamesha dark'], ['off', 'Hamesha light']].forEach(function (o) {
      var b = App.el('button', 'chip', o[1]);
      if (curD === o[0]) b.classList.add('on');
      b.onclick = function () {
        try { localStorage.setItem('szy_dark', o[0]); } catch (e) { }
        T.applyTheme(); App.toast('Dark mode: ' + o[1]);
        Array.from(drow.children).forEach(function (x) { x.classList.remove('on'); });
        b.classList.add('on');
      };
      drow.appendChild(b);
    });
    wrap.appendChild(drow);
    App.modal({ title: 'Theme aur dark mode', body: wrap, buttons: [{ label: 'Band karo', kind: 'ghost' }] });
  };

  T.colorDialog = function (which) {
    var wrap = App.el('div');
    var p = App.el('p', 'hint');
    p.textContent = which === 'fc' ? 'Akshar ka rang chuno (text colour).' : 'Cell ke peeche ka rang chuno (fill colour).';
    wrap.appendChild(p);
    var grid = App.el('div', 'swatch-grid');
    var chosen = null;
    COLORS.forEach(function (col) {
      var s = App.el('button', 'swatch');
      s.style.background = col;
      s.title = col;
      s.onclick = function () {
        grid.querySelectorAll('.swatch').forEach(function (x) { x.classList.remove('on'); });
        s.classList.add('on'); chosen = col;
      };
      grid.appendChild(s);
    });
    wrap.appendChild(grid);
    var hexWrap = App.el('div');
    hexWrap.style.cssText = 'display:flex;gap:8px;align-items:center;margin-top:10px';
    var hexIn = App.el('input');
    hexIn.type = 'text';
    hexIn.placeholder = '#0f766e';
    hexIn.style.cssText = 'flex:1;padding:8px;border:1px solid #d7e3e0;border-radius:9px;font-family:ui-monospace,monospace;font-size:13px';
    var hexGo = App.el('button', 'btn', 'Lagao');
    hexGo.onclick = function () {
      var v = String(hexIn.value || '').trim();
      if (!/^#?[0-9a-fA-F]{6}$/.test(v)) { App.toast('Hex code aisa likho: #0f766e'); return; }
      if (v.charAt(0) !== '#') v = '#' + v;
      App.applyColor(which, v);
    };
    hexWrap.appendChild(hexIn); hexWrap.appendChild(hexGo);
    wrap.appendChild(hexWrap);
    var clearBtn = App.el('button', 'btn ghost', 'Rang hatao (koi rang nahi)');
    clearBtn.style.marginTop = '10px';
    clearBtn.onclick = function () { chosen = 'none'; App.applyColor(which, 'none'); };
    wrap.appendChild(clearBtn);
    App.modal({
      title: which === 'fc' ? 'Akshar ka rang' : 'Background rang',
      body: wrap,
      buttons: [
        { label: 'Lagao', kind: 'primary', onClick: function () { if (chosen) App.applyColor(which, chosen); } }
      ]
    });
  };

  App.applyColor = function (which, col) {
    App.pushUndo();
    eachSelected(function (r, c) {
      var s = App.ensureStyle(r, c);
      if (col === 'none') { if (which === 'fc') delete s.fc; else delete s.bg; }
      else if (which === 'fc') s.fc = col; else s.bg = col;
    });
    App.paintAll(); App.save();
    App.toast(col === 'none' ? 'Rang hata diya' : 'Rang lag gaya');
  };

  T.sizeDialog = function () {
    var wrap = App.el('div');
    wrap.appendChild(App.el('p', 'hint', 'Akshar ka size chuno:'));
    var row = App.el('div', 'chip-row');
    [8, 9, 10, 11, 12, 14, 16, 18, 20, 22, 24, 28, 32, 36, 40, 48, 56, 64, 72].forEach(function (n) {
      var b = App.el('button', 'chip', String(n));
      b.onclick = function () { T.applySize(n); };
      row.appendChild(b);
    });
    wrap.appendChild(row);
    var clear = App.el('button', 'btn ghost', 'Normal size (default)');
    clear.style.marginTop = '10px';
    clear.onclick = function () { T.applySize(0); };
    wrap.appendChild(clear);
    App.modal({ title: 'Akshar ka size', body: wrap, buttons: [{ label: 'Band karo', kind: 'ghost' }] });
  };
  T.applySize = function (n) {
    App.pushUndo();
    eachSelected(function (r, c) {
      var s = App.ensureStyle(r, c);
      if (!n) delete s.fs; else s.fs = n;
    });
    App.paintAll(); App.save();
    App.toast(n ? 'Size ' + n + ' lag gaya' : 'Normal size');
  };

  T.alignDialog = function () {
    var wrap = App.el('div');
    wrap.appendChild(App.el('p', 'hint', 'Text kahan rahe?'));
    var row = App.el('div', 'chip-row');
    [['left', 'Baayein'], ['center', 'Beech mein'], ['right', 'Daayein']].forEach(function (p) {
      var b = App.el('button', 'chip', p[1]);
      b.onclick = function () {
        App.pushUndo();
        eachSelected(function (r, c) { App.ensureStyle(r, c).al = p[0]; });
        App.paintAll(); App.save(); App.toast('Align lag gaya');
      };
      row.appendChild(b);
    });
    wrap.appendChild(row);
    App.modal({ title: 'Align', body: wrap, buttons: [{ label: 'Band karo', kind: 'ghost' }] });
  };

  // ---------------- selection data ops ----------------
  T.clearSelection = function () {
    App.pushUndo();
    eachSelected(function (r, c) {
      var cell = App.getCell(r, c);
      var note = cell && cell.note ? String(cell.note) : '';
      App.setRaw(r, c, '');
      // v1.93.2: Excel jaisa - Delete se sirf value jati hai, note bacha rehta hai
      if (note) { var c2 = App.ensureCell(r, c); c2.note = note; }
    });
    App.repaint(); T.syncToolStates();
    App.toast('Saaf ho gaya');
  };

  T.quickSum = function () {
    var rg = App.range();
    var target;
    if (rg.r1 === rg.r2 && rg.c1 === rg.c2) {
      // sum the numeric run above this cell in the same column
      var c = rg.c1, start = null;
      for (var r = rg.r1 - 1; r >= 1; r--) {
        var v = App.valueOf(r, c);
        if (v.kind === 'number') start = r; else break;
      }
      if (start === null) { App.toast('Is column mein upar koi number nahi mila'); return; }
      rg = { r1: start, r2: rg.r1 - 1, c1: c, c2: c };
      target = { r: rg.r1 > 1 ? App.sel.r : App.sel.r, c: c };
      target = { r: rg.r2 + 1, c: c };
    } else {
      target = { r: rg.r2 + 1, c: rg.c1 };
    }
    var f = '=SUM(' + Engine.refStr(rg.c1, rg.r1) + ':' + Engine.refStr(rg.c2, rg.r2) + ')';
    App.pushUndo();
    App.setRaw(target.r, target.c, f);
    App.repaint();
    App.setSel(target.r, target.c);
    App.toast('Jod nikal diya: ' + Engine.refStr(target.c, target.r));
  };

  T.copySelection = function () {
    var rg = App.range();
    var lines = [], matrix = [];
    for (var r = rg.r1; r <= rg.r2; r++) {
      var row = [], mrow = [];
      for (var c = rg.c1; c <= rg.c2; c++) {
        row.push(App.displayText(r, c));
        var cell = App.getCell(r, c);
        mrow.push({
          raw: cell ? (cell.raw == null ? '' : String(cell.raw)) : '',
          style: cell && cell.style ? JSON.parse(JSON.stringify(cell.style)) : {},
          note: cell && cell.note ? String(cell.note) : ''
        });
      }
      lines.push(row.join('\t'));
      matrix.push(mrow);
    }
    var txt = lines.join('\n');
    App.clip = { text: txt, cut: false, range: rg, matrix: matrix };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(txt).then(function () { App.toast('Copy ho gaya'); }, function () { App.toast('Copy ho gaya (sheet ke andar paste karo)'); });
    } else App.toast('Copy ho gaya');
  };

  T.cutSelection = function () {
    T.copySelection();
    App.clip.cut = true;
    App.clip.matrix = App.clip.matrix;
    App.toast('Cut ho gaya - ab paste karo');
  };

  T.pasteFromClipboard = function () {
    // pehle apni sheet ki copy (formula ke saath), phir system clipboard
    if (App.clip && App.clip.matrix) { T.pasteMatrix(); return; }
    if (!navigator.clipboard || !navigator.clipboard.readText) {
      App.toast('Is browser mein paste support nahi - cell par long-press karke paste karo');
      return;
    }
    navigator.clipboard.readText().then(function (txt) {
      if (!txt) { App.toast('Clipboard khaali hai'); return; }
      T.pasteText(txt);
    }, function () {
      App.toast('Clipboard padhne ki permission nahi mili - cell par long-press karke paste karo', 3200);
    });
  };

  // formula ko shift karo: $ wale hisse fixed rehte hain
  function shiftRefs(formula, dRow, dCol) {
    return '=' + formula.slice(1).replace(/(\$?)([A-Za-z]{1,3})(\$?)([0-9]{1,7})/g, function (m, cabs, col, rabs, row) {
      var nc = Engine.colToNum(col) + (cabs ? 0 : dCol);
      var nr = parseInt(row, 10) + (rabs ? 0 : dRow);
      if (nc < 1 || nr < 1) return '#REF!';
      return cabs + Engine.numToCol(nc) + rabs + nr;
    });
  }
  T.shiftRefs = shiftRefs;

  // v1.132.6: transpose me reference ghoomta hai - (dr,dc) -> (dc,dr)
  function transposeRefs(formula, sRow, sCol, tRow, tCol) {
    return '=' + formula.slice(1).replace(/(\$?)([A-Za-z]{1,3})(\$?)([0-9]{1,7})/g, function (m, cabs, col, rabs, row) {
      var c = Engine.colToNum(col), r = parseInt(row, 10);
      if (cabs && rabs) return m;                      // poora absolute - waisa hi
      var relR = r - sRow, relC = c - sCol;
      var nr = rabs ? r : (tRow + relC);
      var nc = cabs ? c : (tCol + relR);
      if (nc < 1 || nr < 1) return '#REF!';
      return cabs + Engine.numToCol(nc) + rabs + nr;
    });
  }

  // Excel/Sheets paste: quoted cell ke andar tab, newline aur "" sambhalta hai (v1.21.0)
  function splitPaste(txt) {
    var s = String(txt == null ? '' : txt).replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    var rows = [], row = [], cell = '', i = 0, n = s.length, quoted = false;
    while (i < n) {
      var ch = s[i];
      if (quoted) {
        if (ch === '"') {
          if (s[i + 1] === '"') { cell += '"'; i += 2; continue; }
          quoted = false; i++; continue;
        }
        cell += ch; i++; continue;
      }
      if (ch === '"' && cell === '') { quoted = true; i++; continue; }
      if (ch === '\t') { row.push(cell); cell = ''; i++; continue; }
      if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; i++; continue; }
      cell += ch; i++;
    }
    row.push(cell);
    rows.push(row);
    return rows;
  }

  T.pasteText = function (txt) {
    // apni copy (sheet ke andar) - formula ke saath paste karo
    if (App.clip && App.clip.matrix && txt === App.clip.text) {
      T.pasteMatrix();
      return;
    }
    var rows = splitPaste(txt);
    if (rows.length && rows[rows.length - 1].length === 1 && rows[rows.length - 1][0] === '') rows.pop();
    App.pushUndo();
    var r0 = App.sel.r, c0 = App.sel.c;
    var needR = r0 + rows.length, needC = c0 + Math.max.apply(null, rows.map(function (l) { return l.length; }));
    var shp = App.sheet();
    if (needR > shp.rows || needC > shp.cols) {
      shp.rows = Math.max(shp.rows, needR + 10);
      shp.cols = Math.max(shp.cols, needC + 2);
      App.buildGrid();
    }
    rows.forEach(function (parts, i) {
      parts.forEach(function (v, j) {
        // 1.82.0: paste par bhi date aur rupaya pehchano (type karne jaisa hi)
        if (!App.setTyped(r0 + i, c0 + j, v)) App.setRaw(r0 + i, c0 + j, v);
      });
    });
    if (App.clip && App.clip.cut) {
      var rg = App.clip.range;
      for (var r = rg.r1; r <= rg.r2; r++) for (var c = rg.c1; c <= rg.c2; c++) App.setRaw(r, c, '');
      App.clip = null;
    }
    App.repaint();
    App.setSel(r0, c0, r0 + rows.length - 1, c0 + Math.max.apply(null, rows.map(function (l) { return l.length; })) - 1);
    App.toast('Paste ho gaya');
  };

  // Excel jaise reference shift: $ wali jagah fixed rehti hai
  function shiftFormula(formula, dRow, dCol) {
    return '=' + formula.slice(1).replace(/(\$?)([A-Za-z]{1,3})(\$?)([0-9]{1,7})/g, function (m, cabs, col, rabs, row) {
      var nc = Engine.colToNum(col) + (cabs ? 0 : dCol);
      var nr = parseInt(row, 10) + (rabs ? 0 : dRow);
      if (nc < 1 || nr < 1) return m;
      return cabs + Engine.numToCol(nc) + rabs + nr;
    });
  }

  T.fillDown = function () {
    var rg = App.range();
    if (rg.r2 <= rg.r1) { App.toast('Pehle 2 ya zyada cell chuno (upar wala bharna hai)'); return; }
    App.pushUndo();
    for (var c = rg.c1; c <= rg.c2; c++) {
      var src = App.getCell(rg.r1, c);
      var srcRaw = src ? src.raw : '';
      var srcStyle = JSON.parse(JSON.stringify(src && src.style || {}));
      for (var r = rg.r1 + 1; r <= rg.r2; r++) {
        // shift relative refs down like Excel does
        var val = srcRaw;
        if (typeof val === 'string' && val.charAt(0) === '=') val = shiftFormula(val, r - rg.r1, 0);
        App.setRaw(r, c, val);
        var st = App.ensureStyle(r, c);
        Object.keys(st).forEach(function (k) { delete st[k]; });
        Object.keys(srcStyle).forEach(function (k) { st[k] = srcStyle[k]; });
      }
    }
    App.repaint();
    App.toast('Neeche bhar diya');
  };

  T.pasteMatrix = function () {
    var clip = App.clip;
    if (!clip || !clip.matrix) return;
    var mR = clip.matrix.length, mC = clip.matrix[0] ? clip.matrix[0].length : 0;
    if (!mR || !mC) return;
    var wasCut = !!clip.cut;
    // 1.74.0: selection clip se badi ho to Excel jaisa tile (repeat) karo
    var selRg = App.range();
    var selR = selRg.r2 - selRg.r1 + 1, selC = selRg.c2 - selRg.c1 + 1;
    var tileR = (!wasCut && selR > mR) ? selR : mR;
    var tileC = (!wasCut && selC > mC) ? selC : mC;
    var tiling = (tileR > mR || tileC > mC);
    var r0 = tiling ? selRg.r1 : App.sel.r, c0 = tiling ? selRg.c1 : App.sel.c;
    var shp = App.sheet();
    var needR = r0 + tileR, needC = c0 + tileC;
    App.pushUndo();
    if (needR > shp.rows || needC > shp.cols) {
      shp.rows = Math.max(shp.rows, needR + 10);
      shp.cols = Math.max(shp.cols, needC + 2);
      App.buildGrid();
    }
    // pehle clip ko local copy me le lo (overlap par data na ude)
    var matrix = clip.matrix.map(function (row) {
      return row.map(function (src) {
        return { raw: src ? src.raw : '', style: JSON.parse(JSON.stringify((src && src.style) || {})), note: (src && src.note) ? String(src.note) : '' };
      });
    });
    // cut hai to pehle source khaali karo, phir destination likho
    if (clip.cut) {
      var rg = clip.range;
      for (var r = rg.r1; r <= rg.r2; r++) for (var c = rg.c1; c <= rg.c2; c++) App.setRaw(r, c, '');
      App.clip = null;
    }
    for (var i = 0; i < tileR; i++) {
      for (var j = 0; j < tileC; j++) {
        var src = matrix[i % mR][j % mC];
        var raw = src.raw;
        // relative shift har tiled cell ke apne source cell se
        var sRow = clip.range.r1 + (i % mR), sCol = clip.range.c1 + (j % mC);
        if (!clip.cut && typeof raw === 'string' && raw.charAt(0) === '=') raw = shiftRefs(raw, (r0 + i) - sRow, (c0 + j) - sCol);
        App.setRaw(r0 + i, c0 + j, raw);
        var st = App.ensureStyle(r0 + i, c0 + j);
        Object.keys(st).forEach(function (k) { delete st[k]; });
        Object.keys(src.style || {}).forEach(function (k) { st[k] = src.style[k]; });
        // v1.93.2: Excel jaisa - paste se note bhi jata hai (source me note ho to)
        if (src.note) {
          var dc2 = App.ensureCell(r0 + i, c0 + j);
          dc2.note = src.note;
        }
      }
    }
    App.repaint();
    App.setSel(r0, c0, r0 + tileR - 1, c0 + tileC - 1);
    App.toast(wasCut ? 'Move ho gaya' : 'Paste ho gaya (formula ke saath)');
  };

  // v1.132.0: PASTE SPECIAL - sirf value / sirf formula / sirf format / ulta (transpose)
  T.pasteSpecialDo = function (mode) {
    var clip = App.clip;
    if (!clip || !clip.matrix || !clip.matrix.length) { App.toast('Pehle koi cell copy karo (Ctrl+C)', 3000); return; }
    var srcRg = clip.range;
    var mR = clip.matrix.length, mC = clip.matrix[0] ? clip.matrix[0].length : 0;
    if (!mR || !mC) return;
    var r0 = App.sel.r, c0 = App.sel.c;
    var shp = App.sheet();
    var outR = (mode === 'transpose') ? mC : mR;
    var outC = (mode === 'transpose') ? mR : mC;
    if (r0 + outR - 1 > shp.rows || c0 + outC - 1 > shp.cols) {
      shp.rows = Math.max(shp.rows, r0 + outR + 10);
      shp.cols = Math.max(shp.cols, c0 + outC + 2);
      App.buildGrid();
    }
    App.pushUndo();
    for (var i = 0; i < outR; i++) {
      for (var j = 0; j < outC; j++) {
        var si = (mode === 'transpose') ? j : i;
        var sj = (mode === 'transpose') ? i : j;
        var src = clip.matrix[si] && clip.matrix[si][sj];
        if (!src) continue;
        var tr = r0 + i, tc = c0 + j;
        var sRow = srcRg.r1 + si, sCol = srcRg.c1 + sj;
        if (mode === 'formats') {
          var stF = App.ensureStyle(tr, tc);
          Object.keys(stF).forEach(function (k) { delete stF[k]; });
          Object.keys(src.style || {}).forEach(function (k) { stF[k] = src.style[k]; });
          continue;
        }
        var raw = '', keepText = false;
        if (mode === 'transpose') {
          raw = src.raw == null ? '' : String(src.raw);
          if (raw.charAt(0) === '=') raw = transposeRefs(raw, sRow, sCol, tr, tc);
          App.setRaw(tr, tc, raw);
          // v1.133.0: text ko text hi rakho ("0012" -> 12 na bane)
          var srcTV = App.getCell(sRow, sCol);
          var srcKV = App.valueOf(sRow, sCol);
          if ((srcTV && srcTV.type === 'text') || (srcKV && srcKV.kind === 'text')) {
            var cTV = App.ensureCell(tr, tc); cTV.type = 'text';
          }
          var stT0 = App.ensureStyle(tr, tc);
          Object.keys(stT0).forEach(function (k) { delete stT0[k]; });
          Object.keys(src.style || {}).forEach(function (k) { stT0[k] = src.style[k]; });
          continue;
        }
        if (mode === 'values') {
          var res = App.valueOf(sRow, sCol);
          if (res && res.kind === 'number') raw = String(res.v);
          else if (res && res.kind === 'bool') raw = res.v ? 'TRUE' : 'FALSE';
          else if (res && res.kind === 'error') raw = '';
          else { raw = (res && res.v != null) ? String(res.v) : ''; keepText = true; }
          // v1.132.5: text ko text hi paste karo (Excel jaisa) - "0012" ka leading zero na jaye
          var srcCellV = App.getCell(sRow, sCol);
          if (srcCellV && srcCellV.type === 'text') keepText = true;
        } else {
          raw = src.raw == null ? '' : String(src.raw);
          if (typeof raw === 'string' && raw.charAt(0) === '=') raw = shiftRefs(raw, tr - sRow, tc - sCol);
          // v1.133.0: formulas mode me bhi text cell text hi rahe
          var srcCellF = App.getCell(sRow, sCol);
          var srcKindF = App.valueOf(sRow, sCol);
          if (raw.charAt(0) !== '=' && ((srcCellF && srcCellF.type === 'text') || (srcKindF && srcKindF.kind === 'text'))) keepText = true;
        }
        App.setRaw(tr, tc, raw);
        if (keepText && raw !== '') {
          var cK = App.ensureCell(tr, tc);
          cK.type = 'text';
        }
        if (mode === 'transpose') {
          var stT = App.ensureStyle(tr, tc);
          Object.keys(stT).forEach(function (k) { delete stT[k]; });
          Object.keys(src.style || {}).forEach(function (k) { stT[k] = src.style[k]; });
        }
      }
    }
    App.recalc(); App.repaint();
    App.setSel(r0, c0, r0 + outR - 1, c0 + outC - 1);
    var lbl = mode === 'values' ? 'Sirf value' : mode === 'formulas' ? 'Sirf formula' : mode === 'formats' ? 'Sirf format' : 'Ulta (transpose)';
    App.toast(lbl + ' paste ho gaya');
  };

  T.pasteSpecialDialog = function () {
    if (!App.clip || !App.clip.matrix) { App.toast('Pehle koi cell copy karo (Ctrl+C)', 3200); return; }
    var wrap = App.el('div');
    var opts = [
      ['values', 'Sirf value', 'Formula hat jayega, jo dikh raha hai wahi rahega'],
      ['formulas', 'Sirf formula', 'Formula rahega, format nahi jayega'],
      ['formats', 'Sirf format', 'Rang / bold / number format, value nahi'],
      ['transpose', 'Ulta (transpose)', 'Row ko column, column ko row']
    ];
    opts.forEach(function (op) {
      var b = App.el('button', 'dbtn');
      var mEl = App.el('span', 'di');
      mEl.textContent = op[0] === 'transpose' ? '\u21c4' : op[0] === 'formats' ? '\u25a6' : op[0] === 'values' ? '123' : '=';
      b.appendChild(mEl);
      var t = App.el('span');
      t.appendChild(App.el('b', null, op[1]));
      t.appendChild(App.el('small', null, op[2]));
      b.appendChild(t);
      b.onclick = function () { App.closeModal(); T.pasteSpecialDo(op[0]); };
      wrap.appendChild(b);
    });
    App.modal({ title: 'Paste special', body: wrap, buttons: [{ label: 'Band karo', kind: 'ghost' }] });
  };
  // v1.132.2: NUMBER / TEXT SAAF - import ya WhatsApp se aaye text-numbers ko asli number banao
  T.cleanNumbers = function () {
    var wrap = App.el('div');
    wrap.appendChild(App.el('p', 'hint', 'Chune hue cell par ye lagega (formula ko chhod kar):'));
    var ops = [
      ['num', 'Text ko number banao', '3,500 / \u20b93,500 / " 3500 " / 45% -> asli number'],
      ['txt', 'Number ko text banao', '0001 jaisa number waisa hi rahe (phone, pincode)'],
      ['apos', 'Apostrophe hatao', "shuru ka ' hata kar value rakho"],
      ['trim', 'Space saaf (trim)', 'aage-peeche aur beech ke extra space hatao']
    ];
    ops.forEach(function (o) {
      var b = App.el('button', 'dbtn');
      b.innerHTML = '<span class="di">' + ICON('edit') + '</span><span><b>' + o[1] + '</b><small>' + o[2] + '</small></span>';
      b.onclick = function () { App.closeModal(); T.cleanApply(o[0]); };
      wrap.appendChild(b);
    });
    App.modal({ title: 'Number / text saaf', body: wrap, buttons: [{ label: 'Band karo', kind: 'ghost' }] });
  };

  T.cleanApply = function (mode) {
    var rg = App.range();
    App.pushUndo();
    var n = 0;
    for (var r = rg.r1; r <= rg.r2; r++) {
      for (var c = rg.c1; c <= rg.c2; c++) {
        var cell = App.getCell(r, c);
        if (!cell || cell.raw == null || cell.raw === '') continue;
        var v = String(cell.raw);
        if (v.charAt(0) === '=') continue;
        if (mode === 'num') {
          var t = v.replace(/^'/, '').replace(/[\u20b9$\u20ac\u00a3\s]/g, '').replace(/,/g, '');
          var pct = /%$/.test(t);
          if (pct) t = t.replace(/%$/, '');
          var neg = /^\(.*\)$/.test(t);
          if (neg) t = t.replace(/^\(|\)$/g, '');
          if (t !== '' && !isNaN(Number(t))) {
            var num = Number(t) * (pct ? 0.01 : 1) * (neg ? -1 : 1);
            App.setRaw(r, c, String(num));
            var cN = App.getCell(r, c); if (cN) delete cN.type;
            n++;
          }
        } else if (mode === 'txt') {
          var cc = App.ensureCell(r, c);
          cc.type = 'text';
          n++;
        } else if (mode === 'apos') {
          if (v.charAt(0) === "'") { App.setRaw(r, c, v.slice(1)); n++; }
        } else if (mode === 'trim') {
          // v1.146.0: aage-peeche aur beech ke extra space saaf (ek click)
          var tv = v.replace(/\s+/g, ' ').trim();
          if (tv !== v) { App.setRaw(r, c, tv); n++; }
        }
      }
    }
    App.recalc(); App.rebuild();
    if (App.save) { try { App.save(); } catch (e) { } }
    App.toast(n ? (n + ' cell saaf ho gaye') : 'Kuch badalne ko nahi mila');
  };

  // v1.132.1: purane entry points (Tools menu + cell menu) ab yahi naya dialog khulte hain
  T.pasteSpecial = T.pasteSpecialDialog;

  // ---------- #1 insert/delete ke baad formula refs theek karo ----------
  // formula ke andar sirf asli cell references badlo (string, function naam aur #REF! ko chhodo)
  function rewriteRefs(src, fn, ownSheet, fnRange) {
    var out = '', i = 0, n = src.length;
    while (i < n) {
      var ch = src[i];
      if (ch === '"') {
        var j = i + 1;
        while (j < n && src[j] !== '"') j++;
        out += src.slice(i, j + 1); i = j + 1; continue;
      }
      if (ch === '#') {
        var em = /^#[A-Z0-9\/]+(!|\?)?/.exec(src.slice(i));
        if (em) { out += em[0]; i += em[0].length; continue; }
      }
      // v1.92.2: range (A1:B2) pehle dekho - delete par range chhoti ho, #REF! sirf poora range mitne par
      if (fnRange) {
        var rm = /^(\$?)([A-Za-z]{1,3})(\$?)([0-9]{1,7})\s*:\s*(\$?)([A-Za-z]{1,3})(\$?)([0-9]{1,7})(?!\w)/.exec(src.slice(i));
        if (rm) {
          var afterR = src.slice(i + rm[0].length).replace(/^\s+/, '');
          var beforeR = i > 0 ? src[i - 1] : '';
          var isFuncR = afterR[0] === '(' || /[A-Za-z0-9_$]/.test(beforeR);
          var p1 = Engine.parseRef(rm[1] + rm[2] + rm[3] + rm[4]);
          var p2 = Engine.parseRef(rm[5] + rm[6] + rm[7] + rm[8]);
          if (!isFuncR && p1 && p2) {
            var qmR = /(?:'([^']+)'|([A-Za-z0-9_\u0900-\u097F]+))!$/.exec(out);
            var rsR = qmR ? (qmR[1] || qmR[2]) : ownSheet;
            var rr = fnRange(Math.min(p1.c, p2.c), Math.min(p1.r, p2.r), Math.max(p1.c, p2.c), Math.max(p1.r, p2.r), rsR);
            if (rr === null) out += '#REF!';
            else out += rm[1] + Engine.numToCol(rr.c1) + rm[3] + rr.r1 + ':' + rm[5] + Engine.numToCol(rr.c2) + rm[7] + rr.r2;
            i += rm[0].length;
            continue;
          }
        }
      }
      var m = /^(\$?)([A-Za-z]{1,3})(\$?)([0-9]{1,7})(?!\w)/.exec(src.slice(i));
      if (m) {
        var after = src.slice(i + m[0].length).replace(/^\s+/, '');
        var before = i > 0 ? src[i - 1] : '';
        var isFunc = after[0] === '(' || /[A-Za-z0-9_$]/.test(before);
        var parsed = Engine.parseRef(m[0]);
        if (!isFunc && parsed) {
          // kis sheet ka ref hai? (Sheet2!A3) warna apni sheet
          var qm = /(?:'([^']+)'|([A-Za-z0-9_\u0900-\u097F]+))!$/.exec(out);
          var refSheet = qm ? (qm[1] || qm[2]) : ownSheet;
          var res = fn(parsed.c, parsed.r, refSheet);
          out += res ? (m[1] + Engine.numToCol(res.c) + m[3] + res.r) : '#REF!';
          i += m[0].length; continue;
        }
      }
      out += ch; i++;
    }
    return out;
  }

  function mapAllFormulas(fn, fnRange) {
    var book = App.book;
    Object.keys(book.sheets).forEach(function (sn) {
      var cells = book.sheets[sn].cells;
      Object.keys(cells).forEach(function (ref) {
        var cell = cells[ref];
        if (!cell || typeof cell.raw !== 'string' || cell.raw.charAt(0) !== '=') return;
        cell.raw = '=' + rewriteRefs(cell.raw.slice(1), fn, sn, fnRange);
        delete cell.ast; delete cell.astSrc;
      });
    });
  }
  T.mapAllFormulas = mapAllFormulas;

  // #2: insert/delete par validation, conditional format, hidden row aur named range bhi khisakna chahiye
  function shiftSheetRanges(sh, sheetName, isRow, at, n, delCount) {
    var mapPos = function (v) {
      if (delCount) {
        if (v >= at && v < at + delCount) return null;
        return v >= at + delCount ? v - delCount : v;
      }
      return v >= at ? v + n : v;
    };
    // hidden rows / columns
    var hk = isRow ? 'hiddenRows' : 'hiddenCols';
    if (sh[hk]) {
      var nh = {};
      Object.keys(sh[hk]).forEach(function (k) {
        var nv = mapPos(+k);
        if (nv != null && nv >= 1) nh[nv] = sh[hk][k];
      });
      sh[hk] = nh;
    }
    // validations (cell refs)
    if (sh.validations) {
      var nv2 = {};
      Object.keys(sh.validations).forEach(function (k) {
        var pr = Engine.parseRef(k);
        if (!pr) return;
        var nrow = isRow ? mapPos(pr.r) : pr.r;
        var ncol = isRow ? pr.c : mapPos(pr.c);
        if (nrow == null || ncol == null) return;
        nv2[Engine.refStr(ncol, nrow)] = sh.validations[k];
      });
      sh.validations = nv2;
    }
    // conditional formatting ranges
    if (sh.cf && sh.cf.length) {
      sh.cf.forEach(function (ru) {
        var g = ru.range;
        if (!g) return;
        var a1 = isRow ? g.r1 : g.c1, a2 = isRow ? g.r2 : g.c2;
        if (delCount) {
          if (a1 >= at && a2 < at + delCount) { ru.range = null; return; }
          if (a1 >= at + delCount) { a1 -= delCount; a2 -= delCount; }
          else if (a2 >= at + delCount) { a2 -= delCount; }
          else if (a2 >= at) { a2 = at - 1; }
        } else {
          if (a1 >= at) { a1 += n; a2 += n; }
          else if (a2 >= at) { a2 += n; }
        }
        if (isRow) { g.r1 = a1; g.r2 = a2; } else { g.c1 = a1; g.c2 = a2; }
      });
      sh.cf = sh.cf.filter(function (ru) { return !!ru.range; });
    }
  }

  function shiftNamedRanges(sheetName, isRow, at, n, delCount) {
    var names = App.book.names || {};
    Object.keys(names).forEach(function (nm) {
      var val = String(names[nm] || '');
      if (!val) return;
      var raw0 = val.replace(/^=/, '');
      var pm = /^\s*(?:'([^']+)'|([A-Za-z0-9_\u0900-\u097F]+))!/.exec(raw0);
      var ownNs = pm ? (pm[1] || pm[2]) : sheetName;
      var next = '=' + rewriteRefs(raw0, function (c, r, refSheet) {
        if (refSheet !== sheetName) return { c: c, r: r };
        if (delCount) {
          if (isRow) {
            if (r >= at && r < at + delCount) return null;
            return { c: c, r: r >= at + delCount ? r - delCount : r };
          }
          if (c >= at && c < at + delCount) return null;
          return { c: c >= at + delCount ? c - delCount : c, r: r };
        }
        if (isRow) return { c: c, r: r >= at ? r + n : r };
        return { c: c >= at ? c + n : c, r: r };
      }, ownNs);
      names[nm] = next.replace(/^=/, '');
    });
  }

  function shiftMerges(isRow, at, n, delCount) {
    Object.keys(App.book.sheets).forEach(function (sn) {
      var sh = App.book.sheets[sn];
      if (!sh.merges || !sh.merges.length) return;
      sh.merges = sh.merges.map(function (m) {
        var a1 = isRow ? m.r1 : m.c1, a2 = isRow ? m.r2 : m.c2;
        if (delCount) {
          if (a1 >= at && a2 < at + delCount) return null;
          if (a1 >= at + delCount) { a1 -= delCount; a2 -= delCount; }
          else if (a2 >= at + delCount) { a2 -= delCount; }
          else if (a2 >= at) { a2 = at - 1; }
        } else {
          if (a1 >= at) { a1 += n; a2 += n; }
          else if (a2 >= at) { a2 += n; }
        }
        if (a2 < a1) return null;
        if (isRow) return { r1: a1, c1: m.c1, r2: a2, c2: m.c2 };
        return { r1: m.r1, c1: a1, r2: m.r2, c2: a2 };
      }).filter(Boolean);
    });
  }

  // ---------------- rows / columns ----------------
  T.insertRows = function (n) {
    if (App.sheet().protect) { App.toast('Sheet locked hai - pehle lock kholo', 2600); return; }
    var sh = App.sheet(), at = App.range().r1;
    var sName = App.book.activeSheet;
    App.pushUndo();
    mapAllFormulas(function (c, r, refSheet) {
      if (refSheet !== sName) return { c: c, r: r };   // doosri sheet ka ref nahi khisakta
      return { c: c, r: r >= at ? r + n : r };
    });
    shiftMerges(true, at, n, 0);
    shiftSheetRanges(sh, sName, true, at, n, 0);
    shiftNamedRanges(sName, true, at, n, 0);
    if (T.shiftBreaks) T.shiftBreaks(sh, true, at, n, false);
    if (T.shiftImages) T.shiftImages(sh, true, at, n, false);
    var newCells = {};
    for (var ref in sh.cells) {
      var p = Engine.parseRef(ref); if (!p) continue;
      var nr = p.r >= at ? p.r + n : p.r;
      newCells[Engine.refStr(p.c, nr)] = sh.cells[ref];
    }
    sh.cells = newCells;
    sh.rows += n;
    var newRH = {};
    Object.keys(sh.rowH).forEach(function (k) {
      var r = +k; newRH[r >= at ? r + n : r] = sh.rowH[k];
    });
    sh.rowH = newRH;
    App.rebuild();
    App.toast(n + ' row jod di');
  };

  T.deleteRows = function (n) {
    if (App.sheet().protect) { App.toast('Sheet locked hai - pehle lock kholo', 2600); return; }
    var sh = App.sheet(), rg = App.range();
    var sNameD = App.book.activeSheet;
    if (sh.rows - n < 10) { App.toast('Itni row delete nahi kar sakte'); return; }
    App.pushUndo();
    if (T.shiftBreaks) T.shiftBreaks(sh, true, rg.r1, (rg.r2 - rg.r1 + 1), true);
    if (T.shiftImages) T.shiftImages(sh, true, rg.r1, (rg.r2 - rg.r1 + 1), true);
    mapAllFormulas(function (c, r, refSheet) {
      if (refSheet !== sNameD) return { c: c, r: r };
      if (r >= rg.r1 && r <= rg.r2) return null;
      return { c: c, r: r > rg.r2 ? r - n : r };
    }, function (c1, r1, c2, r2, refSheet) {
      if (refSheet !== sNameD) return { c1: c1, r1: r1, c2: c2, r2: r2 };
      var nr1 = r1 < rg.r1 ? r1 : (r1 > rg.r2 ? r1 - n : rg.r1);
      var nr2 = r2 < rg.r1 ? r2 : (r2 > rg.r2 ? r2 - n : rg.r1 - 1);
      if (nr2 < nr1) return null;
      return { c1: c1, r1: nr1, c2: c2, r2: nr2 };
    });
    shiftMerges(true, rg.r1, n, n);
    shiftSheetRanges(sh, sNameD, true, rg.r1, n, n);
    shiftNamedRanges(sNameD, true, rg.r1, n, n);
    var newCells = {};
    for (var ref in sh.cells) {
      var p = Engine.parseRef(ref); if (!p) continue;
      if (p.r >= rg.r1 && p.r <= rg.r2) continue;
      var nr = p.r > rg.r2 ? p.r - n : p.r;
      newCells[Engine.refStr(p.c, nr)] = sh.cells[ref];
    }
    sh.cells = newCells;
    sh.rows -= n;
    App.rebuild();
    App.toast('Row delete ho gayi');
  };

  T.insertCols = function (n) {
    if (App.sheet().protect) { App.toast('Sheet locked hai - pehle lock kholo', 2600); return; }
    var sh = App.sheet(), at = App.range().c1;
    var sNameC = App.book.activeSheet;
    App.pushUndo();
    mapAllFormulas(function (c, r, refSheet) {
      if (refSheet !== sNameC) return { c: c, r: r };
      return { c: c >= at ? c + n : c, r: r };
    });
    if (T.shiftBreaks) T.shiftBreaks(sh, false, at, n, false);
    if (T.shiftImages) T.shiftImages(sh, false, at, n, false);
    shiftMerges(false, at, n, 0);
    shiftSheetRanges(sh, sNameC, false, at, n, 0);
    shiftNamedRanges(sNameC, false, at, n, 0);
    var newCells = {};
    for (var ref in sh.cells) {
      var p = Engine.parseRef(ref); if (!p) continue;
      var nc = p.c >= at ? p.c + n : p.c;
      newCells[Engine.refStr(nc, p.r)] = sh.cells[ref];
    }
    sh.cells = newCells;
    sh.cols += n;
    var newCW = {};
    Object.keys(sh.colW).forEach(function (k) { var c = +k; newCW[c >= at ? c + n : c] = sh.colW[k]; });
    sh.colW = newCW;
    App.rebuild();
    App.toast('Column jod diya');
  };

  T.deleteCols = function (n) {
    if (App.sheet().protect) { App.toast('Sheet locked hai - pehle lock kholo', 2600); return; }
    var sh = App.sheet(), rg = App.range();
    var sNameDC = App.book.activeSheet;
    if (sh.cols - n < 5) { App.toast('Itne column delete nahi kar sakte'); return; }
    App.pushUndo();
    if (T.shiftBreaks) T.shiftBreaks(sh, false, rg.c1, (rg.c2 - rg.c1 + 1), true);
    if (T.shiftImages) T.shiftImages(sh, false, rg.c1, (rg.c2 - rg.c1 + 1), true);
    mapAllFormulas(function (c, r, refSheet) {
      if (refSheet !== sNameDC) return { c: c, r: r };
      if (c >= rg.c1 && c <= rg.c2) return null;
      return { c: c > rg.c2 ? c - n : c, r: r };
    }, function (c1, r1, c2, r2, refSheet) {
      if (refSheet !== sNameDC) return { c1: c1, r1: r1, c2: c2, r2: r2 };
      var nc1 = c1 < rg.c1 ? c1 : (c1 > rg.c2 ? c1 - n : rg.c1);
      var nc2 = c2 < rg.c1 ? c2 : (c2 > rg.c2 ? c2 - n : rg.c1 - 1);
      if (nc2 < nc1) return null;
      return { c1: nc1, r1: r1, c2: nc2, r2: r2 };
    });
    shiftMerges(false, rg.c1, n, n);
    shiftSheetRanges(sh, sNameDC, false, rg.c1, n, n);
    shiftNamedRanges(sNameDC, false, rg.c1, n, n);
    var newCells = {};
    for (var ref in sh.cells) {
      var p = Engine.parseRef(ref); if (!p) continue;
      if (p.c >= rg.c1 && p.c <= rg.c2) continue;
      var nc = p.c > rg.c2 ? p.c - n : p.c;
      newCells[Engine.refStr(nc, p.r)] = sh.cells[ref];
    }
    sh.cells = newCells;
    sh.cols -= n;
    App.rebuild();
    App.toast('Column delete ho gaya');
  };

  T.widthDialog = function () {
    var c = App.range().c1, sh = App.sheet();
    var wrap = App.el('div');
    var f = App.el('div', 'field');
    f.appendChild(App.el('label', null, 'Column ' + Engine.numToCol(c) + ' ki chaudai (pixels)'));
    var inp = App.el('input');
    inp.type = 'number'; inp.value = sh.colW[c] || 96; inp.min = 40; inp.max = 400;
    f.appendChild(inp); wrap.appendChild(f);
    wrap.appendChild(App.el('p', 'hint', '96 normal hai. 150 se chauda, 60 se patla.'));
    App.modal({
      title: 'Column chaudai', body: wrap,
      buttons: [{ label: 'Lagao', kind: 'primary', onClick: function () { sh.colW[c] = Math.max(40, Math.min(400, +inp.value || 96)); App.buildGrid(); App.save(); } }]
    });
  };

  T.heightDialog = function () {
    var r = App.range().r1, sh = App.sheet();
    var wrap = App.el('div');
    var f = App.el('div', 'field');
    f.appendChild(App.el('label', null, 'Row ' + r + ' ki unchai (pixels)'));
    var inp = App.el('input');
    inp.type = 'number'; inp.value = sh.rowH[r] || 34; inp.min = 20; inp.max = 200;
    f.appendChild(inp); wrap.appendChild(f);
    App.modal({
      title: 'Row unchai', body: wrap,
      buttons: [{ label: 'Lagao', kind: 'primary', onClick: function () { sh.rowH[r] = Math.max(20, Math.min(200, +inp.value || 34)); App.buildGrid(); App.save(); } }]
    });
  };

  // v1.108.0: freeze UI - kitni row/column fix karni hai, apne aap chuno
  T.freezeDialog = function () {
    var sh = App.sheet();
    var wrap = App.el('div');
    var curR = sh.freezeRowN || (sh.freezeRow ? 1 : 0);
    var curC = sh.freezeColN || (sh.freezeCol ? 1 : 0);
    wrap.appendChild(App.el('p', 'hint', 'Jitni upar ki row aur baayein ke column fix chahiye, chuno. Scroll karte waqt wahi dikhte rahenge.'));
    function numField(label, maxN, cur) {
      var f = App.el('div', 'field');
      f.appendChild(App.el('label', null, label));
      var sel = App.el('select');
      for (var i = 0; i <= maxN; i++) {
        var o = App.el('option', null, i === 0 ? 'koi nahi (0)' : String(i));
        o.value = String(i);
        if (i === cur) o.selected = true;
        sel.appendChild(o);
      }
      f.appendChild(sel);
      wrap.appendChild(f);
      return sel;
    }
    var rowSel = numField('Upar se kitni row fix karein?', 20, curR);
    var colSel = numField('Baayein se kitne column fix karein?', 15, curC);
    var quick = App.el('div', 'chip-row');
    var sSel = App.sel || { r: 1, c: 1 };
    [['Cursor tak (' + Math.max(0, sSel.r - 1) + ' row, ' + Math.max(0, sSel.c - 1) + ' column)', function () {
      rowSel.value = String(Math.max(0, sSel.r - 1)); colSel.value = String(Math.max(0, sSel.c - 1));
    }], ['Pehli row', function () { rowSel.value = '1'; colSel.value = '0'; }],
     ['Pehla column', function () { rowSel.value = '0'; colSel.value = '1'; }]].forEach(function (q) {
      var b = App.el('button', 'chip', q[0]);
      b.onclick = q[1];
      quick.appendChild(b);
    });
    wrap.appendChild(quick);
    wrap.appendChild(App.el('p', 'hint', 'Abhi: ' + (curR ? curR + ' row' : 'koi row nahi') + ', ' + (curC ? curC + ' column' : 'koi column nahi') + ' fix hai.'));
    App.modal({
      title: 'Freeze (row / column fix)', body: wrap,
      buttons: [
        { label: 'Freeze hatayo', kind: 'ghost', onClick: function () {
          App.pushUndo();
          var s1 = App.sheet();
          s1.freezeRow = false; s1.freezeRowN = 0;
          s1.freezeCol = false; s1.freezeColN = 0;
          App.buildGrid(); App.save();
          App.toast('Freeze hata diya');
        } },
        { label: 'Freeze lagao', kind: 'primary', onClick: function () {
          var rr = +rowSel.value, cc = +colSel.value;
          App.pushUndo();
          var s2 = App.sheet();
          s2.freezeRow = rr > 0; s2.freezeRowN = rr;
          s2.freezeCol = cc > 0; s2.freezeColN = cc;
          App.buildGrid(); App.save();
          App.toast((rr || cc) ? ('Freeze: ' + (rr ? rr + ' row' : '') + (rr && cc ? ' + ' : '') + (cc ? cc + ' column' : '') + ' fix') : 'Freeze hata diya');
        } }
      ]
    });
  };

  T.toggleFreeze = function () {
    var sh = App.sheet();
    sh.freezeRow = !sh.freezeRow;
    App.buildGrid(); App.save();
    App.toast(sh.freezeRow ? 'Pehli row ab upar hi rahegi' : 'Freeze band');
  };

  // ---------------- sort ----------------
  T.sortDialog = function () {
    var wrap = App.el('div');
    var used = usedRange();
    wrap.appendChild(App.el('p', 'hint', 'Data ko chadhte (A→Z) ya utarte (Z→A) kram me lagao. 3 level tak sort ho sakta hai.'));
    var hdrRow = App.el('label');
    hdrRow.style.cssText = 'display:flex;gap:8px;align-items:center;margin:2px 0 10px;font-size:13px';
    var hdrCb = App.el('input'); hdrCb.type = 'checkbox'; hdrCb.id = 'sortHdr';
    hdrCb.checked = (App.range().r1 === 1);
    hdrRow.appendChild(hdrCb);
    hdrRow.appendChild(App.el('span', null, 'Pehli row header hai (ise sort mat karo)'));
    wrap.appendChild(hdrRow);
    var colRow = App.el('div', 'chip-row');
    var colB = App.el('button', 'chip');
    colB.textContent = 'Rang ke hisaab se (pehla column)';
    colB.onclick = function () { App.closeModal(); T.sortByColor(); };
    colRow.appendChild(colB);
    wrap.appendChild(colRow);
    var levels = [];
    var box = App.el('div');
    wrap.appendChild(box);
    function addLevel() {
      if (levels.length >= 3) return;
      var row = App.el('div');
      row.style.cssText = 'display:flex;gap:6px;align-items:center;margin-bottom:6px';
      var sel = App.el('select');
      sel.style.cssText = 'flex:1;padding:7px;border:1px solid #d7e3e0;border-radius:9px';
      for (var c = used.c1; c <= used.c2; c++) {
        var head = App.displayText(used.r1, c) || ('Column ' + Engine.numToCol(c));
        var o = App.el('option', null, (levels.length === 0 ? 'Pehle: ' : (levels.length === 1 ? 'Doosre: ' : 'Teesre: ')) + Engine.numToCol(c) + ' - ' + head);
        o.value = String(c);
        if (c === App.sel.c && levels.length === 0) o.selected = true;
        sel.appendChild(o);
      }
      var dirSel = App.el('select');
      dirSel.style.cssText = 'padding:7px;border:1px solid #d7e3e0;border-radius:9px';
      [['asc', 'A→Z'], ['desc', 'Z→A']].forEach(function (d) {
        var o2 = App.el('option', null, d[1]); o2.value = d[0]; dirSel.appendChild(o2);
      });
      var lv = { sel: sel, dir: dirSel, row: row };
      levels.push(lv);
      row.appendChild(sel); row.appendChild(dirSel);
      box.appendChild(row);
      if (levels.length < 3) {
        var more = App.el('button', 'btn ghost', '+ Ek level jodo');
        more.style.marginTop = '2px';
        more.onclick = function () { more.remove(); addLevel(); };
        box.appendChild(more);
      }
    }
    addLevel();
    App.modal({
      title: 'Sort karo', body: wrap,
      buttons: [
        { label: 'Band karo', kind: 'ghost' },
        {
          label: 'Sort karo', kind: 'primary', onClick: function () {
            var specs = levels.map(function (lv) { return { col: +lv.sel.value, dir: lv.dir.value }; });
            var hasHdr = !!hdrCb.checked;
            App.closeModal();
            T.doSortMulti(specs, hasHdr);
          }
        }
      ]
    });
  };;

  function usedRange() {
    var sh = App.sheet(), maxR = 1, maxC = 1;
    for (var ref in sh.cells) {
      var cell = sh.cells[ref];
      if (!cell || !cell.raw) continue;
      var p = Engine.parseRef(ref); if (!p) continue;
      if (p.r > maxR) maxR = p.r;
      if (p.c > maxC) maxC = p.c;
    }
    return { r1: 1, c1: 1, r2: maxR, c2: maxC };
  }
  T.usedRange = usedRange;

  T.doSort = function (col, dir) { T.doSortMulti([{ col: col, dir: dir }]); };
  T.doSortMulti = function (specs, hasHeader) {
    var sh = App.sheet(), rg = App.range();
    var range = (rg.r2 > rg.r1 && (rg.c2 - rg.c1) >= 0) ? rg : usedRange();
    var headerRow = (hasHeader === undefined ? (range.r1 === 1) : !!hasHeader) ? range.r1 : null;
    var start = headerRow ? range.r1 + 1 : range.r1;
    if (start >= range.r2) { App.toast('Sort ke liye data nahi hai'); return; }
    if (!specs || !specs.length) { App.toast('Pehle column chuno'); return; }
    // 1.88.2: merge kiye cell sort nahi ho sakte (Excel/Google Sheets jaisa).
    // Warna merge ke neeche wale cell me value chali jati hai aur row ke A-B aapas me badal jate hain.
    var mlist0 = (sh.merges || []);
    for (var mi0 = 0; mi0 < mlist0.length; mi0++) {
      var mg0 = mlist0[mi0];
      if (mg0.r2 >= start && mg0.r1 <= range.r2 && mg0.c2 >= range.c1 && mg0.c1 <= range.c2) {
        App.toast('Merge kiye cell sort nahi ho sakte - pehle Merge hatao', 3400);
        return;
      }
    }
    App.pushUndo();
    var rows = [];
    for (var r = start; r <= range.r2; r++) {
      var vals = [], styles = [], keys = [];
      for (var c = range.c1; c <= range.c2; c++) {
        var cell = App.getCell(r, c);
        vals.push(cell ? cell.raw : '');
        styles.push(cell && cell.style ? JSON.parse(JSON.stringify(cell.style)) : {});
      }
      specs.forEach(function (sp) { keys.push(sortKey(App.valueOf(r, sp.col))); });
      rows.push({ vals: vals, styles: styles, keys: keys, row: r });
    }
    rows.forEach(function (row) { row.srcRow = row.row; });
    function cmpOne(x, y) {
      var blankX = x === '' || x === null || x === undefined, blankY = y === '' || y === null || y === undefined;
      if (blankX && blankY) return 0;
      if (blankX) return 1;
      if (blankY) return -1;
      if (typeof x === 'number' && typeof y === 'number') return x - y;
      return String(x).localeCompare(String(y), 'hi');
    }
    rows.sort(function (a, b) {
      for (var k = 0; k < specs.length; k++) {
        var kx = a.keys[k], ky = b.keys[k];
        var bx = (kx === '' || kx === null || kx === undefined);
        var by = (ky === '' || ky === null || ky === undefined);
        // 1.81.0 HIGH2: khaali cell hamesha neeche - Z-A (utarta) me bhi, Excel jaisa
        if (bx || by) {
          if (bx && by) continue;
          return bx ? 1 : -1;
        }
        var res = cmpOne(kx, ky);
        if (res !== 0) return specs[k].dir === 'desc' ? -res : res;
      }
      return 0;
    });
    for (var r2 = start; r2 <= range.r2; r2++) for (var c2 = range.c1; c2 <= range.c2; c2++) App.setRaw(r2, c2, '');
    rows.forEach(function (row, idx) {
      var r3 = start + idx;
      var delta = r3 - row.srcRow;
      row.vals.forEach(function (v, j2) {
        var c3 = range.c1 + j2;
        if (v !== '' && v != null) {
          var out = v;
          if (delta && typeof out === 'string' && out.charAt(0) === '=') out = shiftRefs(out, delta, 0);
          App.setRaw(r3, c3, out);
        }
        var st = App.ensureStyle(r3, c3);
        Object.keys(st).forEach(function (k2) { delete st[k2]; });
        Object.keys(row.styles[j2] || {}).forEach(function (k2) { st[k2] = row.styles[j2][k2]; });
      });
    });
    App.rebuild();
    var txt = specs.length > 1 ? (specs.length + ' level se sort ho gaya') : ('Sort ho gaya (' + (specs[0].dir === 'asc' ? 'chadhta' : 'utarta') + ')');
    App.toast(txt);
  };;
  function sortKey(v) {
    if (v.kind === 'number') return v.v;
    if (v.kind === 'blank') return '';
    if (v.kind === 'error') return '';
    return String(v.v == null ? '' : v.v);
  }

  // ---------------- filter ----------------
  T.filterDialog = function () {
    var sh = App.sheet(), used = usedRange();
    var wrap = App.el('div');
    var _fm = filterMap(sh), _fcols = Object.keys(_fm);
    if (_fcols.length) {
      wrap.appendChild(App.el('p', 'hint', 'Abhi in column par filter laga hai (har ek alag hata sakte ho):'));
      _fcols.sort(function (a, b) { return (+a) - (+b); }).forEach(function (k) {
        var f = _fm[k];
        var what = f.values ? f.values.join(', ') : (f.bg !== undefined ? ('rang ' + f.bg) : (f.dateFrom != null || f.dateTo != null ? 'tareekh range' : f.value));
        var rowF = App.el('div');
        rowF.style.cssText = 'display:flex;align-items:center;gap:8px;margin:0 0 6px';
        var lbl = App.el('span', null, Engine.numToCol(+k) + ' = ' + what);
        lbl.style.cssText = 'flex:1;font-size:13px';
        rowF.appendChild(lbl);
        var xb = App.el('button', 'chip', 'Hatao');
        xb.onclick = function () {
          delete filterMap(App.sheet())[+k];
          applyFilter();
          App.closeModal();
          App.toast(Engine.numToCol(+k) + ' ka filter hat gaya');
        };
        rowF.appendChild(xb);
        wrap.appendChild(rowF);
      });
      var off = App.el('button', 'btn ghost', 'Saare filter hatao');
      off.onclick = function () { var m = filterMap(sh); Object.keys(m).forEach(function (k) { delete m[k]; }); applyFilter(); App.closeModal(); App.toast('Saare filter hat gaye'); };
      wrap.appendChild(off);
      wrap.appendChild(App.el('hr'));
    }
    wrap.appendChild(App.el('p', 'hint', 'Ek ya zyada value chuno - sirf wahi rows dikhengi.'));
    var colField = App.el('div', 'field');
    colField.appendChild(App.el('label', null, 'Kis column par filter?'));
    var sel = App.el('select');
    for (var c = used.c1; c <= used.c2; c++) {
      var head = App.displayText(used.r1, c) || ('Column ' + Engine.numToCol(c));
      var o = App.el('option', null, Engine.numToCol(c) + ' - ' + head);
      o.value = String(c);
      if (c === App.sel.c) o.selected = true;
      sel.appendChild(o);
    }
    colField.appendChild(sel); wrap.appendChild(colField);

    var bgRow = App.el('div', 'chip-row');
    function fillColors() {
      bgRow.innerHTML = '';
      var col = +sel.value, seen = {};
      for (var r = used.r1; r <= used.r2; r++) {
        var stc = App.styleOf(r, col) || {};
        var bg = stc.bg || '';
        if (bg && !seen[bg]) {
          seen[bg] = 1;
          var chip = App.el('button', 'chip');
          chip.innerHTML = '<i style="display:inline-block;width:12px;height:12px;border-radius:3px;background:' + bg + ';margin-right:6px;vertical-align:-1px"></i>' + bg;
          chip.onclick = function (color) {
            return function () {
              filterMap(App.sheet())[col] = { col: col, bg: color, headerRow: used.r1 };
              applyFilter(); App.closeModal();
              App.toast('Sirf ' + color + ' rang wali rows dikh rahi hain');
            };
          }(bg);
          bgRow.appendChild(chip);
        }
      }
      if (!bgRow.children.length) bgRow.appendChild(App.el('span', 'hint', 'Is column me koi rang nahi hai'));
    }
    fillColors();
    sel.onchange = function () { fillColors(); };
    wrap.appendChild(App.el('p', 'hint', 'Ya rang se filter karo:'));
    wrap.appendChild(bgRow);

    var valField = App.el('div', 'field');
    valField.appendChild(App.el('label', null, 'Kaunsi values dikhein? (ek se zyada chun sakte ho)'));
    var sWrap = App.el('div');
    sWrap.style.cssText = 'display:flex;gap:6px;margin-bottom:6px';
    var sInp = App.el('input');
    sInp.id = 'filterSearch';
    sInp.placeholder = 'value dhoondo...';
    sInp.style.cssText = 'flex:1;padding:7px;border:1px solid var(--line);border-radius:8px;font-size:13px';
    sInp.oninput = function () { fillValues(); };
    sWrap.appendChild(sInp);
    valField.appendChild(sWrap);
    var list = App.el('div');
    list.style.cssText = 'max-height:180px;overflow:auto;border:1px solid #e3ecea;border-radius:10px;padding:6px';
    valField.appendChild(list);
    wrap.appendChild(valField);
    var checks = [];
    function fillValues() {
      list.innerHTML = '';
      checks = [];
      var col = +sel.value, seen = {}, vals = [], blanks = 0;
      for (var r = used.r1 + 1; r <= used.r2; r++) {
        var t = App.displayText(r, col);
        if (t === '') { blanks++; continue; }
        if (!seen[t]) { seen[t] = 1; vals.push(t); }
      }
      if (blanks) vals.unshift('(Blanks)');
      if (!vals.length) { list.appendChild(App.el('p', 'hint', 'Is column me koi value nahi')); return; }
      var q = String((document.getElementById('filterSearch') || {}).value || '').toLowerCase();
      var shown = q ? vals.filter(function (v) { return String(v).toLowerCase().indexOf(q) >= 0; }) : vals;
      if (!shown.length) { list.appendChild(App.el('p', 'hint', 'Is search se koi value nahi mili')); return; }
      shown.forEach(function (v) {
        var row = App.el('label');
        row.style.cssText = 'display:flex;gap:8px;align-items:center;padding:4px 2px;font-size:13px';
        var cb = App.el('input');
        cb.type = 'checkbox';
        cb.value = v;
        cb.checked = true;
        checks.push(cb);
        row.appendChild(cb);
        row.appendChild(App.el('span', null, v));
        list.appendChild(row);
      });
    }
    sel.onchange = fillValues;
    fillValues();

    // #197: tareekh range se filter
    wrap.appendChild(App.el('p', 'hint', 'Tareekh range se filter (agar column me tareekh hai):'));
    var drow = App.el('div');
    drow.style.cssText = 'display:flex;gap:8px;align-items:center;flex-wrap:wrap';
    var dFrom = App.el('input'); dFrom.type = 'date'; dFrom.style.cssText = 'padding:7px;border:1px solid var(--line);border-radius:9px';
    var dTo = App.el('input'); dTo.type = 'date'; dTo.style.cssText = 'padding:7px;border:1px solid var(--line);border-radius:9px';
    var dGo = App.el('button', 'btn ghost', 'Range lagao');
    dGo.onclick = function () {
      if (!dFrom.value && !dTo.value) { App.toast('Kam se kam ek tareekh chuno'); return; }
      var toSerial = function (s2) { var p2 = String(s2).split('-'); return Math.round((Date.UTC(+p2[0], +p2[1] - 1, +p2[2]) - Date.UTC(1899, 11, 30)) / 86400000); };
      filterMap(sh)[+sel.value] = { col: +sel.value, dateFrom: dFrom.value ? toSerial(dFrom.value) : null, dateTo: dTo.value ? toSerial(dTo.value) : null, headerRow: used.r1 };
      applyFilter(); App.closeModal();
      App.toast('Tareekh range par filter laga');
    };
    drow.appendChild(App.el('span', null, 'Se: ')); drow.appendChild(dFrom);
    drow.appendChild(App.el('span', null, 'Tak: ')); drow.appendChild(dTo); drow.appendChild(dGo);
    wrap.appendChild(drow);

    App.modal({
      title: 'Filter', body: wrap,
      buttons: [
        { label: 'Band karo', kind: 'ghost' },
        {
          label: 'Filter lagao', kind: 'primary', onClick: function () {
            var chosen = checks.filter(function (cb) { return cb.checked; }).map(function (cb) { return cb.value; });
            if (!chosen.length) { App.toast('Kam se kam ek value chuno'); return false; }
            if (chosen.length === checks.length) { delete filterMap(sh)[+sel.value]; }
            else { filterMap(sh)[+sel.value] = { col: +sel.value, values: chosen, headerRow: used.r1 }; }
            applyFilter();
            App.closeModal();
            App.toast(chosen.length === checks.length ? 'Filter hataya' : (chosen.length + ' value par filter laga'));
          }
        }
      ]
    });
  };;

  App.applyFilter = applyFilter;

  // v1.94.0: har column ka apna filter (pehle ek hi column par lag sakta tha)
  function filterMap(sh) {
    if (!sh) return {};
    if (sh.filter && !sh.filters) { sh.filters = {}; sh.filters[sh.filter.col] = sh.filter; sh.filter = null; }
    return sh.filters || (sh.filters = {});
  }
  T.filterCount = function () { var sh = App.sheet(); var m = filterMap(sh); return Object.keys(m).length; };

  function rowKeep(sh, r, f) {
    var t = App.displayText(r, f.col);
    if (f.dateFrom != null || f.dateTo != null) {
      var dv = App.valueOf(r, f.col), serial = null;
      if (dv && dv.kind === 'number') serial = dv.v;
      else {
        var mt = String(App.displayText(r, f.col)).match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})$/);
        if (mt) {
          var yy = +mt[3]; if (yy < 100) yy += 2000;
          serial = Math.round((Date.UTC(yy, +mt[2] - 1, +mt[1]) - Date.UTC(1899, 11, 30)) / 86400000);
        }
      }
      return serial != null && (f.dateFrom == null || serial >= f.dateFrom) && (f.dateTo == null || serial <= f.dateTo);
    }
    if (f.bg !== undefined) {
      var stf = App.styleOf(r, f.col) || {};
      return (stf.bg || '') === f.bg;
    }
    if (f.values) return f.values.indexOf(t) > -1 || (t === '' && f.values.indexOf('(Blanks)') > -1);
    return t === f.value;
  }

  function applyFilter() {
    var sh = App.sheet();
    var fl = filterMap(sh);
    var cols = Object.keys(fl).map(Number);
    var headerRow = cols.length ? (fl[cols[0]].headerRow || 1) : 1;
    var trs = App.$('#gridBody').rows;
    for (var i = 0; i < trs.length; i++) {
      var r = +(trs[i].getAttribute('data-r') || 0);
      if (!r) continue;
      var hide = false;
      if (cols.length && r !== headerRow) {
        var any = false;
        for (var c = 1; c <= sh.cols; c++) if (App.displayText(r, c) !== '') { any = true; break; }
        if (any) {
          for (var k = 0; k < cols.length; k++) {
            if (!rowKeep(sh, r, fl[cols[k]])) { hide = true; break; }
          }
        }
      }
      trs[i].classList.toggle('filtered-out', hide);
    }
    // v1.94.1: header par turant nishaan (buildGrid ka intezar nahi)
    var ths = document.querySelectorAll('#grid thead th.colhead');
    for (var t2 = 0; t2 < ths.length; t2++) {
      var cc2 = +ths[t2].getAttribute('data-c');
      if (!cc2) continue;
      ths[t2].classList.toggle('hasfilter', !!fl[cc2]);
    }
    App.save();
  }
  T.applyFilter = applyFilter;

  // ---------------- find & replace ----------------
  T.findReplace = function () {
    var wrap = App.el('div');
    var f1 = App.el('div', 'field');
    f1.appendChild(App.el('label', null, 'Kya dhoondna hai?'));
    var find = App.el('input'); find.type = 'text'; find.placeholder = 'jaise: Gopal ya 250';
    f1.appendChild(find); wrap.appendChild(f1);
    var f2 = App.el('div', 'field');
    f2.appendChild(App.el('label', null, 'Isse badalna hai (khaali chhodo to sirf dhoondega)'));
    var rep = App.el('input'); rep.type = 'text'; rep.placeholder = 'nayi value';
    f2.appendChild(rep); wrap.appendChild(f2);
    var optRow = App.el('label');
    optRow.style.cssText = 'display:flex;gap:8px;align-items:center;margin:2px 0 4px;font-size:13px';
    var caseCb = App.el('input'); caseCb.type = 'checkbox'; caseCb.id = 'frCase';
    optRow.appendChild(caseCb);
    optRow.appendChild(App.el('span', null, 'Bade-chhote akshar ka farak rakho (case sensitive)'));
    wrap.appendChild(optRow);
    var allRow = App.el('label');
    allRow.style.cssText = 'display:flex;gap:8px;align-items:center;margin:2px 0 8px;font-size:13px';
    var allCb = App.el('input'); allCb.type = 'checkbox'; allCb.id = 'frAll';
    allRow.appendChild(allCb);
    allRow.appendChild(App.el('span', null, 'Saari sheets me dhoondo'));
    wrap.appendChild(allRow);
    wrap.appendChild(App.el('p', 'hint', 'Bina tick kiye sirf is sheet me dhoondta hai.'));
    App.modal({
      title: 'Dhoondo aur badlo', body: wrap,
      buttons: [
        {
          label: 'Dhoondo', kind: 'ghost', keepOpen: true, onClick: function () { T.findNext(find.value, { caseSensitive: caseCb.checked, allSheets: allCb.checked }); }
        },
        {
          label: 'Sab badlo', kind: 'primary', onClick: function () {
            if (!find.value) { App.toast('Pehle likho kya dhoondna hai'); return false; }
            if (!rep.value) { App.toast('Badalne wali value likho'); return false; }
            var n = T.replaceAll(find.value, rep.value, { caseSensitive: caseCb.checked, allSheets: allCb.checked });
            App.toast(n + ' cell badal diye' + (allCb.checked ? ' (saari sheets)' : ''));
          }
        }
      ]
    });
  };

  T.findNext = function (q, opts) {
    if (!q) { App.toast('Kuch likho dhoondne ke liye'); return; }
    opts = opts || {};
    var startPos = App.sel.r * 1000 + App.sel.c;
    var hits = [], qq = opts.caseSensitive ? String(q) : String(q).toLowerCase();
    var names = opts.allSheets ? App.book.order.slice() : [App.book.activeSheet];
    names.forEach(function (sn, si) {
      var cells = (App.book.sheets[sn] || {}).cells || {};
      for (var ref in cells) {
        var cell = cells[ref];
        if (!cell || !cell.raw) continue;
        var hay = opts.caseSensitive ? String(cell.raw) : String(cell.raw).toLowerCase();
        if (hay.indexOf(qq) >= 0) {
          var p = Engine.parseRef(ref); if (!p) continue;
          hits.push({ sheet: sn, r: p.r, c: p.c, pos: si * 100000000 + p.r * 1000 + p.c });
        }
      }
    });
    if (!hits.length) { App.toast('"' + q + '" kahin nahi mila'); return; }
    hits.sort(function (a, b) { return a.pos - b.pos; });
    var next = null;
    for (var i = 0; i < hits.length; i++) if (hits[i].pos > startPos) { next = hits[i]; break; }
    if (!next) next = hits[0];
    if (next.sheet !== App.book.activeSheet) App.setSheet(next.sheet);
    App.setSel(next.r, next.c);
    App.toast('Mil gaya: ' + (opts.allSheets ? next.sheet + '!' : '') + Engine.refStr(next.c, next.r) + ' (' + hits.length + ' jagah)');
  };

  T.replaceAll = function (q, rep, opts) {
    opts = opts || {};
    var n = 0;
    App.pushUndo();
    var names = opts.allSheets ? App.book.order.slice() : [App.book.activeSheet];
    names.forEach(function (sn) {
      var cells = (App.book.sheets[sn] || {}).cells || {};
      for (var ref in cells) {
        var cell = cells[ref];
        if (!cell || !cell.raw) continue;
        var raw = String(cell.raw);
        var re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), opts.caseSensitive ? 'g' : 'gi');
        if (re.test(raw)) {
          cell.raw = raw.replace(re, rep);
          delete cell.ast; delete cell.astSrc;
          n++;
        }
      }
    });
    App.repaint();
    return n;
  };

  // ---------------- navigation dialogs ----------------
  T.sortByColor = function () {
    var sh = App.sheet(), rg = usedRange();
    if (!rg) { App.toast('Pehle data likho'); return; }
    var rows = [], order = {}, seq = 0;
    for (var r = rg.r1; r <= rg.r2; r++) {
      var st = App.styleOf(r, rg.c1) || {};
      var bg = st.bg || '';
      if (!(bg in order)) order[bg] = seq++;
      var line = [];
      for (var c = rg.c1; c <= rg.c2; c++) {
        var cell = App.getCell(r, c);
        line.push(cell ? JSON.parse(JSON.stringify(cell)) : null);
      }
      rows.push({ bg: bg, line: line });
    }
    if (seq < 2) { App.toast('Ek hi rang hai - pehle cells ko rang do'); return; }
    rows.sort(function (a, b) { return order[a.bg] - order[b.bg]; });
    for (var k = 0; k < rows.length; k++) {
      var rr = rg.r1 + k;
      for (var c2 = rg.c1; c2 <= rg.c2; c2++) {
        var v = rows[k].line[c2 - rg.c1];
        var ref = Engine.refStr(c2, rr);
        if (v) sh.cells[ref] = v; else delete sh.cells[ref];
      }
    }
    App.save(); App.recalc(); App.paintAll();
    App.toast('Rang ke hisaab se sort ho gaya (' + seq + ' rang)');
  };

  T.viewDialog = function () {
    var sh = App.sheet();
    sh.views = sh.views || [];
    var wrap = App.el('div');
    wrap.appendChild(App.el('p', 'hint', 'Abhi ka view (freeze, chhupi row/column, chaudai) naam se save karo - baad me ek tap se wapas.'));
    var f = App.el('div', 'field');
    f.appendChild(App.el('label', null, 'View ka naam'));
    var inp = App.el('input'); inp.type = 'text'; inp.placeholder = 'jaise: sirf total wala view';
    inp.style.cssText = 'width:100%;padding:8px;border:1px solid #d7e3e0;border-radius:9px;font-size:13.5px';
    f.appendChild(inp); wrap.appendChild(f);
    var saveB = App.el('button', 'btn', 'Ye view save karo');
    saveB.onclick = function () {
      var name = (inp.value || '').trim() || ('View ' + (sh.views.length + 1));
      sh.views.push({
        name: name,
        freezeRow: !!sh.freezeRow, freezeCol: !!sh.freezeCol,
        colW: JSON.parse(JSON.stringify(sh.colW || {})),
        rowH: JSON.parse(JSON.stringify(sh.rowH || {})),
        hiddenRows: JSON.parse(JSON.stringify(sh.hiddenRows || {})),
        hiddenCols: JSON.parse(JSON.stringify(sh.hiddenCols || {}))
      });
      App.save(); App.closeModal();
      App.toast('View save ho gaya: ' + name);
    };
    wrap.appendChild(saveB);
    if (sh.views.length) {
      wrap.appendChild(App.el('hr'));
      sh.views.forEach(function (v, i) {
        var b = App.el('button', 'dbtn');
        var t2 = App.el('span');
        t2.appendChild(App.el('b', null, v.name));
        t2.appendChild(App.el('small', null, 'freeze ' + (v.freezeRow ? 'row ' : '') + (v.freezeCol ? 'column' : '') + (v.freezeRow || v.freezeCol ? '' : 'nahi')));
        b.appendChild(App.el('span', 'di', ''));
        b.appendChild(t2);
        b.onclick = function () {
          sh.freezeRow = !!v.freezeRow; sh.freezeCol = !!v.freezeCol;
          sh.colW = JSON.parse(JSON.stringify(v.colW || {}));
          sh.rowH = JSON.parse(JSON.stringify(v.rowH || {}));
          sh.hiddenRows = JSON.parse(JSON.stringify(v.hiddenRows || {}));
          sh.hiddenCols = JSON.parse(JSON.stringify(v.hiddenCols || {}));
          App.closeModal(); App.save(); App.buildGrid(); App.paintAll();
          App.toast('View wapas: ' + v.name);
        };
        wrap.appendChild(b);
      });
      var delB = App.el('button', 'btn ghost', 'Saare view delete karo');
      delB.onclick = function () { sh.views = []; App.save(); App.closeModal(); App.toast('Saare view delete'); };
      wrap.appendChild(delB);
    }
    App.modal({ title: 'Custom views', body: wrap, buttons: [{ label: 'Band karo', kind: 'ghost' }] });
  };

  T.gotoSpecial = function () {
    var rg = usedRange();
    var kinds = [
      ['Khaali cell', function (cell) { return !cell || !String(cell.raw || '').trim(); }],
      ['Formula wale cell', function (cell) { return cell && String(cell.raw || '').charAt(0) === '='; }],
      ['Number wale cell', function (cell) { var r = String((cell || {}).raw || ''); return r && !isNaN(Number(r)); }],
      ['Text wale cell', function (cell) { var r = String((cell || {}).raw || ''); return r && isNaN(Number(r)) && r.charAt(0) !== '='; }]
    ];
    var wrap = App.el('div');
    wrap.appendChild(App.el('p', 'hint', 'Data ke andar kaunse cell kaise hain - list dekho aur seedha wahan jao.'));
    kinds.forEach(function (k) {
      var found = [];
      for (var r = rg.r1; r <= rg.r2; r++) {
        for (var c = rg.c1; c <= rg.c2; c++) {
          if (k[1](App.getCell(r, c))) found.push({ r: r, c: c });
        }
      }
      var b = App.el('button', 'dbtn');
      var t2 = App.el('span');
      t2.appendChild(App.el('b', null, k[0]));
      t2.appendChild(App.el('small', null, found.length + ' cell mile'));
      b.appendChild(App.el('span', 'di', ''));
      b.appendChild(t2);
      b.onclick = function () {
        if (!found.length) { App.toast('Kuch nahi mila'); return; }
        App.closeModal();
        App.setSel(found[0].r, found[0].c);
        var olds = document.querySelectorAll('#gridBody .audit-mark');
        for (var oi = 0; oi < olds.length; oi++) olds[oi].classList.remove('audit-mark');
        found.slice(0, 500).forEach(function (f2) { var td = App.cellTd(f2.r, f2.c); if (td) td.classList.add('audit-mark'); });
        App.toast(found.length + ' cell mile - pehla ' + Engine.refStr(found[0].c, found[0].r) + ' khol diya');
      };
      wrap.appendChild(b);
    });
    App.modal({ title: 'Khaas cell dhoondo (Go To Special)', body: wrap, buttons: [{ label: 'Band karo', kind: 'ghost' }] });
  };

  T.gotoDialog = function () {
    var wrap = App.el('div');
    var f = App.el('div', 'field');
    f.appendChild(App.el('label', null, 'Cell ya range likho (jaise A1 ya A1:C10)'));
    var inp = App.el('input'); inp.type = 'text'; inp.value = Engine.refStr(App.sel.c, App.sel.r);
    f.appendChild(inp); wrap.appendChild(f);
    App.modal({
      title: 'Kahaan jaana hai?', body: wrap,
      buttons: [{
        label: 'Jao', kind: 'primary', onClick: function () {
          var m = /^\s*([A-Za-z]{1,3})(\d{1,7})(?::\s*([A-Za-z]{1,3})(\d{1,7}))?\s*$/.exec(inp.value || '');
          if (!m) { App.toast('A1 jaisa likho'); return false; }
          var c1 = Engine.colToNum(m[1]), r1 = +m[2];
          if (m[3]) App.setSel(r1, c1, +m[4], Engine.colToNum(m[3]));
          else App.setSel(r1, c1);
        }
      }]
    });
  };

  T.linkDialog = function () {
    var s = App.sel;
    var cell = App.getCell(s.r, s.c) || {};
    var wrap = App.el('div');
    wrap.appendChild(App.el('p', 'hint', 'Link sirf is cell par lagta hai. Ctrl+click se link khulega. Khaali chhod kar hatao.'));
    var f = App.el('div', 'field');
    f.appendChild(App.el('label', null, 'Link (https://... ya mailto:)'));
    var inp = App.el('input'); inp.type = 'text'; inp.value = cell.link || ''; inp.placeholder = 'https://example.com';
    inp.style.cssText = 'width:100%;padding:8px;border:1px solid #d7e3e0;border-radius:9px;font-size:13.5px';
    f.appendChild(inp); wrap.appendChild(f);
    var row = App.el('div', 'chip-row');
    var openB = App.el('button', 'chip'); openB.textContent = 'Link kholo';
    openB.onclick = function () { if (cell.link) window.open(cell.link, '_blank', 'noopener'); App.closeModal(); };
    row.appendChild(openB); wrap.appendChild(row);
    App.modal({
      title: 'Link - ' + Engine.refStr(s.c, s.r), body: wrap,
      buttons: [
        { label: 'Lagao', kind: 'primary', onClick: function () {
            var v = (inp.value || '').trim();
            var c2 = App.ensureCell(s.r, s.c);
            if (!v) { delete c2.link; App.toast('Link hata diya'); }
            else { c2.link = v; App.toast('Link lag gaya - Ctrl+click se khulega'); }
            App.save(); App.paintAll(); return false;
          } },
        { label: 'Band karo', kind: 'ghost' }
      ]
    });
    setTimeout(function () { inp.focus(); inp.select(); }, 60);
  };

  T.noteDialog = function () {
    var s = App.sel;
    var cell = App.getCell(s.r, s.c) || {};
    var wrap = App.el('div');
    wrap.appendChild(App.el('p', 'hint', 'Note sirf tumhe dikhta hai (tooltip mein). Khaali chhod kar hatao.'));
    var ta = App.el('textarea');
    ta.value = cell.note || '';
    ta.rows = 4;
    ta.style.cssText = 'width:100%;padding:8px;border:1px solid #d7e3e0;border-radius:9px;font-size:13.5px;font-family:inherit';
    wrap.appendChild(ta);
    App.modal({
      title: 'Note - ' + Engine.refStr(s.c, s.r), body: wrap,
      buttons: [
        { label: 'Rakho', kind: 'primary', onClick: function () {
            var v = (ta.value || '').trim();
            var c2 = App.ensureCell(s.r, s.c);
            if (!v) { delete c2.note; App.toast('Note hata diya'); }
            else { c2.note = v; App.toast('Note lag gaya (cell ke kone par nishaan)'); }
            App.save(); App.paintAll(); return true;
          } },
        { label: 'Band karo', kind: 'ghost' }
      ]
    });
    setTimeout(function () { ta.focus(); }, 60);
  };

  // v1.93.1: saare note ek jagah (kaunse cell me kya likha hai)
  T.notesList = function () {
    var sh = App.sheet();
    var wrap = App.el('div');
    var found = [];
    Object.keys(sh.cells).forEach(function (ref) {
      var c = sh.cells[ref];
      if (c && c.note) found.push({ ref: ref, note: String(c.note) });
    });
    found.sort(function (a, b) {
      var pa = Engine.parseRef(a.ref), pb = Engine.parseRef(b.ref);
      return pa.r - pb.r || pa.c - pb.c;
    });
    if (!found.length) {
      wrap.appendChild(App.el('p', 'hint', 'Is sheet me abhi koi note nahi hai. Kisi cell par right-click / long-press karke "Note likho" chuno.'));
    } else {
      wrap.appendChild(App.el('p', 'hint', found.length + ' note mile. Kisi par tap karo to us cell par chale jaoge.'));
      found.forEach(function (f) {
        var row = App.el('button', 'chip');
        row.style.cssText = 'display:block;width:100%;text-align:left;margin:0 0 6px;padding:9px 11px;white-space:normal;line-height:1.35';
        // v1.98.0: multi-line note list me pehli line + "..." (poora text tooltip me)
        var nlLines = f.note.split('\n');
        var nlFirst = String(nlLines[0] || '').trim();
        var nlMore = nlLines.length > 1 ? ' \u2026' : '';
        row.textContent = f.ref + ' - ' + nlFirst + nlMore;
        row.title = f.note;
        row.onclick = function () {
          var pr = Engine.parseRef(f.ref);
          App.closeModal();
          App.setSel(pr.r, pr.c);
          App.toast('Cell ' + f.ref + ' par aa gaye');
        };
        wrap.appendChild(row);
      });
    }
    App.modal({ title: 'Saare note - ' + sh.name, body: wrap, buttons: [{ label: 'Band karo', kind: 'ghost' }] });
  };

  // v1.131.0: spill ko value banao / hatao
  T.spillFreeze = function () {
    var r = App.sel.r, c = App.sel.c, cell = App.getCell(r, c);
    if (!cell || !cell.spill) return;
    var res = App.valueOf(r, c);
    var mm0 = res && (res.spillV || (Array.isArray(res.v) ? res.v : null));
    var first = '';
    if (mm0 && mm0.length) first = Array.isArray(mm0[0]) ? mm0[0][0] : mm0[0];
    else if (res && !Array.isArray(res.v)) first = res.v;
    App.pushUndo();
    var sh = App.sheet(), aref = Engine.refStr(c, r);
    Object.keys(sh.cells).forEach(function (k) {
      var cc = sh.cells[k];
      if (cc && cc.spillOf === aref) delete cc.spillOf;
    });
    App.setRaw(r, c, (first === null || first === undefined) ? '' : String(first));
    delete cell.spill;
    App.recalc(); App.paintAll();
    if (App.save) { try { App.save(); } catch (e) { } }
    App.toast('Spill value ban gaya - ab sab aam cell hain', 3000);
  };
  T.spillClear = function () {
    var r = App.sel.r, c = App.sel.c, cell = App.getCell(r, c);
    if (!cell || !cell.spill) return;
    App.pushUndo();
    var sh = App.sheet(), aref = Engine.refStr(c, r);
    Object.keys(sh.cells).forEach(function (k) {
      var cc = sh.cells[k];
      if (cc && cc.spillOf === aref) delete sh.cells[k];
    });
    App.setRaw(r, c, '');
    delete cell.spill;
    App.recalc(); App.paintAll();
    if (App.save) { try { App.save(); } catch (e) { } }
    App.toast('Spill hata diya', 2500);
  };

  T.cellMenu = function () {
    var wrap = App.el('div');
    var items = [
      [ICON('edit'), 'Is cell ko badlo', 'Double tap ya F2', function () { App.beginEdit(); }],
      [ICON('copy'), 'Copy karo', 'Ctrl+C', function () { T.copySelection(); }],
      [ICON('cut'), 'Cut karo', 'Ctrl+X', function () { T.cutSelection(); }],
      [ICON('paste'), 'Paste special', 'Sirf value / formula / format / ulta', function () { T.pasteSpecialDialog(); }],
      [ICON('edit'), 'Number/text saaf karo', 'Text ko number / number ko text', function () { T.cleanNumbers(); }],
      [ICON('clear'), 'Saaf karo', 'Delete', function () { T.clearSelection(); }],
      [ICON('sum'), 'Jod nikaalo (SUM)', 'Upar ke number ka total', function () { T.quickSum(); }],
      [ICON('file'), 'Link jodo', 'Ctrl+K', function () { T.linkDialog(); }],
      [ICON('edit'), 'Note likho', 'Sirf tumhe dikhega', function () { T.noteDialog(); }],
      [ICON('plus'), 'Upar row jodo', '', function () { T.insertRows(1); }],
      [ICON('minus'), 'Row delete karo', '', function () { T.deleteRows(1); }],
      [ICON('plus'), 'Column jodo', '', function () { T.insertCols(1); }],
      [ICON('minus'), 'Column delete karo', '', function () { T.deleteCols(1); }]
    ];
    var selCell131 = App.getCell(App.sel.r, App.sel.c);
    if (selCell131 && selCell131.spill) {
      if (selCell131.spill.conflict) {
        items.push([ICON('clear'), 'Spill nahi ho paya (#SPILL!)', (selCell131.spill.at || 'aas-paas ka cell') + ' bhara hua hai', function () { App.toast('Spill ke raste me ' + (selCell131.spill.at || 'cell') + ' bhara hua hai - use khaali karo ya formula chhota karo', 4200); }]);
      } else {
        items.push([ICON('copy'), 'Spill ko value bana do', (selCell131.spill.rows * selCell131.spill.cols) + ' cell bhare hain', function () { T.spillFreeze(); }]);
        items.push([ICON('clear'), 'Spill hatao', 'Formula aur bhare cell saaf', function () { T.spillClear(); }]);
      }
    }
    items.forEach(function (it) {
      var b = App.el('button', 'dbtn');
      var mEl = App.el('span', 'di');
      if (/^</.test(String(it[0]))) mEl.innerHTML = it[0]; else mEl.textContent = it[0];
      b.appendChild(mEl);
      var t = App.el('span');
      t.appendChild(App.el('b', null, it[1]));
      if (it[2]) t.appendChild(App.el('small', null, it[2]));
      b.appendChild(t);
      b.onclick = function () { App.closeModal(); it[3](); };
      wrap.appendChild(b);
    });
    App.modal({ title: 'Cell: ' + Engine.refStr(App.sel.c, App.sel.r), body: wrap, buttons: [{ label: 'Band karo', kind: 'ghost' }] });
  };

  T.colMenu = function (c) {
    var wrap = App.el('div');
    var items = [
      [ICON('plus'), 'Baayein naya column jodo', '', function () { T.insertCols(1); }],
      [ICON('minus'), 'Ye column delete karo', '', function () { T.deleteCols(1); }],
      [ICON('colWidth'), 'Chaudai badlo', '', function () { T.widthDialog(); }],
      [ICON('minus'), 'Is column se sort karo', '', function () { T.sortDialog(); }],
      [ICON('filter'), 'Is column par filter', '', function () { T.filterDialog(); }]
    ];
    items.forEach(function (it) {
      var b = App.el('button', 'dbtn');
      var mEl = App.el('span', 'di');
      if (/^</.test(String(it[0]))) mEl.innerHTML = it[0]; else mEl.textContent = it[0];
      b.appendChild(mEl);
      var t = App.el('span'); t.appendChild(App.el('b', null, it[1])); b.appendChild(t);
      b.onclick = function () { App.closeModal(); it[3](); };
      wrap.appendChild(b);
    });
    App.modal({ title: 'Column ' + Engine.numToCol(c), body: wrap, buttons: [{ label: 'Band karo', kind: 'ghost' }] });
  };

  T.rowMenu = function (r) {
    var wrap = App.el('div');
    var items = [
      [ICON('plus'), 'Upar nayi row jodo', '', function () { T.insertRows(1); }],
      [ICON('minus'), 'Ye row delete karo', '', function () { T.deleteRows(1); }],
      [ICON('rowHeight'), 'Unchai badlo', '', function () { T.heightDialog(); }]
    ];
    items.forEach(function (it) {
      var b = App.el('button', 'dbtn');
      var mEl = App.el('span', 'di');
      if (/^</.test(String(it[0]))) mEl.innerHTML = it[0]; else mEl.textContent = it[0];
      b.appendChild(mEl);
      var t = App.el('span'); t.appendChild(App.el('b', null, it[1])); b.appendChild(t);
      b.onclick = function () { App.closeModal(); it[3](); };
      wrap.appendChild(b);
    });
    App.modal({ title: 'Row ' + r, body: wrap, buttons: [{ label: 'Band karo', kind: 'ghost' }] });
  };

  // ---------------- sheets ----------------
  T.addSheet = function () {
    var wrap = App.el('div');
    var f = App.el('div', 'field');
    f.appendChild(App.el('label', null, 'Nayi sheet ka naam'));
    var n = 1;
    while (App.book.sheets['Sheet' + n]) n++;
    var inp = App.el('input'); inp.type = 'text'; inp.value = 'Sheet' + n;
    f.appendChild(inp); wrap.appendChild(f);
    App.modal({
      title: 'Nayi sheet', body: wrap,
      buttons: [{
        label: 'Banao', kind: 'primary', onClick: function () {
          var name = (inp.value || 'Sheet' + n).trim().slice(0, 24) || ('Sheet' + n);
          if (App.book.sheets[name]) { App.toast('Ye naam pehle se hai'); return false; }
          App.pushUndo();
          App.book.sheets[name] = { name: name, rows: 120, cols: 20, cells: {}, colW: {}, rowH: {}, freezeRow: false, filter: null };
          App.book.order.push(name);
          App.book.activeSheet = name;
          App.sel = { r: 1, c: 1, r2: 1, c2: 1 };
          App.buildGrid(); App.renderSheetTabs(); App.save();
          App.toast('Sheet "' + name + '" ban gayi');
        }
      }]
    });
  };

  T.renameSheet = function () {
    var cur = App.book.activeSheet;
    var wrap = App.el('div');
    var f = App.el('div', 'field');
    f.appendChild(App.el('label', null, 'Naya naam'));
    var inp = App.el('input'); inp.type = 'text'; inp.value = cur;
    f.appendChild(inp); wrap.appendChild(f);
    App.modal({
      title: 'Sheet ka naam badlo', body: wrap,
      buttons: [{
        label: 'Badlo', kind: 'primary', onClick: function () {
          var name = (inp.value || '').trim().slice(0, 24);
          if (!name) { App.toast('Naam khaali nahi ho sakta'); return false; }
          if (name !== cur && App.book.sheets[name]) { App.toast('Ye naam pehle se hai'); return false; }
          App.pushUndo();
          var sh = App.book.sheets[cur];
          // formulas me purana sheet naam -> naya (space ho to quotes)
          var oldQ = /[^A-Za-z0-9_]/.test(cur) ? "'" + cur.replace(/'/g, "''") + "'!" : cur + '!';
          var newQ = /[^A-Za-z0-9_]/.test(name) ? "'" + name.replace(/'/g, "''") + "'!" : name + '!';
          Object.keys(App.book.sheets).forEach(function (sn) {
            var shx = App.book.sheets[sn];
            if (!shx || !shx.cells) return;
            Object.keys(shx.cells).forEach(function (ref) {
              var cell = shx.cells[ref];
              if (cell && typeof cell.raw === 'string' && cell.raw.charAt(0) === '=' && cell.raw.indexOf(oldQ) >= 0) {
                cell.raw = cell.raw.split(oldQ).join(newQ);
              }
            });
          });
          sh.name = name;
          delete App.book.sheets[cur];
          App.book.sheets[name] = sh;
          App.book.order = App.book.order.map(function (x) { return x === cur ? name : x; });
          App.book.activeSheet = name;
          App.renderSheetTabs(); App.save();
          App.toast('Naam badal gaya: ' + name);
        }
      }]
    });
  };

  T.deleteSheet = function () {
    if (App.book.order.length < 2) { App.toast('Aakhri sheet delete nahi kar sakte'); return; }
    var cur = App.book.activeSheet;
    var wrap = App.el('div');
    wrap.appendChild(App.el('p', 'hint', 'Poori sheet "' + cur + '" delete ho jayegi. Undo se wapas aa sakti hai.'));
    App.modal({
      title: 'Sheet delete karein?', body: wrap,
      buttons: [
        { label: 'Nahi', kind: 'ghost' },
        {
          label: 'Haan, delete karo', kind: 'danger', onClick: function () {
            App.pushUndo();
            delete App.book.sheets[cur];
            App.book.order = App.book.order.filter(function (x) { return x !== cur; });
            App.book.activeSheet = App.book.order[0];
            App.sel = { r: 1, c: 1, r2: 1, c2: 1 };
            App.buildGrid(); App.renderSheetTabs(); App.save();
            App.toast('Sheet delete ho gayi');
          }
        }
      ]
    });
  };

  T.sheetMenu = function () {
    var wrap = App.el('div');
    var items = [
      [ICON('plus'), 'Nayi sheet banao', function () { T.addSheet(); }],
      [ICON('edit'), 'Naam badlo', function () { T.renameSheet(); }],
      [ICON('trash'), 'Sheet delete karo', function () { T.deleteSheet(); }],
      [ICON('freeze'), 'Header freeze on/off', function () { T.toggleFreeze(); }]
    ];
    items.forEach(function (it) {
      var b = App.el('button', 'dbtn');
      var mEl = App.el('span', 'di');
      if (/^</.test(String(it[0]))) mEl.innerHTML = it[0]; else mEl.textContent = it[0];
      b.appendChild(mEl);
      var t = App.el('span'); t.appendChild(App.el('b', null, it[1])); b.appendChild(t);
      b.onclick = function () { App.closeModal(); it[2](); };
      wrap.appendChild(b);
    });
    App.modal({ title: 'Sheet: ' + App.book.activeSheet, body: wrap, buttons: [{ label: 'Band karo', kind: 'ghost' }] });
  };

  T.freshStart = function () {
    var wrap = App.el('div');
    wrap.appendChild(App.el('p', 'hint', 'Ek nayi khaali sheet ban jayegi. Purani sheet waisi hi rahegi, tabs se mil jayegi.'));
    App.modal({
      title: 'Naya kaam shuru karein?', body: wrap,
      buttons: [
        { label: 'Nahi', kind: 'ghost' },
        {
          label: 'Haan, nayi sheet', kind: 'primary', onClick: function () {
            App.pushUndo();
            var n = 1;
            while (App.book.sheets['Sheet' + n]) n++;
            var name = 'Sheet' + n;
            App.book.sheets[name] = { name: name, rows: 120, cols: 20, cells: {}, colW: {}, rowH: {}, freezeRow: false, filter: null };
            App.book.order.push(name);
            App.book.activeSheet = name;
            App.sel = { r: 1, c: 1, r2: 1, c2: 1 };
            App.buildGrid(); App.renderSheetTabs(); App.save();
            App.toast('Nayi sheet ready');
          }
        }
      ]
    });
  };


  // ---------------- v1.13.0: recent files + open/new menus + gallery ----------------
  var RECENT_KEY = 'sheetzyRecent';
  T.recentList = function () {
    try { return JSON.parse(localStorage.getItem(RECENT_KEY) || '[]'); } catch (e) { return []; }
  };
  T.addRecent = function (name, kind) {
    if (!name) return;
    name = String(name).replace(/[<>\u0000-\u001f]/g, '').slice(0, 120);
    if (!name) return;
    var l = T.recentList().filter(function (x) { return x.name !== name; });
    l.unshift({ name: name, kind: kind || 'szy', at: Date.now() });
    try { localStorage.setItem(RECENT_KEY, JSON.stringify(l.slice(0, 5))); } catch (e) { }
  };
  function whenText(ts) {
    var d = Math.round((Date.now() - ts) / 60000);
    if (d < 1) return 'abhi';
    if (d < 60) return d + ' min pehle';
    if (d < 1440) return Math.round(d / 60) + ' ghante pehle';
    return Math.round(d / 1440) + ' din pehle';
  }

  T.openMenu = function () {
    var wrap = App.el('div');
    wrap.appendChild(App.el('p', 'hint', 'Kya kholna hai? Har file alag option se khulti hai.'));
    var list = [
      ['.szy file', 'Apni Sheetzy file - formula, rang, chart sab wapas', 'szy'],
      ['Excel (.xlsx)', 'Excel ki file - saari sheet ke saath', 'xlsx'],
      ['CSV file', 'CSV ya text file - comma wala data', 'csv']
    ];
    list.forEach(function (it) {
      var b = App.el('button', 'dbtn');
      b.innerHTML = '<span class="di">' + ICON('open') + '</span><span><b>' + it[0] + '</b><small>' + it[1] + '</small></span>';
      b.onclick = function () { App.closeModal(); T.pickFile(it[2]); };
      wrap.appendChild(b);
    });
    var rec = T.recentList();
    wrap.appendChild(App.el('p', 'hint', 'Aakhri 5 file:'));
    if (!rec.length) {
      wrap.appendChild(App.el('p', 'hint', 'Abhi koi file nahi kholi.'));
    } else {
      rec.forEach(function (r) {
        var b = App.el('button', 'dbtn');
        b.innerHTML = '<span class="di">' + ICON('file') + '</span>';
        var ttl = App.el('span');
        var nm = App.el('b', null, String(r.name || '').slice(0, 120));
        ttl.appendChild(nm);
        ttl.appendChild(App.el('small', null, whenText(r.at)));
        b.appendChild(ttl);
        b.onclick = function () { App.closeModal(); T.pickFile(r.kind); };
        wrap.appendChild(b);
      });
    }
    App.modal({ title: 'Kholo', body: wrap, buttons: [{ label: 'Band karo', kind: 'ghost' }] });
  };

  T.pasteNew = function () {
    var wrap = App.el('div');
    wrap.appendChild(App.el('p', 'hint', 'Excel ya kahin se copy kiya hua data yahan paste karo (Tab ya comma se alag):'));
    var ta = App.el('textarea');
    ta.style.cssText = 'width:100%;height:140px;padding:8px;border:1px solid #d7e3e0;border-radius:10px;font-family:ui-monospace,monospace;font-size:12.5px';
    wrap.appendChild(ta);
    App.modal({
      title: 'Paste se naya', body: wrap, buttons: [
        { label: 'Band karo', kind: 'ghost' },
        {
          label: 'Sheet banao', kind: 'primary', onclick: function () {
            var txt = ta.value || '';
            if (!txt.trim()) { App.toast('Pehle kuch paste karo'); return; }
            var rows = txt.replace(/\r/g, '').split('\n').map(function (line) {
              if (line.indexOf('\t') > -1) return line.split('\t');
              var parsed = T._parseCSV ? T._parseCSV(line) : [[line]];
              return parsed[0] || [line];
            });
            App.closeModal();
            if (T._loadMatrix) T._loadMatrix('Paste ki sheet', rows); else App.toast('Paste nahi chala');
          }
        }
      ]
    });
  };

  T.newMenu = function () {
    var wrap = App.el('div');
    var items = [
      ['Khaali sheet', 'Apna hisaab khud banao', function () { App.closeModal(); T.freshStart(); }],
      ['Template se', '31 ready sheet - kharche, bill, salary, marksheet...', function () { App.closeModal(); T.templateGallery(); }],
      ['Paste se', 'Excel ya WhatsApp se copy kiya data chipka do', function () { App.closeModal(); T.pasteNew(); }]
    ];
    items.forEach(function (it) {
      var b = App.el('button', 'dbtn');
      b.innerHTML = '<span class="di">' + ICON('plus') + '</span><span><b>' + it[0] + '</b><small>' + it[1] + '</small></span>';
      b.onclick = it[2];
      wrap.appendChild(b);
    });
    App.modal({ title: 'Naya kya banana hai?', body: wrap, buttons: [{ label: 'Band karo', kind: 'ghost' }] });
  };

  T.saveAs = function () {
    var d = new Date();
    var pad = function (n) { return (n < 10 ? '0' : '') + n; };
    var def = 'sheetzy-' + d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
    var wrap = App.el('div');
    wrap.appendChild(App.el('p', 'hint', 'File ka naam kya rakhein?'));
    var inp = App.el('input');
    inp.type = 'text';
    inp.value = String(App.book.name || def);
    inp.style.cssText = 'width:100%;padding:10px;border:1px solid #d7e3e0;border-radius:10px;font-size:14px';
    wrap.appendChild(inp);
    App.modal({
      title: 'Save as (.szy)', body: wrap, buttons: [
        { label: 'Band karo', kind: 'ghost' },
        {
          label: 'Save karo', kind: 'primary', onclick: function () {
            var nm = (inp.value || def).trim() || def;
            App.book.name = nm;
            App.closeModal();
            T.saveSZY();
          }
        }
      ]
    });
  };

  T.templateGallery = function () {
    var wrap = App.el('div');
    wrap.appendChild(App.el('p', 'hint', 'Ek tap me poori sheet ready - formula, rang, total sab saath.'));
    var box = App.el('div');
    box.style.cssText = 'max-height:58vh;overflow:auto';
    var keys = Object.keys(window.SAMPLES || {});
    keys.forEach(function (k) {
      var s = window.SAMPLES[k];
      var b = App.el('button', 'dbtn');
      b.innerHTML = '<span class="di">' + ICON('sheet') + '</span><span><b>' + s.name + '</b><small>' + (s.note ? String(s.note).slice(0, 62) : 'Ready sheet') + '</small></span>';
      b.onclick = function () {
        App.closeModal();
        T.loadSample(k);
        T.addRecent(s.name, 'template');
      };
      box.appendChild(b);
    });
    wrap.appendChild(box);
    App.modal({ title: 'Template gallery (' + keys.length + ')', body: wrap, buttons: [{ label: 'Band karo', kind: 'ghost' }] });
  };


  // ---------------- v1.14.0: Add-on panel ----------------
  var ADDON_KEY = 'sheetzyAddons';
  var ADDONS = [
    { id: 'gst', name: 'GST calculator', desc: 'Rate chuno, amount do - CGST/SGST/total', fn: function () { addonGST(); } },
    { id: 'emi', name: 'EMI calculator', desc: 'Udhaar, byaj, mahine - EMI aur kul byaj', fn: function () { addonEMI(); } },
    { id: 'unit', name: 'Unit converter', desc: 'Kilo-gm, km-m, litre-ml, feet-inch', fn: function () { addonUnit(); } },
    { id: 'age', name: 'Age / date', desc: 'Do tareekh - saal, mahine, din', fn: function () { addonAge(); } },
    { id: 'text', name: 'Text tools', desc: 'TRIM, Proper, bada-chhota, split', fn: function () { addonText(); } },
    { id: 'random', name: 'Random data', desc: 'Naam, number, tareekh - test data', fn: function () { addonRandom(); } },
    { id: 'dup', name: 'Duplicate dhoondo', desc: 'Chune hue cell me duplicate laal', fn: function () { addonDup(); } },
    { id: 'chart', name: 'Chart maker', desc: 'Chuno aur ek tap me chart', fn: function () { App.closeModal(); Tools.chartDialog(); } },
    { id: 'qr', name: 'QR code', desc: 'Text se QR (jaldi aa raha hai)', fn: function () { addonSoon('QR code'); } },
    { id: 'currency', name: 'Currency converter', desc: 'Internet chahiye - rate live aayega', fn: function () { addonSoon('Currency converter', 'Iske liye internet chahiye - app offline chalta hai, isliye abhi band hai.'); } },
    { id: 'ocr', name: 'Photo se table (OCR)', desc: 'Photo se text nikaal ke cells me', fn: function () { addonSoon('Photo se table', 'OCR ke liye internet chahiye - abhi band hai.'); } },
    { id: 'ai', name: 'AI madad', desc: 'Formula ya data samjho (key chahiye)', fn: function () { addonSoon('AI madad', 'AI add-on ke liye internet + key chahiye. Structure ready hai - key daalte hi chalu ho jayega.'); } }
  ];
  function addonState() {
    try { return JSON.parse(localStorage.getItem(ADDON_KEY) || '{}'); } catch (e) { return {}; }
  }
  function addonOn(id) { var st = addonState(); return st[id] !== false; }
  function addonSoon(name, msg) {
    App.modal({ title: name, body: App.el('p', 'hint', msg || (name + ' abhi ban raha hai - agli update me aa jayega.')), buttons: [{ label: 'Theek hai', kind: 'ghost' }] });
  }
  function numField(label, val) {
    var w = App.el('div');
    w.appendChild(App.el('label', 'hint', label));
    var i = App.el('input');
    i.type = 'number'; i.value = val;
    i.style.cssText = 'width:100%;padding:8px;border:1px solid #d7e3e0;border-radius:9px;font-size:14px;margin-bottom:8px';
    w.appendChild(i);
    return { wrap: w, input: i };
  }
  function addonInsert(rows) {
    App.pushUndo();
    var s = App.sel;
    rows.forEach(function (row, ri) {
      row.forEach(function (v, ci) {
        var r = s.r + ri, c = s.c + ci;
        var cell = App.ensureCell(r, c);
        cell.raw = String(v);
        cell.style = cell.style || {};
      });
    });
    App.rebuild(); App.save();
    App.toast('Sheet me daal diya');
  }
  function addonGST() {
    var rate = numField('GST rate (%)', 18), amt = numField('Rakam (₹)', 1000);
    var wrap = App.el('div'); wrap.appendChild(rate.wrap); wrap.appendChild(amt.wrap);
    App.modal({
      title: 'GST calculator', body: wrap, buttons: [
        { label: 'Band karo', kind: 'ghost' },
        {
          label: 'Sheet me daalo', kind: 'primary', onclick: function () {
            var a = parseFloat(amt.input.value) || 0, r = (parseFloat(rate.input.value) || 0) / 100;
            var gst = Math.round(a * r * 100) / 100;
            App.closeModal();
            addonInsert([['Rakam', a], ['GST rate', (r * 100) + '%'], ['CGST', gst / 2], ['SGST', gst / 2], ['Kul', a + gst]]);
          }
        }
      ]
    });
  }
  function addonEMI() {
    var p1 = numField('Udhaar (₹)', 100000), p2 = numField('Saalana byaj (%)', 11), p3 = numField('Mahine', 24);
    var wrap = App.el('div'); [p1, p2, p3].forEach(function (f) { wrap.appendChild(f.wrap); });
    App.modal({
      title: 'EMI calculator', body: wrap, buttons: [
        { label: 'Band karo', kind: 'ghost' },
        {
          label: 'Sheet me daalo', kind: 'primary', onclick: function () {
            var P = parseFloat(p1.input.value) || 0, R = (parseFloat(p2.input.value) || 0) / 1200, N = parseFloat(p3.input.value) || 1;
            var emi = R ? (P * R * Math.pow(1 + R, N)) / (Math.pow(1 + R, N) - 1) : P / N;
            App.closeModal();
            addonInsert([['Udhaar', P], ['Byaj %', R * 1200], ['Mahine', N], ['EMI', Math.round(emi * 100) / 100], ['Kul', Math.round(emi * N * 100) / 100], ['Kul byaj', Math.round((emi * N - P) * 100) / 100]]);
          }
        }
      ]
    });
  }
  function addonUnit() {
    var pairs = { 'kg → g': 1000, 'g → kg': 1 / 1000, 'km → m': 1000, 'm → km': 1 / 1000, 'litre → ml': 1000, 'ml → litre': 1 / 1000, 'feet → inch': 12, 'inch → feet': 1 / 12, 'km → mile': 0.621371, 'mile → km': 1.60934 };
    var f = numField('Value', 1);
    var sel = App.el('select');
    sel.style.cssText = 'width:100%;padding:8px;border:1px solid #d7e3e0;border-radius:9px;margin-bottom:8px';
    Object.keys(pairs).forEach(function (k) { var o = App.el('option'); o.value = k; o.textContent = k; sel.appendChild(o); });
    var wrap = App.el('div'); wrap.appendChild(f.wrap); wrap.appendChild(sel);
    App.modal({
      title: 'Unit converter', body: wrap, buttons: [
        { label: 'Band karo', kind: 'ghost' },
        {
          label: 'Sheet me daalo', kind: 'primary', onclick: function () {
            var v = parseFloat(f.input.value) || 0, k = sel.value;
            var out = Math.round(v * pairs[k] * 100000) / 100000;
            App.closeModal();
            addonInsert([[k, v + ' → ' + out], ['Result', out]]);
          }
        }
      ]
    });
  }
  function addonAge() {
    var d1 = numField('Pehli tareekh (dd/mm/yyyy)', '01/01/2000'), d2 = numField('Doosri tareekh (dd/mm/yyyy)', '29/12/2026');
    var wrap = App.el('div'); wrap.appendChild(d1.wrap); wrap.appendChild(d2.wrap);
    App.modal({
      title: 'Age / date calculator', body: wrap, buttons: [
        { label: 'Band karo', kind: 'ghost' },
        {
          label: 'Sheet me daalo', kind: 'primary', onclick: function () {
            var a = parseDMY(d1.input.value), b = parseDMY(d2.input.value);
            if (!a || !b) { App.toast('Tareekh dd/mm/yyyy me likho'); return; }
            if (b < a) { var t = a; a = b; b = t; }
            var y = b.getFullYear() - a.getFullYear(), m = b.getMonth() - a.getMonth(), d = b.getDate() - a.getDate();
            if (d < 0) { m--; d += new Date(b.getFullYear(), b.getMonth(), 0).getDate(); }
            if (m < 0) { y--; m += 12; }
            App.closeModal();
            addonInsert([['Se', fmtDMY(a)], ['Tak', fmtDMY(b)], ['Saal', y], ['Mahine', m], ['Din', d]]);
          }
        }
      ]
    });
  }
  function parseDMY(txt) {
    var m = String(txt || '').match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})$/);
    if (!m) return null;
    var y = +m[3]; if (y < 100) y += 2000;
    return new Date(y, +m[2] - 1, +m[1]);
  }
  function fmtDMY(d) { return ('0' + d.getDate()).slice(-2) + '/' + ('0' + (d.getMonth() + 1)).slice(-2) + '/' + d.getFullYear(); }
  function addonText() {
    var wrap = App.el('div');
    wrap.appendChild(App.el('p', 'hint', 'Chune hue cell par ye lagega:'));
    var ops = [['trim', 'Extra space hatao'], ['proper', 'Pehla akshar bada'], ['upper', 'SAB BADA'], ['lower', 'sab chhota'], ['split', 'Naam ko do column me todo']];
    ops.forEach(function (o) {
      var b = App.el('button', 'dbtn');
      b.innerHTML = '<span class="di">' + ICON('edit') + '</span><span><b>' + o[1] + '</b><small>' + o[0] + '</small></span>';
      b.onclick = function () {
        App.closeModal(); App.pushUndo();
        var rng = App.range();
        for (var r = rng.r1; r <= rng.r2; r++) for (var c = rng.c1; c <= rng.c2; c++) {
          var cell = App.getCell(r, c); if (!cell || cell.raw == null) continue;
          var v = String(cell.raw);
          if (o[0] === 'trim') cell.raw = v.replace(/\s+/g, ' ').trim();
          else if (o[0] === 'proper') cell.raw = v.toLowerCase().replace(/\b\w/g, function (ch) { return ch.toUpperCase(); });
          else if (o[0] === 'upper') cell.raw = v.toUpperCase();
          else if (o[0] === 'lower') cell.raw = v.toLowerCase();
          else if (o[0] === 'split') {
            var parts = v.split(/\s+/);
            cell.raw = parts[0] || '';
            var nc = App.ensureCell(r, c + 1); nc.raw = parts.slice(1).join(' '); nc.style = nc.style || {};
          }
        }
        App.rebuild(); App.save(); App.toast('Text badal diya');
      };
      wrap.appendChild(b);
    });
    App.modal({ title: 'Text tools', body: wrap, buttons: [{ label: 'Band karo', kind: 'ghost' }] });
  }
  function addonRandom() {
    var n = numField('Kitne cell bharne hain', 10);
    var kinds = ['Naam', 'Number (1-100)', 'Tareekh'];
    var sel = App.el('select');
    sel.style.cssText = 'width:100%;padding:8px;border:1px solid #d7e3e0;border-radius:9px;margin-bottom:8px';
    kinds.forEach(function (k) { var o = App.el('option'); o.value = k; o.textContent = k; sel.appendChild(o); });
    var wrap = App.el('div'); wrap.appendChild(n.wrap); wrap.appendChild(sel);
    App.modal({
      title: 'Random data', body: wrap, buttons: [
        { label: 'Band karo', kind: 'ghost' },
        {
          label: 'Bharo', kind: 'primary', onclick: function () {
            var cnt = Math.max(1, Math.min(500, parseInt(n.input.value, 10) || 10));
            var names = ['Gopal', 'Sita', 'Ramesh', 'Kavita', 'Mohan', 'Sunita', 'Rafiq', 'Meena', 'Arjun', 'Pooja'];
            var rows = [];
            for (var i = 0; i < cnt; i++) {
              if (sel.value === 'Naam') rows.push([names[Math.floor(Math.random() * names.length)]]);
              else if (sel.value === 'Number (1-100)') rows.push([Math.floor(Math.random() * 100) + 1]);
              else rows.push([fmtDMY(new Date(2026, 0, 1 + Math.floor(Math.random() * 365)))]);
            }
            App.closeModal(); addonInsert(rows);
          }
        }
      ]
    });
  }
  function addonDup() {
    var rng = App.range();
    var seen = {}, dups = 0;
    App.pushUndo();
    for (var r = rng.r1; r <= rng.r2; r++) for (var c = rng.c1; c <= rng.c2; c++) {
      var cell = App.getCell(r, c);
      if (!cell || cell.raw == null || cell.raw === '') continue;
      var k = String(cell.raw).trim().toLowerCase();
      if (seen[k]) { var st = App.ensureStyle(r, c); st.bg = '#fee2e2'; dups++; }
      else seen[k] = true;
    }
    App.rebuild(); App.save();
    App.toast(dups ? dups + ' duplicate mile - laal kar diye' : 'Koi duplicate nahi mila');
  }
  T.addonPanel = function () {
    var wrap = App.el('div');
    wrap.appendChild(App.el('p', 'hint', 'Add-on chalu/band karo aur kaam karo. Sab kuch device par hi chalta hai.'));
    var box = App.el('div');
    box.style.cssText = 'max-height:56vh;overflow:auto';
    ADDONS.forEach(function (a) {
      var row = App.el('div');
      row.style.cssText = 'display:flex;align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid #eef4f2';
      var b = App.el('button', 'dbtn');
      b.style.flex = '1';
      b.innerHTML = '<span class="di">' + ICON('palette') + '</span><span><b>' + a.name + '</b><small>' + a.desc + '</small></span>';
      b.onclick = function () { if (!addonOn(a.id)) { App.toast('Ye add-on band hai - pehle on karo'); return; } App.closeModal(); a.fn(); };
      var sw = App.el('button', 'chip', addonOn(a.id) ? 'On' : 'Off');
      sw.onclick = function () {
        var st = addonState(); st[a.id] = !addonOn(a.id);
        try { localStorage.setItem(ADDON_KEY, JSON.stringify(st)); } catch (e) { }
        sw.textContent = addonOn(a.id) ? 'On' : 'Off';
        App.toast(a.name + (addonOn(a.id) ? ' chalu' : ' band'));
      };
      row.appendChild(b); row.appendChild(sw);
      box.appendChild(row);
    });
    wrap.appendChild(box);
    App.modal({ title: 'Add-on (' + ADDONS.length + ')', body: wrap, buttons: [{ label: 'Band karo', kind: 'ghost' }] });
  };


  // ---------------- v1.16.0: rows / columns / sheets ----------------
  function eachRowSelected(fn) {
    var rg = App.range();
    for (var r = rg.r1; r <= rg.r2; r++) fn(r);
  }
  function eachColSelected(fn) {
    var rg = App.range();
    for (var c = rg.c1; c <= rg.c2; c++) fn(c);
  }
  T.hideRows = function (hide) {
    var sh = App.sheet(); sh.hiddenRows = sh.hiddenRows || {};
    App.pushUndo();
    eachRowSelected(function (r) { if (hide) sh.hiddenRows[r] = 1; else delete sh.hiddenRows[r]; });
    App.buildGrid(); App.save();
    App.toast(hide ? 'Row chhupa di' : 'Row wapas dikha di');
  };
  T.hideCols = function (hide) {
    var sh = App.sheet(); sh.hiddenCols = sh.hiddenCols || {};
    App.pushUndo();
    eachColSelected(function (c) { if (hide) sh.hiddenCols[c] = 1; else delete sh.hiddenCols[c]; });
    App.buildGrid(); App.save();
    App.toast(hide ? 'Column chhupa diya' : 'Column wapas dikha diya');
  };
  T.unhideAll = function () {
    var sh = App.sheet();
    App.pushUndo();
    sh.hiddenRows = {}; sh.hiddenCols = {};
    App.buildGrid(); App.save();
    App.toast('Sab row aur column wapas');
  };
  T.autoFitCols = function () {
    var sh = App.sheet(), rg = App.range();
    App.pushUndo();
    for (var c = rg.c1; c <= rg.c2; c++) {
      var maxLen = 6;
      for (var r = 1; r <= Math.min(sh.rows, 200); r++) {
        var t = App.displayText(r, c);
        if (t) maxLen = Math.max(maxLen, String(t).length);
      }
      sh.colW[c] = Math.min(320, Math.max(56, maxLen * 8 + 18));
    }
    App.buildGrid(); App.save();
    App.toast('Column chaudai text ke hisaab se set kar di');
  };
  T.setColWidth = function (px) {
    var sh = App.sheet();
    App.pushUndo();
    eachColSelected(function (c) { sh.colW[c] = px; });
    App.buildGrid(); App.save();
    App.toast('Chaudai ' + px + 'px');
  };
  T.toggleFreezeRow = function () {
    var sh = App.sheet();
    App.pushUndo();
    sh.freezeRow = !sh.freezeRow;
    App.buildGrid(); App.save();
    App.toast(sh.freezeRow ? 'Pehli row fix ho gayi' : 'Row fix hata di');
  };
  T.toggleFreezeCol = function () {
    var sh = App.sheet();
    App.pushUndo();
    sh.freezeCol = !sh.freezeCol;
    App.buildGrid(); App.save();
    App.toast(sh.freezeCol ? 'Pehla column fix ho gaya' : 'Column fix hata diya');
  };
  T.copySheet = function () {
    var sh = App.sheet(), name = sh.name + ' copy', i = 2;
    while (App.book.sheets[name]) { name = sh.name + ' copy ' + i; i++; }
    App.pushUndo();
    var copy = JSON.parse(JSON.stringify(sh));
    copy.name = name;
    App.book.sheets[name] = copy;
    var idx = App.book.order.indexOf(sh.name);
    App.book.order.splice(idx + 1, 0, name);
    App.book.activeSheet = name;
    App.buildGrid(); App.renderSheetTabs(); App.save();
    App.toast('"' + name + '" ban gayi');
  };
  T.moveSheet = function (dir) {
    var name = App.book.activeSheet, i = App.book.order.indexOf(name), j = i + dir;
    if (j < 0 || j >= App.book.order.length) { App.toast('Aur aage-peeche nahi ja sakta'); return; }
    App.pushUndo();
    App.book.order.splice(i, 1);
    App.book.order.splice(j, 0, name);
    App.renderSheetTabs(); App.save();
    App.toast('Sheet ' + (dir < 0 ? 'peeche' : 'aage') + ' khisak gayi');
  };
  T.hideSheet = function () {
    var name0 = App.book.activeSheet;
    App.book.hiddenSheets = App.book.hiddenSheets || {};
    var visible = App.book.order.filter(function (n) { return !App.book.hiddenSheets[n]; });
    if (visible.length <= 1) { App.toast('Kam se kam ek sheet khuli rehni chahiye'); return; }
    var name = name0;
    App.book.hiddenSheets[name] = 1;
    var next = App.book.order.filter(function (n) { return !App.book.hiddenSheets[n]; })[0];
    App.book.activeSheet = next;
    App.renderSheetTabs(); App.buildGrid(); App.save();
    App.toast('Sheet chhupa di - "Sheet dikhao" se wapas');
  };
  T.showSheets = function () {
    App.book.hiddenSheets = {};
    App.renderSheetTabs(); App.save();
    App.toast('Saari sheet wapas');
  };
  T.tabColor = function () {
    var wrap = App.el('div');
    wrap.appendChild(App.el('p', 'hint', 'Sheet ke tab ka rang chuno:'));
    var grid = App.el('div', 'swatch-grid');
    ['#0f766e', '#2563eb', '#7c3aed', '#dc2626', '#ea580c', '#16a34a', '#0891b2', '#64748b'].forEach(function (col) {
      var b = App.el('button', 'swatch');
      b.style.background = col;
      b.onclick = function () {
        App.pushUndo();
        App.sheet().tabColor = col;
        App.renderSheetTabs(); App.save(); App.closeModal();
        App.toast('Tab ka rang lag gaya');
      };
      grid.appendChild(b);
    });
    wrap.appendChild(grid);
    var clear = App.el('button', 'btn ghost', 'Rang hatao');
    clear.style.marginTop = '10px';
    clear.onclick = function () {
      App.pushUndo();
      App.sheet().tabColor = null;
      App.renderSheetTabs(); App.save(); App.closeModal();
    };
    wrap.appendChild(clear);
    App.modal({ title: 'Sheet tab ka rang', body: wrap, buttons: [{ label: 'Band karo', kind: 'ghost' }] });
  };
  T.toggleProtect = function () {
    // v1.114.0: password laga ho to seedha toggle nahi - dialog se password lo
    if (App.sheet() && App.sheet().protectPwHash) { T.lockDialog(); return; }
    var sh = App.sheet();
    sh.protect = !sh.protect;
    App.renderSheetTabs(); App.save();
    App.toast(sh.protect ? 'Sheet lock ho gayi - galti se badlegi nahi' : 'Lock khul gaya');
  };
  T.pageSetup = function () {
    var sh = App.sheet();
    sh.page = sh.page || { orientation: 'portrait', fit: true };
    var wrap = App.el('div');
    wrap.appendChild(App.el('p', 'hint', 'Print / PDF ka setup:'));
    var row = App.el('div', 'chip-row');
    [['portrait', 'Khada (portrait)'], ['landscape', 'Aada (landscape)']].forEach(function (o) {
      var b = App.el('button', 'chip' + (sh.page.orientation === o[0] ? ' on' : ''), o[1]);
      b.onclick = function () {
        sh.page.orientation = o[0];
        App.save(); App.closeModal();
        App.toast('Print: ' + o[1]);
      };
      row.appendChild(b);
    });
    wrap.appendChild(row);
    var fit = App.el('button', 'chip' + (sh.page.fit ? ' on' : ''), 'Ek page me fit karo');
    fit.style.marginTop = '10px';
    fit.onclick = function () {
      sh.page.fit = !sh.page.fit;
      App.save(); App.closeModal();
      App.toast(sh.page.fit ? 'Ek page me fit' : 'Normal size print');
    };
    wrap.appendChild(fit);

    function field(labelTxt, val, ph, onSet) {
      var f = App.el('div', 'field');
      f.style.marginTop = '10px';
      f.appendChild(App.el('label', null, labelTxt));
      var inp = App.el('input'); inp.type = 'text'; inp.value = val || ''; inp.placeholder = ph;
      inp.style.cssText = 'width:100%;padding:8px;border:1px solid #d7e3e0;border-radius:9px;font-size:13.5px';
      inp.onchange = function () { onSet(inp.value.trim()); App.save(); };
      f.appendChild(inp);
      wrap.appendChild(f);
      return inp;
    }
    field('Print area (jaise A1:F20) - khaali = poora data', sh.printArea, 'A1:F20', function (v) { sh.printArea = v; });
    field('Header (page ke upar)', sh.hdr, 'jaise: Dukaan ka hisaab', function (v) { sh.hdr = v; });
    field('Footer (page ke neeche)', sh.ftr, 'jaise: Sheetzy se banaya', function (v) { sh.ftr = v; });

    App.modal({ title: 'Page setup', body: wrap, buttons: [{ label: 'Band karo', kind: 'ghost' }] });
  };
  // ---------------- v1.90.0: sheet ka size (row x column) ----------------
  T.sheetSize = function () {
    var sh = App.sheet();
    if (!sh) return;
    var wrap = App.el('div');
    wrap.appendChild(App.el('p', 'hint', 'Kitni row aur column chahiye. Nayi sheet me 1,000 row hoti hai; neeche scroll karne par 200-200 row khud badhti rehti hain.'));
    var st = 'width:100%;padding:8px;border:1px solid #d7e3e0;border-radius:9px;font-size:13.5px';
    var f1 = App.el('div', 'field');
    f1.appendChild(App.el('label', null, 'Row (1 se 1,00,000)'));
    var rIn = App.el('input'); rIn.type = 'number'; rIn.min = '1'; rIn.max = String(MAX_ROWS); rIn.value = String(sh.rows);
    rIn.style.cssText = st;
    f1.appendChild(rIn); wrap.appendChild(f1);
    var f2 = App.el('div', 'field');
    f2.appendChild(App.el('label', null, 'Column (1 se 16,384)'));
    var cIn = App.el('input'); cIn.type = 'number'; cIn.min = '1'; cIn.max = String(MAX_COLS); cIn.value = String(sh.cols);
    cIn.style.cssText = st;
    f2.appendChild(cIn); wrap.appendChild(f2);
    var row = App.el('div', 'chip-row');
    [[1000, '1,000'], [10000, '10,000'], [50000, '50,000']].forEach(function (q) {
      var b = App.el('button', 'chip', q[1] + ' row');
      b.onclick = function () { rIn.value = String(q[0]); };
      row.appendChild(b);
    });
    wrap.appendChild(row);
    wrap.appendChild(App.el('p', 'hint', 'Phone par 20,000 row se upar edit thoda slow ho sakta hai. Bada data ho to .szy file save karke rakhna.'));
    App.modal({
      title: 'Sheet ka size', body: wrap,
      buttons: [
        { label: 'Band karo', kind: 'ghost' },
        { label: 'Lagao', kind: 'primary', onClick: function () {
            var nr = Math.trunc(Number(rIn.value) || 0);
            var nc = Math.trunc(Number(cIn.value) || 0);
            if (!(nr >= 1) || !(nc >= 1)) { App.toast('Row aur column 1 ya usse zyada chahiye'); return false; }
            nr = Math.min(MAX_ROWS, nr); nc = Math.min(MAX_COLS, nc);
            App.pushUndo();
            sh.rows = nr; sh.cols = nc;
            App.buildGrid(); App.renderSheetTabs(); App.save();
            App.toast('Sheet ab ' + nr + ' row x ' + nc + ' column');
            return true;
          } }
      ]
    });
  };

  T.rowColDialog = function () {
    var wrap = App.el('div');
    wrap.appendChild(App.el('p', 'hint', 'Row aur column ke kaam (chune hue hisse par lagenge):'));
    var items = [
      ['Row chhupao', function () { T.hideRows(true); }],
      ['Row dikhao', function () { T.hideRows(false); }],
      ['Column chhupao', function () { T.hideCols(true); }],
      ['Column dikhao', function () { T.hideCols(false); }],
      ['Sab wapas dikhao', function () { T.unhideAll(); }],
      ['Column auto-fit', function () { T.autoFitCols(); }],
      ['Chaudai 120px', function () { T.setColWidth(120); }],
      ['Chaudai 180px', function () { T.setColWidth(180); }],
      ['Pehli row fix', function () { T.toggleFreezeRow(); }],
      ['Freeze (row/column)', function () { App.closeModal(); T.freezeDialog(); }]
    ];
    var row = App.el('div', 'chip-row');
    items.forEach(function (it) {
      var b = App.el('button', 'chip', it[0]);
      b.onclick = function () { App.closeModal(); it[1](); };
      row.appendChild(b);
    });
    wrap.appendChild(row);
    App.modal({ title: 'Row / Column', body: wrap, buttons: [{ label: 'Band karo', kind: 'ghost' }] });
  };


  // ---------------- v1.18.0: data tools ----------------
  T.textToColumns = function () {
    var wrap = App.el('div');
    wrap.appendChild(App.el('p', 'hint', 'Chune hue column ka text alag-alag column me todo (jaise "Gopal Patel" -> Gopal | Patel).'));
    var f = App.el('div', 'field');
    f.appendChild(App.el('label', null, 'Kis cheez se todo?'));
    var sel = App.el('select');
    [['space', 'Space'], ['comma', 'Comma (,)'], ['tab', 'Tab'], ['dash', 'Dash (-)'], ['semicolon', 'Semicolon (;)']].forEach(function (o) {
      var op = App.el('option', null, o[1]); op.value = o[0]; sel.appendChild(op);
    });
    f.appendChild(sel); wrap.appendChild(f);
    App.modal({
      title: 'Text to columns', body: wrap,
      buttons: [
        { label: 'Band karo', kind: 'ghost' },
        {
          label: 'Todo', kind: 'primary', onClick: function () {
            var sepMap = { space: /\s+/, comma: /\s*,\s*/, tab: /\t/, dash: /\s*-\s*/, semicolon: /\s*;\s*/ };
            var re = sepMap[sel.value] || /\s+/;
            var rg = App.range();
            App.pushUndo();
            var count = 0;
            for (var r = rg.r1; r <= rg.r2; r++) {
              var cell = App.getCell(r, rg.c1);
              if (!cell || cell.raw == null) continue;
              var raw = String(cell.raw);
              if (raw.charAt(0) === '=') continue;
              var parts = raw.split(re);
              if (parts.length < 2) continue;
              App.setRaw(r, rg.c1, parts[0]);
              for (var k = 1; k < parts.length; k++) {
                var nc = App.ensureCell(r, rg.c1 + k);
                nc.raw = parts[k];
                nc.style = nc.style || {};
              }
              count++;
            }
            App.closeModal();
            App.rebuild();
            App.toast(count ? count + ' row tod di' : 'Todne ke liye kuch nahi mila');
          }
        }
      ]
    });
  };

  T.pasteSpecialLegacy = function () {
    var wrap = App.el('div');
    wrap.appendChild(App.el('p', 'hint', 'Copy kiya hua data kaise chipke? (Pehle copy karo, phir yahan se chuno)'));
    var items = [
      ['Sirf value', 'Formula ki jagah uska result', 'values'],
      ['Sirf format', 'Rang, border, font - data nahi', 'formats'],
      ['Ulta (transpose)', 'Row ko column, column ko row', 'transpose']
    ];
    items.forEach(function (it) {
      var b = App.el('button', 'dbtn');
      b.innerHTML = '<span class="di">' + ICON('copy') + '</span><span><b>' + it[0] + '</b><small>' + it[1] + '</small></span>';
      b.onclick = function () { App.closeModal(); doPasteSpecial(it[2]); };
      wrap.appendChild(b);
    });
    App.modal({ title: 'Paste special', body: wrap, buttons: [{ label: 'Band karo', kind: 'ghost' }] });
  };
  function doPasteSpecial(mode) {
    var clip = App.clip;
    if (!clip || !clip.matrix) { App.toast('Pehle koi hissa copy karo (Ctrl+C)'); return; }
    var s = App.sel;
    App.pushUndo();
    if (mode === 'formats') {
      var srcRg = clip.range;
      for (var r = s.r; r < s.r + (srcRg.r2 - srcRg.r1 + 1); r++) {
        for (var c = s.c; c < s.c + (srcRg.c2 - srcRg.c1 + 1); c++) {
          var srcStyle = App.styleOf(srcRg.r1 + (r - s.r), srcRg.c1 + (c - s.c));
          var dst = App.ensureStyle(r, c);
          Object.keys(dst).forEach(function (k) { delete dst[k]; });
          Object.keys(srcStyle || {}).forEach(function (k) { dst[k] = srcStyle[k]; });
        }
      }
      App.rebuild(); App.toast('Sirf format chipka diya');
      return;
    }
    var mat = clip.matrix;
    if (mode === 'transpose') {
      var tr = [];
      for (var c2 = 0; c2 < mat[0].length; c2++) {
        var rowv = [];
        for (var r2 = 0; r2 < mat.length; r2++) rowv.push(mat[r2][c2]);
        tr.push(rowv);
      }
      mat = tr;
    }
    for (var i = 0; i < mat.length; i++) {
      for (var j = 0; j < mat[i].length; j++) {
        var val = mat[i][j];
        if (mode === 'values') {
          var src = App.getCell(clip.range.r1 + (mode === 'transpose' ? j : i), clip.range.c1 + (mode === 'transpose' ? i : j));
          var res = src ? App.valueOf(clip.range.r1 + (mode === 'transpose' ? j : i), clip.range.c1 + (mode === 'transpose' ? i : j)) : null;
          val = res && res.kind !== 'blank' ? String(res.v == null ? '' : res.v) : '';
        }
        if (val === '' || val == null) continue;
        App.setRaw(s.r + i, s.c + j, String(val));
      }
    }
    App.rebuild(); App.toast(mode === 'values' ? 'Sirf value chipkai' : 'Ulta chipka diya (transpose)');
  }

  T.formatPainter = function () {
    var st = JSON.parse(JSON.stringify(App.styleOf(App.sel.r, App.sel.c) || {}));
    App.paintBrush = st;
    App.toast('Format uthaya - ab jis cell par tap karo, wahi format lagega', 3000);
    var body = App.$('#gridBody');
    function onTap(e) {
      var td = e.target && e.target.closest ? e.target.closest('td[data-r]') : null;
      if (!td) return;
      var r = +td.dataset.r, c = +td.dataset.c;
      App.pushUndo();
      var dst = App.ensureStyle(r, c);
      Object.keys(dst).forEach(function (k) { delete dst[k]; });
      Object.keys(App.paintBrush || {}).forEach(function (k) { dst[k] = App.paintBrush[k]; });
      App.rebuild(); App.save();
      App.toast('Format lag gaya');
      App.paintBrush = null;
      body.removeEventListener('pointerdown', onTap, true);
    }
    body.addEventListener('pointerdown', onTap, true);
  };

  T.dataTools = function () {
    var wrap = App.el('div');
    var items = [
      ['Go To (cell par jao)', 'A1 ya B20 jaisa address daal ke wahan jao', function () { App.closeModal(); T.gotoDialog(); }],
      ['Text to columns', 'Ek column ka text do-tin column me todo', function () { App.closeModal(); T.textToColumns(); }],
      ['Paste special', 'Sirf value / sirf format / ulta', function () { App.closeModal(); T.pasteSpecial(); }],
      ['Format painter', 'Ek cell ka format doosre par copy karo', function () { App.closeModal(); T.formatPainter(); }],
      ['Duplicate hatao', 'Chune hue hisse me duplicate rows hatao', function () { App.closeModal(); T.removeDuplicates(); }]
    ];
    items.forEach(function (it) {
      var b = App.el('button', 'dbtn');
      b.innerHTML = '<span class="di">' + ICON('list') + '</span><span><b>' + it[0] + '</b><small>' + it[1] + '</small></span>';
      b.onclick = it[2];
      wrap.appendChild(b);
    });
    App.modal({ title: 'Data tools', body: wrap, buttons: [{ label: 'Band karo', kind: 'ghost' }] });
  };

  // ---------------- samples ----------------
  T.loadSample = function (key) {
    var s = window.SAMPLES[key];
    if (!s) return;
    App.pushUndo();
    var name = s.name, i = 2;
    while (App.book.sheets[name]) { name = s.name + ' ' + i; i++; }
    var sh = { name: name, rows: s.rows || 60, cols: s.cols || 8, cells: {}, colW: {}, rowH: {}, freezeRow: false, filter: null };
    (s.cells || []).forEach(function (row, ri) {
      row.forEach(function (val, ci) {
        if (val === '' || val === null || val === undefined) return;
        sh.cells[Engine.refStr(ci + 1, ri + 1)] = { raw: String(val), style: {} };
      });
    });
    (s.styles || []).forEach(function (rule) {
      var r1 = rule.r, c1 = rule.c, r2 = rule.to.r, c2 = rule.to.c;
      for (var r = r1; r <= r2; r++) for (var c = c1; c <= c2; c++) {
        var ref = Engine.refStr(c, r);
        if (!sh.cells[ref]) sh.cells[ref] = { raw: '', style: {} };
        Object.keys(rule.style).forEach(function (k) { sh.cells[ref].style[k] = rule.style[k]; });
      }
    });
    Object.keys(s.widths || {}).forEach(function (c) { sh.colW[+c] = s.widths[c]; });
    sh.freezeRow = true;
    App.book.sheets[name] = sh;
    App.book.order.push(name);
    App.book.activeSheet = name;
    App.sel = { r: 1, c: 1, r2: 1, c2: 1 };
    App.buildGrid(); App.renderSheetTabs(); App.save();
    App.toast('"' + name + '" taiyar hai - kuch bhi badal ke dekho');
    if (s.note) setTimeout(function () { App.toast(s.note, 6000); }, 1600);
  };

  T.fillRight = function () {
    var rg = App.range();
    if (rg.c2 <= rg.c1) { App.toast('Pehle 2 ya zyada column chuno (baayein wala bharna hai)'); return; }
    App.pushUndo();
    for (var r = rg.r1; r <= rg.r2; r++) {
      var src = App.getCell(r, rg.c1);
      var srcRaw = src ? src.raw : '';
      var srcStyle = JSON.parse(JSON.stringify((src && src.style) || {}));
      for (var c = rg.c1 + 1; c <= rg.c2; c++) {
        var val = srcRaw;
        if (typeof val === 'string' && val.charAt(0) === '=') val = shiftFormula(val, 0, c - rg.c1);
        App.setRaw(r, c, val);
        var st = App.ensureStyle(r, c);
        Object.keys(st).forEach(function (kk) { delete st[kk]; });
        Object.keys(srcStyle).forEach(function (kk) { st[kk] = srcStyle[kk]; });
      }
    }
    App.repaint();
    App.toast('Daayein bhar diya');
  };

  T.insertToday = function () {
    var serial = Engine.dateSerial(new Date());
    App.pushUndo();
    App.setRaw(App.sel.r, App.sel.c, String(serial));
    App.ensureStyle(App.sel.r, App.sel.c).fmt = 'date';
    App.repaint();
    App.toast('Aaj ki tareekh daal di');
  };

  // ---------------- help ----------------
  // ---------------- font / border / indent / rotate / custom format ----------------
  T.fontDialog = function () {
    var wrap = App.el('div');
    wrap.appendChild(App.el('p', 'hint', 'Akshar ka type chuno:'));
    var row = App.el('div', 'chip-row');
    var FONTS = [
      ['', 'Default'],
      ["'Noto Sans', Arial, sans-serif", 'Simple'],
      ["'Segoe UI', Roboto, Arial, sans-serif", 'Segoe'],
      ["'Helvetica Neue', Helvetica, Arial, sans-serif", 'Helvetica'],
      ['Verdana, Geneva, sans-serif', 'Verdana'],
      ['Tahoma, Verdana, sans-serif', 'Tahoma'],
      ["'Trebuchet MS', Tahoma, sans-serif", 'Trebuchet'],
      ["'Arial Black', Gadget, sans-serif", 'Mota'],
      ["'Times New Roman', Times, serif", 'Times'],
      ["Georgia, 'Times New Roman', serif", 'Georgia'],
      ["Garamond, Georgia, serif", 'Garamond'],
      ["'Palatino Linotype', 'Book Antiqua', Palatino, serif", 'Palatino'],
      ["'Courier New', Courier, monospace", 'Courier'],
      ['ui-monospace, Menlo, Consolas, monospace', 'Typewriter'],
      ["Impact, Haettenschweiler, 'Arial Narrow Bold', sans-serif", 'Impact'],
      ["'Comic Sans MS', 'Comic Sans', cursive", 'Handwriting'],
      ["'Brush Script MT', cursive", 'Cursive'],
      ["'Noto Sans Devanagari', 'Nirmala UI', sans-serif", 'Devanagari'],
      ["'Nirmala UI', 'Noto Sans Devanagari', sans-serif", 'Nirmala'],
      ["Mangal, 'Noto Sans Devanagari', serif", 'Mangal'],
      ["'Noto Serif Devanagari', 'Kohinoor Devanagari', serif", 'Devanagari Serif'],
      ["'Kohinoor Devanagari', 'Noto Sans Devanagari', sans-serif", 'Kohinoor'],
      ["system-ui, -apple-system, 'Segoe UI', sans-serif", 'System']
    ];
    FONTS.forEach(function (f) {
      var b = App.el('button', 'chip', f[1]);
      b.style.fontFamily = f[0] || '';
      b.onclick = function () {
        App.pushUndo();
        eachSelected(function (r, c) {
          var st = App.ensureStyle(r, c);
          if (f[0]) st.ff = f[0]; else delete st.ff;
        });
        App.paintAll(); App.save(); App.closeModal();
        App.toast('Font lag gaya: ' + f[1]);
      };
      row.appendChild(b);
    });
    wrap.appendChild(row);
    App.modal({ title: 'Font badlo', body: wrap, buttons: [{ label: 'Band karo', kind: 'ghost' }] });
  };

  T.valignDialog = function () {
    var wrap = App.el('div');
    wrap.appendChild(App.el('p', 'hint', 'Cell ke andar text upar, beech ya neeche?'));
    var row = App.el('div', 'chip-row');
    [['top', 'Upar'], ['middle', 'Beech'], ['bottom', 'Neeche']].forEach(function (o) {
      var b = App.el('button', 'chip', o[1]);
      b.onclick = function () {
        App.pushUndo();
        eachSelected(function (r, c) { App.ensureStyle(r, c).va = o[0]; });
        App.paintAll(); App.save(); App.closeModal();
        App.toast('Vertical align: ' + o[1]);
      };
      row.appendChild(b);
    });
    wrap.appendChild(row);
    App.modal({ title: 'Vertical align', body: wrap, buttons: [{ label: 'Band karo', kind: 'ghost' }] });
  };

  T.negativeDialog = function () {
    var wrap = App.el('div');
    wrap.appendChild(App.el('p', 'hint', 'Minus wali value kaise dikhe?'));
    var row = App.el('div', 'chip-row');
    [['', 'Normal (-500)'], ['red', 'Laal rang'], ['bracket', 'Bracket (500)']].forEach(function (o) {
      var b = App.el('button', 'chip', o[1]);
      b.onclick = function () {
        App.pushUndo();
        eachSelected(function (r, c) {
          var st = App.ensureStyle(r, c);
          if (o[0]) st.neg = o[0]; else delete st.neg;
        });
        App.paintAll(); App.save(); App.closeModal();
        App.toast('Negative: ' + o[1]);
      };
      row.appendChild(b);
    });
    wrap.appendChild(row);
    App.modal({ title: 'Negative number', body: wrap, buttons: [{ label: 'Band karo', kind: 'ghost' }] });
  };

  T.borderDialog = function () {
    var wrap = App.el('div');
    wrap.appendChild(App.el('p', 'hint', 'Border ka style chuno:'));
    var row = App.el('div', 'chip-row');
    [['all', 'Patla'], ['medium', 'Mota'], ['dashed', 'Dashed'], ['dotted', 'Dotted'], ['double', 'Double'], ['none', 'Hatao']].forEach(function (b2) {
      var b = App.el('button', 'chip', b2[1]);
      b.onclick = function () { T.applyBorder(b2[0]); };
      row.appendChild(b);
    });
    wrap.appendChild(row);
    wrap.appendChild(App.el('p', 'hint', 'Kis taraf border? (sirf ek side bhi lag sakti hai)'));
    var srow = App.el('div', 'chip-row');
    [['outline', 'Chaaro taraf'], ['top', 'Sirf upar'], ['bottom', 'Sirf neeche'], ['left', 'Sirf baayein'], ['right', 'Sirf daayein'], ['topbottom', 'Upar+neeche'], ['leftright', 'Baayein+daayein'], ['', 'Poora cell']].forEach(function (sd) {
      var b3 = App.el('button', 'chip', sd[1]);
      b3.onclick = function () { T.applyBorder(App.styleOf(App.sel.r, App.sel.c).bd || 'all', sd[0]); };
      srow.appendChild(b3);
    });
    wrap.appendChild(srow);
    wrap.appendChild(App.el('p', 'hint', 'Border ka rang:'));
    var crow = App.el('div', 'chip-row');
    [['#0f766e', 'Teal'], ['#334155', 'Slate'], ['#b91c1c', 'Lal'], ['#d97706', 'Peela'], ['#1d4ed8', 'Neela']].forEach(function (c) {
      var b = App.el('button', 'chip', c[1]);
      b.style.borderColor = c[0];
      b.onclick = function () {
        App.pushUndo();
        eachSelected(function (r, cc) {
          var st = App.ensureStyle(r, cc);
          st.bdc = c[0];
          if (!st.bd) st.bd = 'all';
        });
        App.paintAll(); App.save(); App.closeModal();
        App.toast('Border ka rang lag gaya');
      };
      crow.appendChild(b);
    });
    wrap.appendChild(crow);
    App.modal({ title: 'Border', body: wrap, buttons: [{ label: 'Band karo', kind: 'ghost' }] });
  };

  T.applyBorder = function (kind, side) {
    App.pushUndo();
    eachSelected(function (r, c) {
      var st = App.ensureStyle(r, c);
      if (kind === 'none') { delete st.bd; delete st.bdc; delete st.bdS; }
      else {
        st.bd = (kind === 'all' || kind === 'medium' || kind === 'dashed' || kind === 'dotted' || kind === 'double') ? kind : (st.bd || 'all');
        if (side) st.bdS = side; else delete st.bdS;
      }
    });
    App.paintAll(); App.save(); App.closeModal();
    App.toast(kind === 'none' ? 'Border hata diya' : 'Border lag gaya');
  };

  T.indentStep = function (d) {
    App.pushUndo();
    var cur = App.styleOf(App.sel.r, App.sel.c).indent || 0;
    var next = Math.max(0, Math.min(5, cur + d));
    eachSelected(function (r, c) {
      var st = App.ensureStyle(r, c);
      if (next) st.indent = next; else delete st.indent;
    });
    App.paintAll(); App.save();
    App.toast('Indent: ' + next);
  };

  T.rotateDialog = function () {
    var wrap = App.el('div');
    wrap.appendChild(App.el('p', 'hint', 'Text ko kitna ghumana hai?'));
    var row = App.el('div', 'chip-row');
    [0, 45, 90, -45, -90].forEach(function (deg) {
      var b = App.el('button', 'chip', deg === 0 ? 'Seedha (0°)' : deg + '°');
      b.onclick = function () {
        App.pushUndo();
        eachSelected(function (r, c) {
          var st = App.ensureStyle(r, c);
          if (deg) st.rot = deg; else delete st.rot;
        });
        App.paintAll(); App.save(); App.closeModal();
        App.toast(deg ? 'Text ' + deg + '° ghuma diya' : 'Text seedha');
      };
      row.appendChild(b);
    });
    wrap.appendChild(row);
    App.modal({ title: 'Text ghumaо', body: wrap, buttons: [{ label: 'Band karo', kind: 'ghost' }] });
  };

  T.customFormatDialog = function () {
    var wrap = App.el('div');
    wrap.appendChild(App.el('p', 'hint', 'Format pattern likho: 0, 0.00, #,##0, "#,##0.00", 0%, "₹"#,##0.00'));
    var f = App.el('div', 'field');
    f.appendChild(App.el('label', null, 'Pattern'));
    var inp = App.el('input'); inp.type = 'text'; inp.value = '0.00';
    f.appendChild(inp); wrap.appendChild(f);
    var row = App.el('div', 'chip-row');
    ['0', '0.00', '#,##0', '#,##0.00', '0%', '"₹"#,##0.00'].forEach(function (pat) {
      var b = App.el('button', 'chip', pat);
      b.onclick = function () { inp.value = pat; };
      row.appendChild(b);
    });
    wrap.appendChild(row);
    App.modal({
      title: 'Apna number format', body: wrap,
      buttons: [{
        label: 'Lagao', kind: 'primary', onClick: function () {
          var pat = (inp.value || '').trim();
          if (!pat) { App.toast('Pattern likho'); return false; }
          App.pushUndo();
          eachSelected(function (r, c) {
            var st = App.ensureStyle(r, c);
            st.fmt = 'custom'; st.pattern = pat;
          });
          App.paintAll(); App.save();
          App.toast('Format lag gaya: ' + pat);
        }
      }]
    });
  };

  // ---------------- pivot table ----------------
  // v1.100.0: pivot multi-field - 1-3 row field (nested), 1 column field, 1-3 value field (apna apna hisaab)
  T.pivotDialog = function () {
    var used = usedRange();
    if (used.r2 < used.r1 + 1 || used.c2 < used.c1) {
      App.toast('Pehle data likho - pehli row header, neeche data');
      return;
    }
    var cols = [];
    for (var c = used.c1; c <= used.c2; c++) {
      cols.push({ c: c, name: App.displayText(used.r1, c) || ('Column ' + Engine.numToCol(c)) });
    }
    var srcSheet = App.book.activeSheet;
    var wrap = App.el('div');
    wrap.appendChild(App.el('p', 'hint', 'Data ki pehli row header maani jaati hai (' + used.r1 + ' row). Pivot ek nayi sheet me banega. Ek se zyada row / value field bhi chun sakte ho.'));

    function fieldBox(label, allowNone) {
      var f = App.el('div', 'field');
      f.appendChild(App.el('label', null, label));
      var sel = App.el('select');
      if (allowNone) {
        var o0 = App.el('option', null, '- koi nahi -');
        o0.value = '';
        sel.appendChild(o0);
      }
      cols.forEach(function (cc) {
        var o = App.el('option', null, Engine.numToCol(cc.c) + ' - ' + cc.name);
        o.value = String(cc.c);
        sel.appendChild(o);
      });
      f.appendChild(sel);
      wrap.appendChild(f);
      return { box: f, sel: sel };
    }

    var rowBoxes = [fieldBox('Kis column se group karein? (jaise Naam)', false)];
    var addRowBtn = App.el('button', 'chip', '+ Ek row field (andar wali grouping)');
    addRowBtn.style.margin = '0 0 10px';
    addRowBtn.onclick = function () {
      if (rowBoxes.length >= 3) { App.toast('3 row field tak hi chalega'); return; }
      var nb = fieldBox('Row field ' + (rowBoxes.length + 1) + ' (optional)', true);
      // v1.100.1: naya row field add button ke theek upar lage (neeche nahi)
      wrap.insertBefore(nb.box, addRowBtn);
      rowBoxes.push(nb);
    };
    wrap.appendChild(addRowBtn);

    var colField = fieldBox('Column field (optional) - har value ka alag column', true);

    var valBlocks = [];
    var valWrap = App.el('div');
    function addValBlock() {
      if (valBlocks.length >= 3) { App.toast('3 value field tak hi chalega'); return; }
      var box = App.el('div', 'field');
      box.appendChild(App.el('label', null, 'Kaunsi column jodni hai? (number wali)'));
      var sel = App.el('select');
      cols.forEach(function (cc) {
        var o = App.el('option', null, Engine.numToCol(cc.c) + ' - ' + cc.name);
        o.value = String(cc.c);
        sel.appendChild(o);
      });
      if (cols.length > 1) sel.value = String(cols[cols.length - 1].c);
      box.appendChild(sel);
      var aggRow = App.el('div', 'chip-row');
      var blk = { sel: sel, agg: 'sum' };
      [['sum', 'Jod (Sum)'], ['count', 'Ginti (Count)'], ['avg', 'Ausat (Average)']].forEach(function (a) {
        var b = App.el('button', 'chip' + (a[0] === 'sum' ? ' on' : ''), a[1]);
        b.onclick = function () {
          blk.agg = a[0];
          aggRow.querySelectorAll('.chip').forEach(function (x) { x.classList.remove('on'); });
          b.classList.add('on');
        };
        aggRow.appendChild(b);
      });
      box.appendChild(aggRow);
      valBlocks.push(blk);
      valWrap.appendChild(box);
    }
    addValBlock();
    wrap.appendChild(valWrap);
    var addValBtn = App.el('button', 'chip', '+ Ek value field (doosra hisaab)');
    addValBtn.style.margin = '0 0 6px';
    addValBtn.onclick = addValBlock;
    wrap.appendChild(addValBtn);

    var chRow = App.el('label');
    chRow.style.cssText = 'display:flex;gap:8px;align-items:center;margin:10px 0 0;font-size:13px';
    var chCb = App.el('input'); chCb.type = 'checkbox'; chCb.id = 'pivotChartCb'; chCb.checked = true;
    chRow.appendChild(chCb);
    chRow.appendChild(App.el('span', null, 'Pivot chart bhi banao (bar chart)'));
    wrap.appendChild(chRow);

    App.modal({
      title: 'Pivot table banao', body: wrap,
      buttons: [{
        label: 'Banao', kind: 'primary', onClick: function () {
          var rowCols = [], seen = {};
          rowBoxes.forEach(function (b) {
            var v = +b.sel.value;
            if (v && !seen[v]) { seen[v] = 1; rowCols.push(v); }
          });
          var colCol = colField.sel.value ? +colField.sel.value : 0;
          if (colCol && seen[colCol]) colCol = 0;
          var vals = [], vseen = {};
          valBlocks.forEach(function (b) {
            var v = +b.sel.value;
            if (!v) return;
            var key = v + '|' + b.agg;
            if (vseen[key]) return;
            vseen[key] = 1;
            vals.push({ c: v, agg: b.agg });
          });
          if (!rowCols.length || !vals.length) { App.toast('Row field aur value field chuno'); return; }
          T.makePivot2(used, { rows: rowCols, col: colCol, vals: vals }, srcSheet, chCb.checked);
        }
      }]
    });
  };

  // purana call (rowCol, valCol, agg) bhi chalta rahe
  T.makePivot = function (used, rowCol, valCol, agg, srcSheet, withChart) {
    return T.makePivot2(used, { rows: [rowCol], col: 0, vals: [{ c: valCol, agg: agg || 'sum' }] }, srcSheet, withChart);
  };

  T.makePivot2 = function (used, opts, srcSheet, withChart) {
    var src = srcSheet || App.book.activeSheet;
    function cellRes(r, c) { return App.cache.get(src + '!' + Engine.refStr(c, r)) || { kind: 'blank', v: null }; }
    function cellText(r, c) {
      var res = cellRes(r, c);
      if (res.kind === 'error') return res.display || '';
      if (res.kind === 'blank') return '';
      if (res.kind === 'bool') return res.v ? 'TRUE' : 'FALSE';
      return res.v == null ? '' : String(res.v);
    }
    function cellNum(r, c) {
      var res = cellRes(r, c);
      if (res.kind === 'number') return res.v;
      var n = Number(String(cellText(r, c)).replace(/[\u20b9,%\s]/g, ''));
      return isNaN(n) ? 0 : n;
    }
    var rowCols = opts.rows || [];
    var colCol = opts.col || 0;
    var vals = opts.vals || [];
    var aggNames = { sum: 'Jod', count: 'Ginti', avg: 'Ausat' };
    function nameOf(c) { return cellText(used.r1, c) || ('Column ' + Engine.numToCol(c)); }
    function fmtAgg(acc, agg) {
      if (!acc || !acc.count) return '';
      if (agg === 'count') return String(acc.count);
      if (agg === 'avg') return String(Math.round(acc.sum / acc.count * 100) / 100);
      return String(Math.round(acc.sum * 100) / 100);
    }
    var colVals = [], colSeen = {};
    if (colCol) {
      for (var r0 = used.r1 + 1; r0 <= used.r2; r0++) {
        var cv0 = cellText(r0, colCol);
        if (cv0 === '') cv0 = '(khaali)';
        if (!colSeen[cv0]) { colSeen[cv0] = 1; colVals.push(cv0); }
      }
      colVals.sort();
    }
    var groups = {}, gOrder = [];
    for (var r = used.r1 + 1; r <= used.r2; r++) {
      var parts = [], khaali = true;
      for (var i = 0; i < rowCols.length; i++) {
        var t = cellText(r, rowCols[i]);
        if (t !== '') khaali = false;
        parts.push(t === '' ? '(khaali)' : t);
      }
      if (khaali) continue;
      var key = parts.join('\u0001');
      if (!groups[key]) { groups[key] = { parts: parts, cells: {} }; gOrder.push(key); }
      var g = groups[key];
      var ck = colCol ? (cellText(r, colCol) || '(khaali)') : '';
      for (var vi = 0; vi < vals.length; vi++) {
        var v = vals[vi];
        var vk = ck + '\u0002' + v.c + '|' + v.agg;
        var acc = g.cells[vk] || (g.cells[vk] = { sum: 0, count: 0 });
        acc.sum += cellNum(r, v.c);
        if (cellText(r, v.c) !== '') acc.count++;
      }
    }
    if (!gOrder.length) { App.toast('Pivot ke liye koi data nahi mila'); return; }
    var head = [];
    rowCols.forEach(function (c) { head.push(nameOf(c)); });
    if (colCol) {
      colVals.forEach(function (cv) {
        vals.forEach(function (v) { head.push(cv + ' - ' + aggNames[v.agg] + ' ' + nameOf(v.c)); });
      });
    } else {
      vals.forEach(function (v) { head.push(aggNames[v.agg] + ' - ' + nameOf(v.c)); });
    }
    var rows = [head];
    var totals = {};
    function addTot(vk, cell) {
      var t2 = totals[vk] || (totals[vk] = { sum: 0, count: 0 });
      if (cell) { t2.sum += cell.sum; t2.count += cell.count; }
    }
    gOrder.forEach(function (k) {
      var g = groups[k];
      var line = g.parts.slice();
      if (colCol) {
        colVals.forEach(function (cv) {
          vals.forEach(function (v) {
            var vk = cv + '\u0002' + v.c + '|' + v.agg;
            line.push(fmtAgg(g.cells[vk], v.agg));
            addTot(vk, g.cells[vk]);
          });
        });
      } else {
        vals.forEach(function (v) {
          var vk = '\u0002' + v.c + '|' + v.agg;
          line.push(fmtAgg(g.cells[vk], v.agg));
          addTot(vk, g.cells[vk]);
        });
      }
      rows.push(line);
    });
    var tot = [];
    rowCols.forEach(function (c, i2) { tot.push(i2 === 0 ? 'KUL' : ''); });
    if (colCol) {
      colVals.forEach(function (cv) {
        vals.forEach(function (v) { tot.push(fmtAgg(totals[cv + '\u0002' + v.c + '|' + v.agg], v.agg)); });
      });
    } else {
      vals.forEach(function (v) { tot.push(fmtAgg(totals['\u0002' + v.c + '|' + v.agg], v.agg)); });
    }
    rows.push(tot);

    App.pushUndo();
    var name = 'Pivot', i3 = 2;
    while (App.book.sheets[name]) { name = 'Pivot ' + i3; i3++; }
    var sh = { name: name, rows: Math.max(40, rows.length + 10), cols: Math.max(6, head.length + 2), cells: {}, colW: {}, rowH: {}, freezeRow: true, filter: null };
    for (var ci0 = 1; ci0 <= head.length; ci0++) sh.colW[ci0] = ci0 <= rowCols.length ? 170 : 130;
    rows.forEach(function (row, ri) {
      row.forEach(function (val, ci) {
        if (val === '' || val == null) return;
        sh.cells[Engine.refStr(ci + 1, ri + 1)] = { raw: String(val), style: {} };
      });
    });
    [1, rows.length].forEach(function (rr) {
      for (var c2 = 1; c2 <= head.length; c2++) {
        var ref = Engine.refStr(c2, rr);
        if (!sh.cells[ref]) sh.cells[ref] = { raw: '', style: {} };
        sh.cells[ref].style.b = true;
        if (rr === 1) sh.cells[ref].style.bg = '#ccfbf1';
      }
    });
    App.book.sheets[name] = sh;
    App.book.order.push(name);
    App.book.activeSheet = name;
    App.sel = { r: 1, c: 1, r2: 1, c2: 1 };
    App.buildGrid(); App.renderSheetTabs(); App.save();
    App.toast('Pivot taiyar: ' + name + ' (' + gOrder.length + ' group)');
    if (withChart && rows.length > 2 && !colCol && vals.length === 1) {
      // v1.101.0: nested pivot me chart ka label poora (jaise "Gopal - Jodhpur")
      var vName = nameOf(vals[0].c);
      var chLabels = [], chVals = [];
      for (var ri2 = 1; ri2 < rows.length - 1; ri2++) {
        chLabels.push(rows[ri2].slice(0, rowCols.length).join(' - '));
        chVals.push(Number(rows[ri2][rowCols.length]) || 0);
      }
      var chOpts = { title: 'Pivot chart - ' + vName, names: [aggNames[vals[0].agg] + ' - ' + vName] };
      setTimeout(function () {
        try { App.chartIdx = null; T._showChart('bar', { labels: chLabels, series: [chVals], names: chOpts.names }, chOpts); } catch (e) { }
      }, 200);
    }
  };

  T.pivotChartCurrent = function () {
    var sh = App.sheet(), u = usedRange();
    if (u.r2 < 2) { App.toast('Is sheet me pivot data nahi hai'); return; }
    T.makeChartFromRange({ r1: u.r1, c1: u.c1, r2: Math.max(u.r1 + 1, u.r2 - 1), c2: Math.min(u.c2, u.c1 + 1) }, 'bar', { title: 'Pivot chart' });
  };

  // ---------------- merge cells ----------------
  T.mergeToggle = function () {
    var sh = App.sheet();
    var rg = App.range();
    var list = sh.merges || (sh.merges = []);
    // agar selection ke andar pehle se merge hai to unmerge karo
    var overlapping = list.filter(function (m) {
      return !(m.r2 < rg.r1 || m.r1 > rg.r2 || m.c2 < rg.c1 || m.c1 > rg.c2);
    });
    App.pushUndo();
    if (overlapping.length) {
      sh.merges = list.filter(function (m) { return overlapping.indexOf(m) < 0; });
      App.buildGrid(); App.save();
      App.toast('Merge hata diya');
      return;
    }
    if (rg.r1 === rg.r2 && rg.c1 === rg.c2) { App.toast('Pehle 2 ya zyada cell chuno'); return; }
    // sirf pehle cell ki value rakho
    for (var r = rg.r1; r <= rg.r2; r++) {
      for (var c = rg.c1; c <= rg.c2; c++) {
        if (r === rg.r1 && c === rg.c1) continue;
        if (App.getCell(r, c)) App.setRaw(r, c, '');
      }
    }
    sh.merges.push({ r1: rg.r1, c1: rg.c1, r2: rg.r2, c2: rg.c2 });
    App.buildGrid(); App.save();
    App.setSel(rg.r1, rg.c1);
    App.toast('Cell jod diye (' + (rg.r2 - rg.r1 + 1) + 'x' + (rg.c2 - rg.c1 + 1) + ')');
  };

  // ---------------- conditional formatting ----------------
  // v1.107.0: ek jagah se saare rang rules - list, hatao, naya banao
  T.cfManager = function () {
    var sh = App.sheet();
    var wrap = App.el('div');
    wrap.appendChild(App.el('p', 'hint', 'Is sheet ke saare rang rules. "Hatao" se rule jaata hai, neeche se naya banao.'));
    var list = [];
    (sh.cf || []).forEach(function (ru, i) { if (ru && ru.range) list.push({ kind: 'cf', i: i, ru: ru }); });
    (sh.databars || []).forEach(function (ru, i) { if (ru && ru.range) list.push({ kind: 'db', i: i, ru: ru }); });
    function typeName(ru, kind) {
      if (kind === 'db') {
        if (ru.type === 'icons') return 'Icon set';
        if (ru.type === 'scale') return 'Colour scale';
        return 'Data bar';
      }
      var ops = { lt: 'value isse chhoti (<)', gt: 'value isse badi (>)', eq: 'value barabar (=)', contains: 'text mein hai', empty: 'cell khaali' };
      return 'Rang: ' + (ops[ru.op] || ru.op) + (ru.val ? ' "' + ru.val + '"' : '');
    }
    function rangeTxt(g) {
      return Engine.refStr(g.c1, g.r1) + (g.r1 === g.r2 && g.c1 === g.c2 ? '' : ':' + Engine.refStr(g.c2, g.r2));
    }
    if (!list.length) {
      wrap.appendChild(App.el('p', 'hint', 'Abhi koi rule nahi laga hai.'));
    } else {
      list.forEach(function (it) {
        var row = App.el('div');
        row.style.cssText = 'display:flex;gap:8px;align-items:center;margin:0 0 6px';
        var dot = App.el('i');
        dot.style.cssText = 'width:12px;height:12px;border-radius:3px;display:inline-block;flex:0 0 auto;background:' + String(it.ru.bg || it.ru.color || '#0f766e');
        row.appendChild(dot);
        var lab = App.el('span', null, typeName(it.ru, it.kind) + ' - ' + rangeTxt(it.ru.range));
        lab.style.cssText = 'flex:1;font-size:13px';
        row.appendChild(lab);
        var del = App.el('button', 'chip', 'Hatao');
        del.onclick = function () {
          App.pushUndo();
          if (it.kind === 'cf') sh.cf.splice(it.i, 1);
          else sh.databars.splice(it.i, 1);
          App.save(); App.paintAll();
          App.closeModal();
          T.cfManager();
          App.toast('Rule hata diya');
        };
        row.appendChild(del);
        wrap.appendChild(row);
      });
    }
    var btnRow = App.el('div', 'chip-row');
    btnRow.style.marginTop = '12px';
    [['Rang rule (chhoti/badi/text)', function () { App.closeModal(); T.cfDialog(); }],
     ['Data bar', function () { App.closeModal(); T.dataBarDialog(); }],
     ['Colour scale', function () { App.closeModal(); T.colorScaleDialog(); }],
     ['Icon set', function () { App.closeModal(); T.iconSetDialog(); }]].forEach(function (b) {
      var bt = App.el('button', 'chip', '+ ' + b[0]);
      bt.onclick = b[1];
      btnRow.appendChild(bt);
    });
    wrap.appendChild(btnRow);
    App.modal({ title: 'Rang rules', body: wrap, buttons: [{ label: 'Band karo', kind: 'ghost' }] });
  };

  T.cfDialog = function () {
    var wrap = App.el('div');
    wrap.appendChild(App.el('p', 'hint', 'Chune hue cell par rule lagta hai - jaise "33 se kam" par lal rang.'));
    var opField = App.el('div', 'field');
    opField.appendChild(App.el('label', null, 'Rule kya ho?'));
    var op = App.el('select');
    [['lt', 'Value isse chhoti ho (<)'], ['gt', 'Value isse badi ho (>)'], ['eq', 'Value bilkul ye ho (=)'],
     ['contains', 'Text mein ye shabd ho'], ['empty', 'Cell khaali ho'],
     ['topn', 'Sabse bade N value (top)'], ['bottomn', 'Sabse chhote N value (bottom)'],
     ['dup', 'Duplicate value (do baar aayi)'], ['uniq', 'Sirf ek baar aayi value (unique)'],
     ['formula', 'Apna formula (jaise B2>100 ya MOD(ROW(),2)=0)']].forEach(function (p) {
      var o = App.el('option', null, p[1]); o.value = p[0]; op.appendChild(o);
    });
    opField.appendChild(op); wrap.appendChild(opField);
    var valField = App.el('div', 'field');
    valField.appendChild(App.el('label', null, 'Value (jaise 33 ya "Pass")'));
    var inp = App.el('input'); inp.type = 'text'; inp.placeholder = '33';
    valField.appendChild(inp); wrap.appendChild(valField);
    op.onchange = function () {
      var hide = (op.value === 'empty' || op.value === 'dup' || op.value === 'uniq');
      valField.style.display = hide ? 'none' : 'block';
      if (op.value === 'topn' || op.value === 'bottomn') { inp.placeholder = '3'; inp.value = inp.value || '3'; }
      if (op.value === 'formula') { inp.placeholder = 'B2>100 ya MOD(ROW(),2)=0'; }
    };
    var colField = App.el('div', 'field');
    colField.appendChild(App.el('label', null, 'Rang'));
    var row = App.el('div', 'chip-row');
    var chosen = 'red';
    [['red', 'Lal', '#fee2e2', '#b91c1c'], ['green', 'Hara', '#dcfce7', '#15803d'],
     ['amber', 'Peela', '#fef3c7', '#b45309'], ['blue', 'Neela', '#dbeafe', '#1d4ed8']].forEach(function (c) {
      var b = App.el('button', 'chip' + (c[0] === 'red' ? ' on' : ''), c[1]);
      b.onclick = function () { chosen = c[0]; row.querySelectorAll('.chip').forEach(function (x) { x.classList.remove('on'); }); b.classList.add('on'); };
      row.appendChild(b);
    });
    colField.appendChild(row); wrap.appendChild(colField);
    wrap.appendChild(App.el('p', 'hint', 'Abhi lage rules: ' + ((App.sheet().cf || []).length) + '. Neeche "Rules hatao" se saaf kar sakte ho.'));
    App.modal({
      title: 'Rang rule (conditional formatting)', body: wrap,
      buttons: [
        { label: 'Rules hatao', kind: 'ghost', onClick: function () { App.sheet().cf = []; App.paintAll(); App.save(); App.toast('Saare rules hate'); } },
        {
          label: 'Rule lagao', kind: 'primary', onClick: function () {
            var noVal = (op.value === 'empty' || op.value === 'dup' || op.value === 'uniq');
            if (op.value === 'formula' && !String(inp.value || '').trim()) { App.toast('Formula likho - jaise B2>100'); return false; }
            if (!noVal && !inp.value) { App.toast('Value likho'); return false; }
            var rg = App.range();
            App.pushUndo();
            var sh = App.sheet();
            sh.cf = sh.cf || [];
            var colmap = { red: ['#fee2e2', '#b91c1c'], green: ['#dcfce7', '#15803d'], amber: ['#fef3c7', '#b45309'], blue: ['#dbeafe', '#1d4ed8'] };
            sh.cf.push({ range: rg, op: op.value, val: inp.value, bg: colmap[chosen][0], fc: colmap[chosen][1] });
            App.paintAll(); App.save();
            App.toast('Rule lag gaya - ' + (rg.r2 - rg.r1 + 1) + 'x' + (rg.c2 - rg.c1 + 1) + ' cell par');
          }
        }
      ]
    });
  };

  // ---------------- data validation ----------------
  T.validationDialog = function () {
    var wrap = App.el('div');
    wrap.appendChild(App.el('p', 'hint', 'Chune hue cell par dropdown lagega. Values comma se alag karo: Haan, Nahi, Baad mein'));
    var f1 = App.el('div', 'field');
    f1.appendChild(App.el('label', null, 'Values (comma se alag)'));
    var inp = App.el('input'); inp.type = 'text'; inp.placeholder = 'Haan, Nahi, Baad mein';
    f1.appendChild(inp); wrap.appendChild(f1);
    var f2 = App.el('div', 'field');
    f2.appendChild(App.el('label', null, 'Number limit (optional) - kam se kam / zyada se zyada'));
    var minI = App.el('input'); minI.type = 'number'; minI.placeholder = 'kam se kam';
    var maxI = App.el('input'); maxI.type = 'number'; maxI.placeholder = 'zyada se zyada';
    minI.style.marginBottom = '6px';
    f2.appendChild(minI); f2.appendChild(maxI); wrap.appendChild(f2);
    wrap.appendChild(App.el('p', 'hint', 'Rule lagne ke baad cell par double tap karo - values ki list khul jayegi.'));
    App.modal({
      title: 'Dropdown / value limit', body: wrap,
      buttons: [
        { label: 'Hatao', kind: 'ghost', onClick: function () {
          var sh = App.sheet(); var rg = App.range();
          sh.validations = sh.validations || {};
          for (var r = rg.r1; r <= rg.r2; r++) for (var c = rg.c1; c <= rg.c2; c++) delete sh.validations[Engine.refStr(c, r)];
          App.save(); App.toast('Rule hat gaya');
        } },
        {
          label: 'Lagao', kind: 'primary', onClick: function () {
            var vals = (inp.value || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean);
            var hasLim = minI.value !== '' || maxI.value !== '';
            if (!vals.length && !hasLim) { App.toast('Values ya number limit do'); return false; }
            App.pushUndo();
            var sh = App.sheet(); var rg = App.range();
            sh.validations = sh.validations || {};
            // v1.130.0: Excel jaisa - ek cell par ek hi rule. Dropdown ho to number limit nahi lagti.
            var skipped = 0;
            for (var r = rg.r1; r <= rg.r2; r++) for (var c = rg.c1; c <= rg.c2; c++) {
              var refK = Engine.refStr(c, r);
              var oldK = sh.validations[refK];
              if (!vals.length && hasLim && oldK && oldK.values && oldK.values.length) { skipped++; continue; }
              sh.validations[refK] = {
                values: vals,
                min: (vals.length || minI.value === '') ? null : +minI.value,
                max: (vals.length || maxI.value === '') ? null : +maxI.value
              };
            }
            App.save();
            if (vals.length && hasLim) App.toast('Ek cell par ek hi rule lagta hai - dropdown lag gaya, number limit nahi lagegi', 4200);
            else if (skipped) App.toast('Jin ' + skipped + ' cell par dropdown pehle se hai, wahan limit nahi lagi', 4200);
            else App.toast(vals.length ? ('Dropdown ready - ' + vals.length + ' values') : 'Number limit lag gayi');
          }
        }
      ]
    });
  };

  // ---------------- remove duplicates ----------------
  // v1.133.0: SPARKLINE - cell ke andar chhota line/bar trend (Excel jaisa)
  App.sparkSvg = function (vals, type, color) {
    var nums = (vals || []).filter(function (v) { return typeof v === 'number' && isFinite(v); });
    if (!nums.length) return '<span style="opacity:.45">--</span>';
    var W = 96, H = 22, mn = Math.min.apply(null, nums), mx = Math.max.apply(null, nums);
    var span = (mx - mn) || 1;
    var col = color || '#0f766e';
    if (type === 'bar') {
      var bw = W / nums.length;
      var parts = [];
      for (var i = 0; i < nums.length; i++) {
        var hh = Math.max(1, Math.round(((nums[i] - mn) / span) * (H - 2)));
        parts.push('<rect x="' + (i * bw + 0.5).toFixed(1) + '" y="' + (H - hh) + '" width="' + Math.max(1, bw - 1).toFixed(1) + '" height="' + hh + '" fill="' + col + '"></rect>');
      }
      return '<svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" height="' + H + '" preserveAspectRatio="none">' + parts.join('') + '</svg>';
    }
    var pts = [];
    for (var j = 0; j < nums.length; j++) {
      var x = nums.length === 1 ? W / 2 : (j * (W - 2) / (nums.length - 1)) + 1;
      var y = H - 1 - ((nums[j] - mn) / span) * (H - 2);
      pts.push(x.toFixed(1) + ',' + y.toFixed(1));
    }
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" height="' + H + '" preserveAspectRatio="none">' +
      '<polyline fill="none" stroke="' + col + '" stroke-width="1.6" points="' + pts.join(' ') + '"></polyline></svg>';
  };

  // ===== v1.146.0: row ki unchai apne aap text ke hisaab se (autofit) =====
  T.autofitRows = function () {
    var rg = App.range();
    var u = T.usedRange();
    var range = (rg.r2 > rg.r1 || rg.c2 > rg.c1) ? rg : u;
    var sh = App.sheet();
    App.pushUndo();
    var changed = 0;
    for (var r = range.r1; r <= range.r2; r++) {
      var need = 0;
      for (var c = range.c1; c <= range.c2; c++) {
        var cell = App.getCell(r, c);
        if (!cell) continue;
        var txt = String(App.displayText(r, c) == null ? '' : App.displayText(r, c));
        if (!txt) continue;
        var st = cell.style || {};
        if (!st.wrap && txt.indexOf('\n') < 0) continue;
        var w = sh.colW[c] || 96;
        var perLine = Math.max(4, Math.floor((w - 8) / 7.4));
        var parts = txt.split('\n');
        var lines = 0;
        for (var pi = 0; pi < parts.length; pi++) lines += Math.max(1, Math.ceil(parts[pi].length / perLine));
        // v1.147.0: lamba paragraph kat na jaye - 240px ki seema hatayi (2000px tak)
        var h = Math.min(2000, 22 + lines * 15);
        if (h > need) need = h;
      }
      if (need > 0) {
        var curH = sh.rowH[r] || 34;
        if (Math.abs(curH - need) > 1) { sh.rowH[r] = need; changed++; }
      }
    }
    App.recalc(); App.buildGrid && App.buildGrid(); App.paintAll && App.paintAll();
    if (App.save) { try { App.save(); } catch (e) { } }
    App.toast(changed ? (changed + ' row ki unchai text ke hisaab se set hui') : 'Koi wrap wala lamba text nahi mila', 3400);
  };

  // ===== v1.145.0: khaali cell upar wali value se bharo, aur random shuffle / sample =====
  T.fillBlanksFromAbove = function () {
    var rg = App.range();
    var u = T.usedRange();
    if (rg.r1 === rg.r2 && rg.c1 === rg.c2) rg = u;
    App.pushUndo();
    var filled = 0;
    for (var c = rg.c1; c <= rg.c2; c++) {
      var last = null;
      for (var r = rg.r1; r <= rg.r2; r++) {
        var res = App.valueOf(r, c);
        var isBlank = !res || res.kind === 'blank' || String(App.displayText(r, c) == null ? '' : App.displayText(r, c)).trim() === '';
        if (isBlank) {
          if (last !== null) { App.setRaw(r, c, last); filled++; }
        } else {
          last = String(App.displayText(r, c));
        }
      }
    }
    App.recalc(); App.repaint && App.repaint();
    if (App.save) { try { App.save(); } catch (e) { } }
    App.toast(filled ? (filled + ' khaali cell upar wali value se bhare') : 'Koi khaali cell nahi mila', 3200);
  };
  T.randomRows = function () {
    var rg = App.range();
    var u = T.usedRange();
    var range = (rg.r2 > rg.r1) ? rg : u;
    var wrap = App.el('div');
    wrap.appendChild(App.el('p', 'hint', 'Chuni hui range ki rows ko shuffle karo (order random) ya usme se kuch random rows chuno.'));
    var f = App.el('div', 'field');
    f.appendChild(App.el('label', null, 'Random sample me kitni rows chahiye (khaali = sirf shuffle)'));
    var inp = App.el('input'); inp.type = 'number'; inp.placeholder = 'jaise 5';
    inp.style.cssText = 'width:100%;padding:8px;border:1px solid #d7e3e0;border-radius:9px';
    f.appendChild(inp); wrap.appendChild(f);
    var lab = App.el('label');
    lab.style.cssText = 'display:flex;gap:8px;align-items:center;margin:8px 0;font-size:13.5px';
    var cb = App.el('input'); cb.type = 'checkbox'; cb.checked = true;
    lab.appendChild(cb); lab.appendChild(App.el('span', null, 'Pehli row header hai (use jagah par hi rakho)'));
    wrap.appendChild(lab);
    var row = App.el('div', 'chip-row');
    var bShuffle = App.el('button', 'chip', 'Shuffle karo');
    bShuffle.onclick = function () { App.closeModal(); T.randomShuffle(range, !!cb.checked); };
    var bSample = App.el('button', 'chip', 'Random sample (nayi sheet)');
    bSample.onclick = function () {
      var n = parseInt(inp.value, 10);
      if (!n || n < 1) { App.toast('Kitni rows chahiye wo likho', 2800); return; }
      App.closeModal();
      T.randomSample(range, n, !!cb.checked);
    };
    row.appendChild(bShuffle); row.appendChild(bSample);
    wrap.appendChild(row);
    App.modal({ title: 'Random shuffle / sample', body: wrap, buttons: [{ label: 'Band karo', kind: 'ghost' }] });
  };
  T.randomShuffle = function (range, hasHeader) {
    var start = hasHeader ? range.r1 + 1 : range.r1;
    var n = range.r2 - start + 1;
    if (n < 2) { App.toast('Shuffle ke liye 2 ya zyada row chahiye', 3000); return; }
    var rows = [];
    for (var r = start; r <= range.r2; r++) {
      var cells = [];
      for (var c = range.c1; c <= range.c2; c++) {
        var cell = App.getCell(r, c);
        cells.push(cell ? { raw: cell.raw == null ? '' : String(cell.raw), style: cell.style ? JSON.parse(JSON.stringify(cell.style)) : {}, type: cell.type || null } : null);
      }
      rows.push(cells);
    }
    for (var i = rows.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var tmp = rows[i]; rows[i] = rows[j]; rows[j] = tmp;
    }
    App.pushUndo();
    for (var ri = 0; ri < rows.length; ri++) {
      var tr = start + ri;
      for (var ci = 0; ci < rows[ri].length; ci++) {
        var tc = range.c1 + ci;
        var src = rows[ri][ci];
        if (!src) { App.setRaw(tr, tc, ''); continue; }
        App.setRaw(tr, tc, src.raw);
        var dst = App.ensureStyle(tr, tc);
        Object.keys(dst).forEach(function (k) { delete dst[k]; });
        Object.keys(src.style || {}).forEach(function (k) { dst[k] = src.style[k]; });
        if (src.type) { var cc = App.ensureCell(tr, tc); cc.type = src.type; }
      }
    }
    App.recalc(); App.rebuild();
    if (App.save) { try { App.save(); } catch (e) { } }
    App.toast(rows.length + ' row shuffle ho gayi');
  };
  T.randomSample = function (range, n, hasHeader) {
    var start = hasHeader ? range.r1 + 1 : range.r1;
    var all = [];
    for (var r = start; r <= range.r2; r++) all.push(r);
    if (!all.length) { App.toast('Data ki row hi nahi hai', 2600); return; }
    if (n > all.length) n = all.length;
    for (var i = all.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t2 = all[i]; all[i] = all[j]; all[j] = t2;
    }
    var pick = all.slice(0, n).sort(function (a, b) { return a - b; });
    var name = 'Sample 1', k2 = 1;
    while (App.book.sheets[name]) { k2++; name = 'Sample ' + k2; }
    App.pushUndo();
    var shNew = { name: name, rows: 120, cols: 20, cells: {}, colW: {}, rowH: {}, freezeRow: false, filter: null };
    var outRow = 1;
    if (hasHeader) {
      for (var c0 = range.c1; c0 <= range.c2; c0++) {
        var hv = App.displayText(range.r1, c0);
        if (String(hv || '') === '') continue;
        shNew.cells[Engine.refStr(c0 - range.c1 + 1, 1)] = { raw: String(hv), style: { b: true } };
      }
      outRow = 2;
    }
    pick.forEach(function (rr) {
      for (var c1b = range.c1; c1b <= range.c2; c1b++) {
        var v = App.displayText(rr, c1b);
        if (String(v == null ? '' : v) === '') continue;
        shNew.cells[Engine.refStr(c1b - range.c1 + 1, outRow)] = { raw: String(v), style: {} };
      }
      outRow++;
    });
    App.book.sheets[name] = shNew;
    App.book.order.push(name);
    App.book.activeSheet = name;
    App.sel = { r: 1, c: 1, r2: 1, c2: 1 };
    App.buildGrid(); App.renderSheetTabs(); App.save();
    App.toast('"' + name + '" me ' + pick.length + ' random row aayi', 3200);
  };

  // ===== v1.142.0: Flash fill - ek-do example se pattern samajh kar poori column bharo =====
  function ffTransforms() {
    return [
      { n: 'pehla shabd', f: function (v) { return String(v).trim().split(/\s+/)[0] || ''; } },
      { n: 'aakhri shabd', f: function (v) { var p = String(v).trim().split(/\s+/); return p[p.length - 1] || ''; } },
      { n: 'shuru ke akshar (initials)', f: function (v) { return String(v).trim().split(/\s+/).map(function (x) { return (x[0] || '').toUpperCase(); }).join(''); } },
      { n: 'poora bada (upper)', f: function (v) { return String(v).toUpperCase(); } },
      { n: 'poora chhota (lower)', f: function (v) { return String(v).toLowerCase(); } },
      { n: '@ se pehle', f: function (v) { var t = String(v); var i = t.indexOf('@'); return i < 0 ? t : t.slice(0, i); } },
      { n: '@ ke baad', f: function (v) { var t = String(v); var i = t.indexOf('@'); return i < 0 ? '' : t.slice(i + 1); } },
      { n: 'sirf number', f: function (v) { return String(v).replace(/[^0-9]/g, ''); } },
      { n: 'space hataya', f: function (v) { return String(v).replace(/\s+/g, ' ').trim(); } },
      { n: 'pehla + aakhri shabd', f: function (v) { var p = String(v).trim().split(/\s+/); return p.length < 2 ? p[0] || '' : p[0] + ' ' + p[p.length - 1]; } },
      { n: 'khaali jagah hata kar joda', f: function (v) { return String(v).replace(/\s+/g, ''); } }
    ];
  }
  function ffFirstN(src, ex) {
    var n = String(ex).length;
    return String(src).slice(0, n);
  }
  T.flashFill = function () {
    var rg = App.range();
    var c = rg.c1;
    if (rg.c2 !== rg.c1) { App.toast('Ek hi column chuno (jitni rows bharni hain)', 3200); return; }
    if (rg.r2 <= rg.r1) { App.toast('Example ke neeche ki rows bhi chuno', 3200); return; }
    var srcC = c - 1;
    if (srcC < 1) { App.toast('Pattern ke liye bayen wale column me data hona chahiye', 3600); return; }
    var examples = [];
    for (var r = rg.r1; r <= rg.r2; r++) {
      var ex = App.displayText(r, c);
      if (String(ex == null ? '' : ex).trim() !== '') examples.push({ r: r, ex: String(ex) });
    }
    if (!examples.length) { App.toast('Pehle ek example likho (jaise pehla naam), phir Flash fill chalao', 4000); return; }
    var rules = ffTransforms();
    var pick = null;
    for (var i = 0; i < rules.length && !pick; i++) {
      var ok = true;
      for (var j = 0; j < examples.length; j++) {
        var src = App.displayText(examples[j].r, srcC);
        if (rules[i].f(src) !== examples[j].ex) { ok = false; break; }
      }
      if (ok) pick = { n: rules[i].n, f: rules[i].f };
    }
    if (!pick) {
      // "pehle N akshar" pattern
      var ex0 = examples[0];
      var src0 = App.displayText(ex0.r, srcC);
      if (String(src0).slice(0, String(ex0.ex).length) === ex0.ex) {
        var nn = String(ex0.ex).length;
        var allOk = examples.every(function (e2) { return String(App.displayText(e2.r, srcC)).slice(0, nn) === e2.ex; });
        if (allOk) pick = { n: 'shuru ke ' + nn + ' akshar', f: function (v) { return String(v).slice(0, nn); } };
      }
    }
    if (!pick) { App.toast('Pattern samajh nahi aaya - ek-do aur example likho (jaise 2-3 row)', 4200); return; }
    App.pushUndo();
    var filled = 0;
    for (var r2 = rg.r1; r2 <= rg.r2; r2++) {
      if (String(App.displayText(r2, c) || '').trim() !== '') continue;   // jo bhara hai chhodo
      var sv = App.displayText(r2, srcC);
      if (String(sv == null ? '' : sv).trim() === '') continue;
      App.setRaw(r2, c, String(pick.f(sv)));
      filled++;
    }
    App.recalc(); App.repaint && App.repaint();
    if (App.save) { try { App.save(); } catch (e) { } }
    App.toast('Flash fill: ' + filled + ' cell bhare (pattern: ' + pick.n + ')', 3800);
  };

  // ===== v1.137.0: Query (Power Query jaisa) - chuni range par step-wise safai,
  // nayi sheet me natija, aur recipe save - baad me "Refresh" se dobara chalao =====
  function qRowsFromRange(rg) {
    var rows = [];
    for (var r = rg.r1; r <= rg.r2; r++) {
      var row = [];
      for (var c = rg.c1; c <= rg.c2; c++) row.push(App.displayText(r, c));
      rows.push(row);
    }
    return rows;
  }
  // v1.140.0: custom column - chhota safe formula evaluator ([Column]*2, [A]+[B], text ke liye &)
  function qEvalExpr(expr, vals) {
    var s = String(expr || ''), i = 0;
    function ws() { while (i < s.length && /\s/.test(s.charAt(i))) i++; }
    function peek() { ws(); return s.charAt(i); }
    function num(x) { var n = Number(x); return isFinite(n) ? n : 0; }
    function parseExpr() {
      var v = parseTerm();
      while (true) {
        var c = peek();
        if (c === '+' || c === '-') { i++; var r = parseTerm(); v = c === '+' ? num(v) + num(r) : num(v) - num(r); }
        else if (c === '&') { i++; var r2 = parseTerm(); v = String(v == null ? '' : v) + String(r2 == null ? '' : r2); }
        else break;
      }
      return v;
    }
    function parseTerm() {
      var v = parseFactor();
      while (true) {
        var c = peek();
        if (c === '*' || c === '/') {
          i++; var r = parseFactor();
          if (c === '*') v = num(v) * num(r);
          else { var d = num(r); v = d === 0 ? 0 : num(v) / d; }
        } else break;
      }
      return v;
    }
    function parseFactor() {
      var c = peek();
      if (c === '-') { i++; return -num(parseFactor()); }
      if (c === '(') { i++; var v = parseExpr(); if (peek() === ')') i++; return v; }
      if (c === '[') {
        i++;
        var j = s.indexOf(']', i);
        if (j < 0) { i = s.length; return 0; }
        var nm = s.slice(i, j).trim(); i = j + 1;
        var val = vals[nm];
        if (val === undefined) {
          var hitK = null;
          Object.keys(vals).forEach(function (k2) { if (hitK === null && String(k2).toLowerCase() === nm.toLowerCase()) hitK = k2; });
          val = hitK !== null ? vals[hitK] : 0;
        }
        return val;
      }
      if (c === '"' || c === "'") {
        var q = c; i++;
        var out = '';
        while (i < s.length && s.charAt(i) !== q) { out += s.charAt(i); i++; }
        i++;
        return out;
      }
      var m = /^[0-9]+(\.[0-9]+)?/.exec(s.slice(i));
      if (m) { i += m[0].length; return Number(m[0]); }
      i++;
      return 0;
    }
    return parseExpr();
  }
  function qApplySteps(rows, steps) {
    var out = rows.map(function (r) { return r.slice(); });
    if (steps.trim) out = out.map(function (r) { return r.map(function (v) { return typeof v === 'string' ? v.trim() : v; }); });
    if (steps.dropEmpty) out = out.filter(function (r) { return r.some(function (v) { return String(v == null ? '' : v).trim() !== ''; }); });
    if (steps.dedupe) {
      var seen = {};
      out = out.filter(function (r) {
        var k = r.join('\u0001');
        if (seen[k]) return false;
        seen[k] = 1; return true;
      });
    }
    // v1.138.0: unpivot (chaudi sheet -> lambi) aur group by (jod)
    if (steps.unpivot && out.length > 1 && out[0].length > 2) {
      var head = out[0], key0 = head[0] || 'Naam';
      var un = [[key0, 'Column', 'Value']];
      for (var ri = 1; ri < out.length; ri++) {
        for (var ci = 1; ci < out[ri].length; ci++) {
          var vv = out[ri][ci];
          if (String(vv == null ? '' : vv).trim() === '') continue;
          un.push([out[ri][0], head[ci] || ('Column ' + ci), vv]);
        }
      }
      out = un;
    }
    if (steps.group && out.length > 1 && out[0].length > 1) {
      // v1.141.0: group column, jod ka column aur kaam (sum/count/avg/max/min) chun sakte hain
      var gh = out[0];
      var findCol = function (nm, dflt) {
        var want = String(nm || '').trim().toLowerCase();
        if (want) {
          for (var q = 0; q < gh.length; q++) if (String(gh[q] == null ? '' : gh[q]).trim().toLowerCase() === want) return q;
        }
        return dflt;
      };
      var keyAt = findCol(steps.groupKey, 0);
      var op = String(steps.groupOp || 'sum').toLowerCase();
      var valAt;
      if (op === 'count') valAt = -1;
      else {
        var dflt2 = -1;
        for (var gi = 1; gi < gh.length; gi++) {
          if (gi === keyAt) continue;
          if (String(out[1][gi]).match(/[0-9]/)) { dflt2 = gi; break; }
        }
        if (dflt2 < 0) { for (var gj = 0; gj < gh.length; gj++) if (gj !== keyAt) { dflt2 = gj; break; } }
        valAt = findCol(steps.groupCol, dflt2);
      }
      var agg = {}, cnt = {}, order = [];
      for (var rg2 = 1; rg2 < out.length; rg2++) {
        var key = String(out[rg2][keyAt] == null ? '' : out[rg2][keyAt]);
        if (!agg.hasOwnProperty(key)) { agg[key] = 0; cnt[key] = 0; order.push(key); }
        if (op === 'count') { cnt[key] += 1; continue; }
        var num = Number(String(out[rg2][valAt] == null ? '' : out[rg2][valAt]).replace(/[^0-9.\-]/g, ''));
        if (!isFinite(num)) num = 0;
        cnt[key] += 1;
        if (op === 'max') agg[key] = (cnt[key] === 1) ? num : Math.max(agg[key], num);
        else if (op === 'min') agg[key] = (cnt[key] === 1) ? num : Math.min(agg[key], num);
        else agg[key] += num;
      }
      var opLbl = op === 'count' ? 'kitne' : (op === 'avg' ? ' ka ausat' : (op === 'max' ? ' ka sabse zyada' : (op === 'min' ? ' ka sabse kam' : ' ka jod')));
      var headOut = op === 'count' ? 'kitne' : ((gh[valAt] || 'Value') + opLbl);
      var g2 = [[gh[keyAt] || 'Naam', headOut]];
      order.forEach(function (k2) {
        var v2 = op === 'count' ? cnt[k2] : (op === 'avg' ? (cnt[k2] ? agg[k2] / cnt[k2] : 0) : agg[k2]);
        g2.push([k2, Math.round(v2 * 1000) / 1000]);
      });
      out = g2;
    }
    // v1.140.0: custom column - har row ke liye formula chalao, naya column jodo
    if (steps.customName && steps.customExpr && out.length > 1) {
      var hdr = out[0];
      var out2 = [hdr.concat([String(steps.customName)])];
      for (var rc = 1; rc < out.length; rc++) {
        var vals = {};
        for (var hc = 0; hc < hdr.length; hc++) vals[String(hdr[hc] == null ? '' : hdr[hc]).trim()] = out[rc][hc];
        var got = qEvalExpr(steps.customExpr, vals);
        out2.push(out[rc].concat([got]));
      }
      out = out2;
    }
    if (steps.header && out.length) { /* pehli row header hi rehti hai - bas bold karte hain */ }
    return out;
  }
  function qWriteSheet(name, rows) {
    var sh2 = { name: name, rows: Math.max(120, rows.length + 20), cols: 20, cells: {}, colW: {}, rowH: {}, freezeRow: false, filter: null };
    for (var r = 0; r < rows.length; r++) {
      for (var c = 0; c < rows[r].length; c++) {
        var v = rows[r][c];
        if (v === '' || v == null) continue;
        sh2.cells[Engine.refStr(c + 1, r + 1)] = { raw: String(v), style: {} };
      }
    }
    return sh2;
  }
  T.queryBuild = function (srcRef, steps, outName) {
    var parts = String(srcRef || '').toUpperCase().split(':');
    var p1 = Engine.parseRef(parts[0]), p2 = Engine.parseRef(parts[1] || parts[0]);
    if (!p1 || !p2) { App.toast('Source range theek nahi', 3000); return null; }
    var rg = { r1: Math.min(p1.r, p2.r), c1: Math.min(p1.c, p2.c), r2: Math.max(p1.r, p2.r), c2: Math.max(p1.c, p2.c) };
    var rows = qApplySteps(qRowsFromRange(rg), steps);
    var name = String(outName || '').trim().slice(0, 24);
    if (!name) { var n = 1; while (App.book.sheets['Query ' + n]) n++; name = 'Query ' + n; }
    if (App.book.sheets[name]) { App.toast('"' + name + '" sheet pehle se hai - doosra naam do'); return null; }
    App.pushUndo();
    var shNew = qWriteSheet(name, rows);
    App.book.sheets[name] = shNew;
    App.book.order.push(name);
    if (steps.header) {
      for (var c = 0; c < rows[0].length; c++) {
        var cellH = shNew.cells[Engine.refStr(c + 1, 1)];
        if (!cellH) cellH = shNew.cells[Engine.refStr(c + 1, 1)] = { raw: '', style: {} };
        cellH.style = cellH.style || {};
        cellH.style.b = true;
      }
    }
    App.book.queries = App.book.queries || [];
    App.book.queries.push({ src: Engine.refStr(rg.c1, rg.r1) + ':' + Engine.refStr(rg.c2, rg.r2), sheet: App.book.activeSheet, steps: JSON.parse(JSON.stringify(steps)), out: name, at: Date.now() });
    App.book.activeSheet = name;
    App.sel = { r: 1, c: 1, r2: 1, c2: 1 };
    App.buildGrid(); App.renderSheetTabs(); App.save();
    App.toast('"' + name + '" ban gayi - ' + rows.length + ' row, ' + (rows[0] ? rows[0].length : 0) + ' column', 3600);
    return name;
  };
  T.queryRefresh = function () {
    var qs = (App.book && App.book.queries) || [];
    if (!qs.length) { App.toast('Koi query save nahi hai - pehle "Query banao" chalao', 3200); return; }
    var done = 0;
    qs.forEach(function (q) {
      var parts = String(q.src).toUpperCase().split(':');
      var p1 = Engine.parseRef(parts[0]), p2 = Engine.parseRef(parts[1] || parts[0]);
      var srcSheet = App.book.sheets[q.sheet];
      if (!p1 || !p2 || !srcSheet) return;
      var rg = { r1: Math.min(p1.r, p2.r), c1: Math.min(p1.c, p2.c), r2: Math.max(p1.r, p2.r), c2: Math.max(p1.c, p2.c) };
      // v1.137.1: neeche nayi rows judi hon to range khud badhao (warna refresh purana data hi laata)
      var guard = 0;
      while (guard++ < 500) {
        var anyBelow = false;
        for (var cb = rg.c1; cb <= rg.c2; cb++) {
          if (String(App.displayText(rg.r2 + 1, cb) || '').trim() !== '') { anyBelow = true; break; }
        }
        if (!anyBelow) break;
        rg.r2++;
      }
      var rows = [];
      for (var r = rg.r1; r <= rg.r2; r++) {
        var row = [];
        for (var c = rg.c1; c <= rg.c2; c++) row.push(App.displayText(r, c));
        rows.push(row);
      }
      rows = qApplySteps(rows, q.steps);
      var out = App.book.sheets[q.out];
      if (!out) return;
      out.cells = {};
      for (var rr = 0; rr < rows.length; rr++) {
        for (var cc = 0; cc < rows[rr].length; cc++) {
          var v = rows[rr][cc];
          if (v === '' || v == null) continue;
          out.cells[Engine.refStr(cc + 1, rr + 1)] = { raw: String(v), style: (rr === 0 && q.steps.header) ? { b: true } : {} };
        }
      }
      done++;
    });
    if (done) { App.recalc(); App.buildGrid(); App.save(); App.toast(done + ' query refresh ho gayi'); }
    else App.toast('Query ka source sheet nahi mila', 3000);
  };
  // ===== v1.139.0: Append (do range neeche-neeche) aur Merge (key column se jodna) =====
  function qReadRef(ref) {
    // v1.139.1: "Sheet2!A1:B3" jaisa doosri sheet wala reference bhi chale
    var raw = String(ref || '').trim();
    var sheetName = null;
    var bang = raw.indexOf('!');
    if (bang > 0) { sheetName = raw.slice(0, bang).trim().replace(/^'|'$/g, ''); raw = raw.slice(bang + 1); }
    var parts = raw.toUpperCase().split(':');
    var p1 = Engine.parseRef(parts[0]), p2 = Engine.parseRef(parts[1] || parts[0]);
    if (!p1 || !p2) return null;
    var rg = { r1: Math.min(p1.r, p2.r), c1: Math.min(p1.c, p2.c), r2: Math.max(p1.r, p2.r), c2: Math.max(p1.c, p2.c) };
    if (!sheetName || sheetName === App.book.activeSheet) return qRowsFromRange(rg);
    var shX = App.book.sheets[sheetName];
    if (!shX) return null;
    var rows = [];
    for (var r = rg.r1; r <= rg.r2; r++) {
      var row = [];
      for (var c = rg.c1; c <= rg.c2; c++) {
        var cl = shX.cells[Engine.refStr(c, r)];
        row.push(cl && cl.raw != null ? String(cl.raw) : '');
      }
      rows.push(row);
    }
    return rows;
  }
  T.queryAppend = function (refA, refB, outName) {
    var a = qReadRef(refA), b = qReadRef(refB);
    if (!a || !b) { App.toast('Range theek nahi', 3000); return null; }
    var rows = a.map(function (r) { return r.slice(); });
    for (var i = 0; i < b.length; i++) {
      if (i === 0 && a.length && String(b[0][0] || '').trim() === String(a[0][0] || '').trim()) continue; // duplicate header chhodo
      rows.push(b[i].slice());
    }
    var name = String(outName || '').trim().slice(0, 24);
    if (!name) { var n = 1; while (App.book.sheets['Jod ' + n]) n++; name = 'Jod ' + n; }
    if (App.book.sheets[name]) { App.toast('"' + name + '" sheet pehle se hai'); return null; }
    App.pushUndo();
    var shNew = qWriteSheet(name, rows);
    App.book.sheets[name] = shNew; App.book.order.push(name);
    for (var c = 0; c < (rows[0] ? rows[0].length : 0); c++) {
      var ref2 = Engine.refStr(c + 1, 1);
      if (!shNew.cells[ref2]) shNew.cells[ref2] = { raw: '', style: {} };
      shNew.cells[ref2].style = shNew.cells[ref2].style || {};
      shNew.cells[ref2].style.b = true;
    }
    App.book.activeSheet = name;
    App.sel = { r: 1, c: 1, r2: 1, c2: 1 };
    App.buildGrid(); App.renderSheetTabs(); App.save();
    App.toast('"' + name + '" me ' + rows.length + ' row (append)', 3400);
    return name;
  };
  T.queryMerge = function (refA, refB, keyName, outName) {
    var a = qReadRef(refA), b = qReadRef(refB);
    if (!a || !b || a.length < 2 || b.length < 2) { App.toast('Dono range me header + data chahiye', 3200); return null; }
    var hA = a[0], hB = b[0];
    var kA = -1, kB = -1;
    var kn = String(keyName || '').trim().toLowerCase();
    for (var i2 = 0; i2 < hA.length; i2++) if (String(hA[i2]).trim().toLowerCase() === kn) { kA = i2; break; }
    for (var j2 = 0; j2 < hB.length; j2++) if (String(hB[j2]).trim().toLowerCase() === kn) { kB = j2; break; }
    if (kA < 0 || kB < 0) { App.toast('"' + keyName + '" column dono range me nahi mila', 3600); return null; }
    var idx = {};
    for (var rb = 1; rb < b.length; rb++) {
      var kb = String(b[rb][kB] == null ? '' : b[rb][kB]).trim().toLowerCase();
      if (!kb || idx.hasOwnProperty(kb)) continue;
      idx[kb] = b[rb];
    }
    var extra = [];
    for (var hb = 0; hb < hB.length; hb++) if (hb !== kB) extra.push(hb);
    var rows = [hA.concat(extra.map(function (h) { return hB[h]; }))];
    for (var ra = 1; ra < a.length; ra++) {
      var ka = String(a[ra][kA] == null ? '' : a[ra][kA]).trim().toLowerCase();
      var match = idx[ka];
      var line = a[ra].slice();
      extra.forEach(function (h) { line.push(match ? match[h] : ''); });
      rows.push(line);
    }
    var name = String(outName || '').trim().slice(0, 24);
    if (!name) { var n2 = 1; while (App.book.sheets['Merge ' + n2]) n2++; name = 'Merge ' + n2; }
    if (App.book.sheets[name]) { App.toast('"' + name + '" sheet pehle se hai'); return null; }
    App.pushUndo();
    var shNew = qWriteSheet(name, rows);
    App.book.sheets[name] = shNew; App.book.order.push(name);
    for (var c2 = 0; c2 < rows[0].length; c2++) {
      var ref3 = Engine.refStr(c2 + 1, 1);
      if (!shNew.cells[ref3]) shNew.cells[ref3] = { raw: '', style: {} };
      shNew.cells[ref3].style = shNew.cells[ref3].style || {};
      shNew.cells[ref3].style.b = true;
    }
    App.book.activeSheet = name;
    App.sel = { r: 1, c: 1, r2: 1, c2: 1 };
    App.buildGrid(); App.renderSheetTabs(); App.save();
    App.toast('"' + name + '" me ' + (rows.length - 1) + ' row merge hui', 3400);
    return name;
  };
  T.queryJoinDialog = function () {
    var rg = App.range();
    var wrap = App.el('div');
    wrap.appendChild(App.el('p', 'hint', 'Do range ko jodo. Append = neeche-neeche (rows badhti hain). Merge = ek common column (jaise Naam) se aamne-saamne - dusri range ke column pehli me jud jate hain.'));
    function field(id, label, val, ph) {
      var f = App.el('div', 'field');
      f.appendChild(App.el('label', null, label));
      var inp = App.el('input'); inp.type = 'text'; inp.id = id; inp.value = val || ''; if (ph) inp.placeholder = ph;
      inp.style.cssText = 'width:100%;padding:8px;border:1px solid #d7e3e0;border-radius:9px';
      f.appendChild(inp); wrap.appendChild(f); return inp;
    }
    var inA = field('qjA', 'Pehli range', Engine.refStr(rg.c1, rg.r1) + ':' + Engine.refStr(rg.c2, rg.r2));
    var inB = field('qjB', 'Doosri range', '', 'jaise Sheet2!A1:C20');
    var inKey = field('qjKey', 'Merge ka common column ka naam', '', 'jaise Naam (append me khaali chhodo)');
    var inName = field('qjName', 'Nayi sheet ka naam (khaali chhodo to apne aap)', '');
    var row = App.el('div', 'chip-row');
    var bA = App.el('button', 'chip', 'Append (neeche jodo)');
    bA.onclick = function () { if (T.queryAppend(inA.value, inB.value, inName.value)) App.closeModal(); };
    var bM = App.el('button', 'chip', 'Merge (column se jodo)');
    bM.onclick = function () { if (T.queryMerge(inA.value, inB.value, inKey.value, inName.value)) App.closeModal(); };
    row.appendChild(bA); row.appendChild(bM);
    wrap.appendChild(row);
    App.modal({ title: 'Do range jodo (Append / Merge)', body: wrap, buttons: [{ label: 'Band karo', kind: 'ghost' }] });
  };

  T.queryDialog = function () {
    var rg = App.range();
    var wrap = App.el('div');
    wrap.appendChild(App.el('p', 'hint', 'Chuni hui range se ek nayi sheet banao - jaise Power Query me. Steps chuno, natija nayi sheet me aayega, aur recipe save rahegi (baad me Refresh se dobara chalao).'));
    var f1 = App.el('div', 'field');
    f1.appendChild(App.el('label', null, 'Source range'));
    var inSrc = App.el('input'); inSrc.type = 'text';
    inSrc.style.cssText = 'width:100%;padding:8px;border:1px solid #d7e3e0;border-radius:9px';
    inSrc.value = Engine.refStr(rg.c1, rg.r1) + ':' + Engine.refStr(rg.c2, rg.r2);
    f1.appendChild(inSrc); wrap.appendChild(f1);
    var f2 = App.el('div', 'field');
    f2.appendChild(App.el('label', null, 'Nayi sheet ka naam (khaali chhodo to apne aap)'));
    var inName = App.el('input'); inName.type = 'text'; inName.placeholder = 'Query 1';
    inName.style.cssText = 'width:100%;padding:8px;border:1px solid #d7e3e0;border-radius:9px';
    f2.appendChild(inName); wrap.appendChild(f2);
    wrap.appendChild(App.el('p', 'hint', 'Kaun se step lagao:'));
    var boxes = {};
    [['header', 'Pehli row header banao (bold)'], ['trim', 'Aage-peeche ke space hatao (trim)'],
     ['dropEmpty', 'Khaali rows hatao'], ['dedupe', 'Duplicate rows hatao'],
     ['unpivot', 'Unpivot - chaudi sheet ko lamba karo (pehla column key)'],
     ['group', 'Group by - pehle column ke hisaab se jod (dusra column sum)']].forEach(function (o) {
      var lab = App.el('label');
      lab.style.cssText = 'display:flex;gap:8px;align-items:center;margin:6px 0;font-size:13.5px';
      var cb = App.el('input'); cb.type = 'checkbox'; cb.checked = (o[0] === 'header');
      boxes[o[0]] = cb;
      lab.appendChild(cb); lab.appendChild(App.el('span', null, o[1]));
      wrap.appendChild(lab);
    });
    // v1.140.0: custom column (formula se naya column)
    var cf1 = App.el('div', 'field');
    cf1.appendChild(App.el('label', null, 'Naya column (formula se) - naam'));
    var inCName = App.el('input'); inCName.type = 'text'; inCName.placeholder = 'jaise Total ya Pura naam';
    inCName.style.cssText = 'width:100%;padding:8px;border:1px solid #d7e3e0;border-radius:9px';
    cf1.appendChild(inCName); wrap.appendChild(cf1);
    var cf2 = App.el('div', 'field');
    cf2.appendChild(App.el('label', null, 'Uska formula - column naam [ ] me likho'));
    var inCExpr = App.el('input'); inCExpr.type = 'text'; inCExpr.placeholder = 'jaise [Amount]*2 ya [Naam]&" "&[Shehar]';
    inCExpr.style.cssText = 'width:100%;padding:8px;border:1px solid #d7e3e0;border-radius:9px';
    cf2.appendChild(inCExpr); wrap.appendChild(cf2);
    // v1.141.0: group by ke options
    var gRow = App.el('div');
    gRow.style.cssText = 'display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin:2px 0 8px';
    gRow.appendChild(App.el('span', null, 'Group by:'));
    var inGKey = App.el('input'); inGKey.type = 'text'; inGKey.placeholder = 'column (khaali = pehla)';
    var inGCol = App.el('input'); inGCol.type = 'text'; inGCol.placeholder = 'jod ka column';
    var selGOp = App.el('select');
    [['sum', 'Jod (sum)'], ['count', 'Kitne (count)'], ['avg', 'Ausat (average)'], ['max', 'Sabse zyada'], ['min', 'Sabse kam']].forEach(function (o4) {
      var op4 = App.el('option', null, o4[1]); op4.value = o4[0]; selGOp.appendChild(op4);
    });
    [inGKey, inGCol, selGOp].forEach(function (x4) { x4.style.cssText = 'padding:6px;border:1px solid #d7e3e0;border-radius:8px;font-size:12.5px'; });
    gRow.appendChild(inGKey); gRow.appendChild(inGCol); gRow.appendChild(selGOp);
    wrap.appendChild(gRow);
    var b = App.el('button', 'btn primary', 'Query banao');
    b.onclick = function () {
      var steps = {};
      Object.keys(boxes).forEach(function (k) { if (boxes[k].checked) steps[k] = true; });
      if (steps.group) {
        if (String(inGKey.value || '').trim()) steps.groupKey = String(inGKey.value).trim();
        if (String(inGCol.value || '').trim()) steps.groupCol = String(inGCol.value).trim();
        steps.groupOp = selGOp.value || 'sum';
      }
      if (String(inCName.value || '').trim()) {
        if (!String(inCExpr.value || '').trim()) { App.toast('Naye column ka formula likho', 3000); return; }
        steps.customName = String(inCName.value).trim().slice(0, 40);
        steps.customExpr = String(inCExpr.value).trim();
      }
      if (!Object.keys(steps).length) { App.toast('Kam se kam ek step chuno', 2800); return; }
      var made = T.queryBuild(inSrc.value, steps, inName.value);
      if (made) App.closeModal();
    };
    wrap.appendChild(b);
    App.modal({ title: 'Query banao (Power Query jaisa)', body: wrap, buttons: [{ label: 'Band karo', kind: 'ghost' }] });
  };

  T.sparkDialog = function () {
    var rg = App.range();
    var wrap = App.el('div');
    wrap.appendChild(App.el('p', 'hint', 'Chuni hui range ka trend ek cell ke andar chhota chart ban jayega.'));
    var f1 = App.el('div', 'field');
    f1.appendChild(App.el('label', null, 'Data range'));
    var inRange = App.el('input');
    inRange.type = 'text';
    inRange.style.cssText = 'width:100%;padding:8px;border:1px solid #d7e3e0;border-radius:9px';
    inRange.value = Engine.refStr(rg.c1, rg.r1) + ':' + Engine.refStr(rg.c2, rg.r2);
    f1.appendChild(inRange); wrap.appendChild(f1);
    var f2 = App.el('div', 'field');
    f2.appendChild(App.el('label', null, 'Chart kis cell me dikhe'));
    var inTarget = App.el('input');
    inTarget.type = 'text';
    inTarget.style.cssText = 'width:100%;padding:8px;border:1px solid #d7e3e0;border-radius:9px';
    inTarget.value = Engine.refStr(Math.min(rg.c2 + 1, 26), rg.r1);
    f2.appendChild(inTarget); wrap.appendChild(f2);
    var f3 = App.el('div', 'field');
    f3.appendChild(App.el('label', null, 'Kaisa chart'));
    var sel = App.el('select');
    sel.style.cssText = 'width:100%;padding:8px;border:1px solid #d7e3e0;border-radius:9px';
    [['line', 'Line (rekha)'], ['bar', 'Bar (khamba)']].forEach(function (o) {
      var op = App.el('option', null, o[1]); op.value = o[0]; sel.appendChild(op);
    });
    f3.appendChild(sel); wrap.appendChild(f3);
    var b = App.el('button', 'btn primary', 'Sparkline lagao');
    b.onclick = function () {
      var t = String(inTarget.value || '').replace(/\s/g, '').toUpperCase();
      var r2 = Engine.parseRef(t);
      var rn = String(inRange.value || '').trim().toUpperCase().split(':');
      var p1 = Engine.parseRef(rn[0]), p2 = Engine.parseRef(rn[1] || rn[0]);
      if (!r2 || !p1 || !p2) { App.toast('Range ya cell theek nahi', 3000); return; }
      App.closeModal();
      T.sparkApply(t, Engine.refStr(p1.c, p1.r) + ':' + Engine.refStr(p2.c, p2.r), sel.value);
    };
    wrap.appendChild(b);
    App.modal({ title: 'Sparkline', body: wrap, buttons: [{ label: 'Band karo', kind: 'ghost' }] });
  };

  T.sparkApply = function (targetRef, range, type) {
    var sh = App.sheet();
    if (!sh.sparklines) sh.sparklines = {};
    sh.sparklines[targetRef] = { range: range, type: type || 'line' };
    App.pushUndo();
    App.paintAll();
    if (App.save) { try { App.save(); } catch (e) { } }
    App.toast('Sparkline lag gaya - ' + targetRef + ' me trend dikhega', 3200);
  };

  T.sparkClear = function () {
    var sh = App.sheet();
    var ref = Engine.refStr(App.sel.c, App.sel.r);
    if (!sh.sparklines || !sh.sparklines[ref]) { App.toast('Is cell me sparkline nahi hai', 2600); return; }
    delete sh.sparklines[ref];
    App.paintAll();
    if (App.save) { try { App.save(); } catch (e) { } }
    App.toast('Sparkline hata diya', 2400);
  };

  function sparkFor(ref) {
    var sh = App.sheet();
    return sh && sh.sparklines ? sh.sparklines[ref] : null;
  }

  // v1.132.9: apne order se sort (Excel ka custom list) - jaise Chhota/Madhya/Bada
  T.customSortDialog = function () {
    var wrap = App.el('div');
    wrap.appendChild(App.el('p', 'hint', 'Apna order likho - comma ya nayi line se alag. Chuni hui range ki pehli column isi order me lagegi. Jo list me nahi hai wo aakhir me aa jayega.'));
    var ta = App.el('textarea');
    ta.rows = 6;
    ta.style.cssText = 'width:100%;padding:8px;border:1px solid #d7e3e0;border-radius:9px;font-size:14px';
    ta.value = 'Chhota, Madhya, Bada';
    wrap.appendChild(ta);
    var lab = App.el('label');
    lab.style.cssText = 'display:flex;align-items:center;gap:8px;font-size:13px;margin:10px 0';
    var cb = App.el('input'); cb.type = 'checkbox'; cb.checked = (App.range().r1 === 1);
    lab.appendChild(cb);
    lab.appendChild(App.el('span', null, 'Pehli row header hai (ise mat chhedo)'));
    wrap.appendChild(lab);
    var b = App.el('button', 'btn primary', 'Sort karo');
    b.onclick = function () {
      var list = String(ta.value || '').split(/[\n,]+/).map(function (x) { return x.trim(); }).filter(function (x) { return x !== ''; });
      if (!list.length) { App.toast('Pehle order likho', 2600); return; }
      App.closeModal();
      T.customSortApply(list, !!cb.checked);
    };
    wrap.appendChild(b);
    App.modal({ title: 'Apne order se sort', body: wrap, buttons: [{ label: 'Band karo', kind: 'ghost' }] });
  };

  T.customSortApply = function (list, hasHeader) {
    var rg = App.range();
    var range = (rg.r2 > rg.r1) ? rg : usedRange();
    var start = hasHeader ? range.r1 + 1 : range.r1;
    if (start >= range.r2) { App.toast('Sort karne ke liye 2 se zyada row chahiye', 3000); return; }
    var rank = {};
    list.forEach(function (v, i) { rank[String(v).trim().toLowerCase()] = i; });
    var rows = [];
    for (var r = start; r <= range.r2; r++) {
      var cells = [];
      for (var c = range.c1; c <= range.c2; c++) {
        var cell = App.getCell(r, c);
        cells.push(cell ? { raw: cell.raw == null ? '' : String(cell.raw), style: cell.style ? JSON.parse(JSON.stringify(cell.style)) : {}, note: cell.note ? String(cell.note) : '', type: cell.type || null } : null);
      }
      var key = App.displayText(r, range.c1);
      rows.push({ r: r, cells: cells, key: String(key == null ? '' : key).trim().toLowerCase() });
    }
    rows.sort(function (a, b) {
      var ra = rank.hasOwnProperty(a.key) ? rank[a.key] : 9999;
      var rb = rank.hasOwnProperty(b.key) ? rank[b.key] : 9999;
      if (ra !== rb) return ra - rb;
      if (ra === 9999) return a.key < b.key ? -1 : (a.key > b.key ? 1 : 0);
      return 0;
    });
    App.pushUndo();
    for (var i = 0; i < rows.length; i++) {
      var tr = start + i;
      for (var j = 0; j < rows[i].cells.length; j++) {
        var tc = range.c1 + j;
        var src = rows[i].cells[j];
        if (!src) { App.setRaw(tr, tc, ''); continue; }
        var sraw = src.raw;
        // v1.133.5: formula row ke saath chalta hai (Excel jaisa) - purani row ka ref nahi rehta
        if (typeof sraw === 'string' && sraw.charAt(0) === '=' && rows[i].r !== tr) sraw = shiftFormula(sraw, tr - rows[i].r, 0);
        App.setRaw(tr, tc, sraw);
        var dst = App.ensureStyle(tr, tc);
        Object.keys(dst).forEach(function (k) { delete dst[k]; });
        Object.keys(src.style || {}).forEach(function (k) { dst[k] = src.style[k]; });
        if (src.type) { var cc = App.ensureCell(tr, tc); cc.type = src.type; }
      }
    }
    App.recalc(); App.rebuild();
    if (App.save) { try { App.save(); } catch (e) { } }
    App.toast(rows.length + ' row apne order se lag gayi');
  };

  // v1.132.8: TABLE (auto-expand) - Excel jaisa. Table banao, neeche nayi row likho to
  // table khud badh jata hai aur pichhli row ka format/formula le leta hai.
  T.makeTable = function () {
    var rg = App.range();
    if (rg.r2 - rg.r1 < 1) { App.toast('Kam se kam 2 row chuno (pehli row header banegi)', 3200); return; }
    var sh = App.sheet();
    App.pushUndo();
    sh.tableRng = { r1: rg.r1, c1: rg.c1, r2: rg.r2, c2: rg.c2 };
    sh.tableStyle = true;
    for (var c = rg.c1; c <= rg.c2; c++) {
      var st = App.ensureStyle(rg.r1, c);
      st.b = true;
    }
    App.rebuild();
    if (App.save) { try { App.save(); } catch (e) { } }
    App.toast('Table ban gaya - neeche nayi row likho to table khud badh jayega', 4200);
  };

  T.removeTable = function () {
    var sh = App.sheet();
    if (!sh.tableRng) { App.toast('Koi table nahi hai', 2600); return; }
    delete sh.tableRng;
    App.rebuild();
    if (App.save) { try { App.save(); } catch (e) { } }
    App.toast('Table hata diya (data waisa hi hai)', 3000);
  };

  App.tableAutoExpand = function (r, c) {
    var sh = App.sheet();
    var extra = [];
    var t = sh && sh.tableRng;
    if (!t) return false;
    if (c < t.c1 || c > t.c2) return false;
    if (r !== t.r2 + 1) return false;
    // row table ke theek neeche likhi gayi - table bada karo aur pichhli row ka roop/formula le lo
    for (var cc = t.c1; cc <= t.c2; cc++) {
      var above = App.getCell(t.r2, cc);
      var stA = above && above.style ? above.style : null;
      if (stA && Object.keys(stA).length) {
        var dst = App.ensureStyle(r, cc);
        Object.keys(dst).forEach(function (k) { delete dst[k]; });
        Object.keys(stA).forEach(function (k) { dst[k] = stA[k]; });
      }
      var me = App.getCell(r, cc);
      var prevCell = me;
      if (above && typeof above.raw === 'string' && above.raw.charAt(0) === '=' && (!me || me.raw == null || me.raw === '')) {
        var shifted = '=' + above.raw.slice(1).replace(/(\$?)([A-Za-z]{1,3})(\$?)([0-9]{1,7})/g, function (m, cabs, col, rabs, row) {
          var nc = Engine.colToNum(col), nr = parseInt(row, 10) + (rabs ? 0 : 1);
          return cabs + Engine.numToCol(nc) + rabs + nr;
        });
        extra.push({
          ref: Engine.refStr(cc, r),
          raw: prevCell && prevCell.raw != null ? String(prevCell.raw) : '',
          style: prevCell && prevCell.style ? JSON.parse(JSON.stringify(prevCell.style)) : null
        });
        App.setRaw(r, cc, shifted);
      }
    }
    // v1.135.0: auto bhare cell bhi usi undo step me - undo se row aur uska formula dono jate hain
    if (extra.length) {
      var top = App.undoStack[App.undoStack.length - 1];
      if (top && top.cell && top.s === App.book.activeSheet) top.extra = (top.extra || []).concat(extra);
    }
    t.r2 = r;
    App.toast('Table badh gaya - row ' + r + ' ab table me hai', 2600);
    return true;
  };

  // v1.132.7: Excel jaisa Remove Duplicates - header option + summary + value-based compare
  T.removeDuplicates = function () {
    var wrap = App.el('div');
    wrap.appendChild(App.el('p', 'hint', 'Chune hue hisse me ek jaise (duplicate) rows hata do. Pehli row header hai to usko chhod denge.'));
    var lab = App.el('label');
    lab.style.cssText = 'display:flex;align-items:center;gap:8px;font-size:14px;margin:6px 0 10px';
    var cb = App.el('input'); cb.type = 'checkbox'; cb.checked = true;
    lab.appendChild(cb);
    lab.appendChild(App.el('span', null, 'Pehli row header hai (use mat hatao)'));
    wrap.appendChild(lab);
    var b = App.el('button', 'btn primary', 'Duplicate hatao');
    b.onclick = function () { App.closeModal(); T.removeDuplicatesApply(!!cb.checked); };
    wrap.appendChild(b);
    App.modal({ title: 'Duplicate hatao', body: wrap, buttons: [{ label: 'Band karo', kind: 'ghost' }] });
  };

  T.removeDuplicatesApply = function (hasHeader) {
    var rg = App.range();
    var range = (rg.r2 > rg.r1) ? rg : usedRange();
    var start = hasHeader ? range.r1 + 1 : range.r1;
    if (start > range.r2) { App.toast('Data ki row hi nahi hai'); return; }
    var seen = {}, removed = 0, kept = [], dupList = [];
    function keyOf(r) {
      var k = '';
      for (var c = range.c1; c <= range.c2; c++) {
        var res = App.valueOf(r, c);
        var v = res && res.v;
        var part;
        if (v === null || v === undefined || v === '') part = '\u0002';
        else if (typeof v === 'number') part = 'n:' + v;
        else if (typeof v === 'boolean') part = 'b:' + v;
        else part = 't:' + String(v).trim().toLowerCase();
        k += part + '\u0001';
      }
      return k;
    }
    for (var r = start; r <= range.r2; r++) {
      var key = keyOf(r);
      if (key === '\u0002\u0001'.repeat(range.c2 - range.c1 + 1)) continue;   // poori row khaali
      if (seen[key]) { removed++; dupList.push(r); continue; }
      seen[key] = 1; kept.push(r);
    }
    if (!removed) { App.toast('Koi duplicate nahi mila - sab ' + kept.length + ' row alag hain'); return; }
    App.pushUndo();
    var sh = App.sheet();
    var newCells = {};
    for (var ref in sh.cells) {
      var p2 = Engine.parseRef(ref); if (!p2) continue;
      if (p2.r >= start && p2.r <= range.r2) {
        var idx = kept.indexOf(p2.r);
        if (idx < 0) continue;
        var nRow = start + idx;
        var mv = sh.cells[ref];
        // v1.133.5: row upar khisakne par formula bhi apni nayi row par aa jata hai
        if (mv && nRow !== p2.r && typeof mv.raw === 'string' && mv.raw.charAt(0) === '=') {
          mv = JSON.parse(JSON.stringify(mv));
          mv.raw = shiftFormula(mv.raw, nRow - p2.r, 0);
          delete mv.ast; delete mv.astSrc;
        }
        newCells[Engine.refStr(p2.c, nRow)] = mv;
      } else newCells[ref] = sh.cells[ref];
    }
    sh.cells = newCells;
    App.recalc(); App.rebuild();
    if (App.save) { try { App.save(); } catch (e) { } }
    App.toast(removed + ' duplicate row hat gayi, ' + kept.length + ' unique row bachi');
  };

  T.toggleWrap = function () {
    App.pushUndo();
    var st = App.styleOf(App.sel.r, App.sel.c);
    var on = !st.wrap;
    eachSelected(function (r, c) {
      var st2 = App.ensureStyle(r, c);
      if (on) st2.wrap = true; else delete st2.wrap;
    });
    App.paintAll(); App.save();
    App.toast(on ? 'Wrap chalu - text toot kar dikhega' : 'Wrap band');
  };

  T.toggleFreezeCol = function () {
    var sh = App.sheet();
    sh.freezeCol = !sh.freezeCol;
    App.buildGrid(); App.save();
    App.toast(sh.freezeCol ? 'Pehla column ab baayein hi rahega' : 'Column freeze band');
  };

  T.historyDialog = function () {
    var hist = App.historyList ? App.historyList() : [];
    var wrap = App.el('div');
    wrap.appendChild(App.el('p', 'hint', 'Pichhle 8 save yahan hain (har 1 minute me ek). Wapas laane par abhi ka kaam un-done nahi hota, par sheet purani ho jaati hai.'));
    if (!hist.length) {
      wrap.appendChild(App.el('p', 'hint', 'Abhi koi purana version nahi hai. Thodi der kaam karo, phir dekho.'));
    }
    hist.slice().reverse().forEach(function (h, k) {
      var idx = hist.length - 1 - k;
      var b = App.el('button', 'dbtn');
      var when = new Date(h.ts);
      var pad2 = function (n) { return (n < 10 ? '0' : '') + n; };
      var label = pad2(when.getDate()) + '/' + pad2(when.getMonth() + 1) + ' ' + pad2(when.getHours()) + ':' + pad2(when.getMinutes());
      var cells = 0;
      try { var bk = JSON.parse(h.body); (bk.sheets || []).forEach(function (sh) { cells += Object.keys(sh.cells || {}).length; }); } catch (e) { }
      var t2 = App.el('span');
      t2.appendChild(App.el('b', null, label));
      t2.appendChild(App.el('small', null, cells + ' cell wala version'));
      b.appendChild(App.el('span', 'di', ''));
      b.appendChild(t2);
      b.onclick = function () {
        if (!App.historyRestore(idx)) { App.toast('Ye version nahi khul paya'); return; }
        App.closeModal();
        App.applyDark && App.applyDark();
        App.buildGrid(); App.recalc(); App.paintAll(); App.renderSheetTabs && App.renderSheetTabs();
        App.toast('Purana version wapas aa gaya (' + label + ')');
      };
      wrap.appendChild(b);
    });
    App.modal({ title: 'Purane version (history)', body: wrap, buttons: [{ label: 'Band karo', kind: 'ghost' }] });
  };

  T.toggleTableStyle = function () {
    var sh = App.sheet();
    sh.tableStyle = !sh.tableStyle;
    App.save(); App.paintAll();
    App.toast(sh.tableStyle ? 'Table style chalu (ek-ek row ka rang)' : 'Table style band');
  };

  T.toggleContrast = function () {
    App.book.hc = !App.book.hc;
    document.body.classList.toggle('hc', !!App.book.hc);
    App.save();
    App.toast(App.book.hc ? 'High contrast chalu (saaf dikhega)' : 'High contrast band');
  };

  T.toggleGridlines = function () {
    App.book.noGrid = !App.book.noGrid;
    document.body.classList.toggle('no-grid', !!App.book.noGrid);
    App.save();
    App.toast(App.book.noGrid ? 'Gridlines band - sirf data dikhega' : 'Gridlines wapas chalu');
  };

  T.toggleFormulaBar = function () {
    App.book.noFx = !App.book.noFx;
    var fb = document.querySelector('.formula-bar');
    if (fb) fb.style.display = App.book.noFx ? 'none' : '';
    App.save();
    App.toast(App.book.noFx ? 'Formula bar chhup gaya' : 'Formula bar wapas');
  };

  T.toggleDark = function () {
    App.book.dark = !App.book.dark;
    App.applyDark();
    App.save();
    App.toast(App.book.dark ? 'Dark mode chalu' : 'Dark mode band');
  };

  var KEYS = [
    ['Ctrl + C / X / V', 'Copy / Cut / Paste'],
    ['Ctrl + Z / Ctrl + Y', 'Undo (peeche) / Redo (aage)'],
    ['Ctrl + B / I / U', 'Mota / Tircha / Neeche rekha'],
    ['Ctrl + S', 'File save karo (.szy download)'],
    ['Ctrl + O', 'File kholo'],
    ['Ctrl + F ya Ctrl + H', 'Dhoondo aur badlo (Find & Replace)'],
    ['Ctrl + A', 'Poori sheet chuno'],
    ['Delete', 'Chune hue cell khaali karo'],
    ['Ctrl + Home / Ctrl + End', 'Sheet ke shuru / aakhir mein jao'],
    ['Ctrl + Arrow', 'Data ke aakhir tak jump karo'],
    ['Shift + Arrow', 'Selection badhao'],
    ['Ctrl + Space / Shift + Space', 'Poora column / poori row chuno'],
    ['Alt + Enter', 'Ek cell mein nayi line'],
    ['F2 ya Enter', 'Cell ko badlo (edit)'],
    ['Ctrl + ;', 'Aaj ki tareekh daalo'],
    ['Ctrl + PageUp / PageDown', 'Agli / pichli sheet'],
    ['Tab / Shift + Tab', 'Aage / peeche wale cell par jao'],
    ['Ctrl + D / Ctrl + R', 'Upar wali value neeche / baayein wali daayein bharo'],
    ['Enter / Shift + Enter', 'Neeche / upar wale cell par jao'],
    ['=ROW() / =COLUMN()', 'Is cell ki row / column number']
  ];

  T.helpSheet = function () {
    var rows = TOOLS.filter(function (t) { return !t.sep; }).map(function (t) {
      return '<tr><td style="padding:4px 6px;font-weight:700;white-space:nowrap">' + (t.ico || '') + ' ' + t.lbl + '</td><td style="padding:4px 6px" class="hint">' + t.tip + '</td></tr>';
    }).join('');
    var body =
      '<p class="hint" style="margin-top:0">Har button ka matlab - ek jagah. Kuch bhi samajh na aaye to "Seekho" dabao, 5 minute ka tour chalta hai.</p>' +
      '<table style="width:100%;border-collapse:collapse">' + rows + '</table>' +
      '<h4 style="margin:16px 0 6px">Keyboard shortcut (Excel jaise)</h4>' +
      '<table style="width:100%;border-collapse:collapse">' + KEYS.map(function (row) {
        return '<tr><td style="padding:4px 6px;white-space:nowrap"><span class="kbd">' + row[0] + '</span></td><td style="padding:4px 6px" class="hint">' + row[1] + '</td></tr>';
      }).join('') + '</table>' +
      '<h4 style="margin:16px 0 6px">Chhote tips</h4>' +
      '<p class="hint">• Cell par <b>do baar tap</b> karo to likhne ka box khulta hai.<br>' +
      '• Upar wale <b>fx</b> box mein seedha formula likh sakte ho, jaise <span class="kbd">=SUM(B2:B10)</span><br>' +
      '• Formula hamesha <b>=</b> se shuru hota hai.<br>' +
      '• Ek hi jaise number neeche bharne ke liye: cell chuno, dabao <span class="kbd">Ctrl</span>+<span class="kbd">D</span><br>' +
      '• Sab kuch apne aap save hota hai - phone band karke wapas kholo, data wahin milega.</p>';
    App.modal({ title: 'Madad - kaise kya karein', body: body, buttons: [{ label: 'Samajh gaya', kind: 'primary' }] });
  };
})();

/* ===== tools2.js ===== */
/* Sheetzy tools 2 - file save/open (CSV + XLSX), print, charts */
(function () {
  'use strict';
  var T = window.Tools, App = window.App;

  function download(blob, filename) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { document.body.removeChild(a); URL.revokeObjectURL(url); }, 1500);
  }

  function gridValues() {
    var used = T.usedRange();
    var out = [];
    for (var r = used.r1; r <= used.r2; r++) {
      var row = [];
      for (var c = used.c1; c <= used.c2; c++) {
        var res = App.valueOf(r, c);
        row.push(res.kind === 'number' ? String(res.v) : App.displayText(r, c));
      }
      out.push(row);
    }
    return { rows: out, used: used };
  }

  // ---------------- Sheetzy .szy file ----------------
  T.saveSZY = function () {
    if (App.editing) App.commitEdit();
    var payload = { app: 'Sheetzy', format: 'szy', version: 1, savedAt: new Date().toISOString(), book: App.book };
    var name = String(App.book.name || App.book.activeSheet || 'meri-sheet')
      .replace(/[^\w\u0900-\u097F -]/g, '').trim() || 'meri-sheet';
    download(new Blob([JSON.stringify(payload)], { type: 'application/json' }), name + '.szy');
    App.save(true);
    markBackup();
    App.toast('.szy file download ho gayi - "Kholo" se wapas khulegi', 2600);
  };

  function szyPayload() {
    if (App.editing) App.commitEdit();
    var payload = { app: 'Sheetzy', format: 'szy', version: 1, savedAt: new Date().toISOString(), book: App.book };
    var name = String(App.book.name || App.book.activeSheet || 'meri-sheet')
      .replace(/[^\w\u0900-\u097F -]/g, '').trim() || 'meri-sheet';
    return { payload: payload, name: name, json: JSON.stringify(payload) };
  }
  function markBackup() { try { localStorage.setItem('sheetzyLastBackup', new Date().toISOString()); } catch (e) { } }

  // v1.10.0 - "Bhejo": .szy WhatsApp / kisi bhi app se share (#share)
  T.shareSZY = function () {
    var d = szyPayload();
    App.save(true);
    var file;
    try { file = new File([d.json], d.name + '.szy', { type: 'application/json' }); } catch (e) { file = null; }
    if (file && navigator.canShare && navigator.share && navigator.canShare({ files: [file] })) {
      navigator.share({ files: [file], title: d.name, text: d.name + ' - Sheetzy file (Kholo se khulegi)' })
        .then(function () { markBackup(); App.toast('File bhej di - "Kholo" se wapas khulegi', 3000); })
        .catch(function () { });
      return;
    }
    download(new Blob([d.json], { type: 'application/json' }), d.name + '.szy');
    markBackup();
    App.toast('Share yahan nahi chalta - .szy download kar di, WhatsApp se bhej do', 3400);
  };

  function readSZY(f) {
    T.addRecent(f.name, 'szy');
    var fr = new FileReader();
    fr.onload = function () {
      try {
        var txt = String(fr.result || '');
        if (txt.length > 20000000) throw new Error('file 20 MB se badi hai');
        if (/"format"\s*:\s*"szy-enc"/.test(txt)) { T.openEncrypted(txt, f.name); return; }
        var data;
        try { data = JSON.parse(txt); }
        catch (pe) { throw new Error('ye file .szy jaisi nahi lagti (ya kharab ho gayi hai) - asli .szy file chuno ya purani backup kholo'); }
        T._applyBookPayload(data, f.name || 'file');
      } catch (e) {
        App.toast('File padhne mein dikkat: ' + e.message, 3600);
      }
    };
    fr.readAsText(f);
  }

  T._applyBookPayload = function (data, label) {
    try {
        var book = data && data.book ? data.book : (data && data.sheets ? data : null);
    if (!book || !book.sheets || !book.order || !book.order.length) throw new Error('is file me Sheetzy ka data nahi mila - file kharab hai ya doosri app ki file hai');
    // ---- validate: har order naam ki sheet honi chahiye ----
    var clean = [], seen = {};
    for (var oi = 0; oi < book.order.length; oi++) {
      var nm0 = String(book.order[oi] || '');
      if (!nm0 || !book.sheets[nm0] || seen[nm0]) continue;
      seen[nm0] = 1; clean.push(nm0);
    }
    if (!clean.length) throw new Error('file me koi sheet theek nahi mili');
    book.order = clean;
    Object.keys(book.sheets).forEach(function (k) {
      var sh = book.sheets[k];
      if (!sh || typeof sh !== 'object') { delete book.sheets[k]; return; }
      sh.cells = (sh.cells && typeof sh.cells === 'object') ? sh.cells : {};
      sh.colW = sh.colW || {}; sh.rowH = sh.rowH || {};
      var rr = Math.trunc(Number(sh.rows) || 120); var cc = Math.trunc(Number(sh.cols) || 20);
      sh.rows = Math.min(100000, Math.max(1, rr));
      sh.cols = Math.min(100000, Math.max(1, cc));
    });
    App.pushUndo();
    App.book = book;
    if (!App.book.sheets[App.book.activeSheet]) App.book.activeSheet = App.book.order[0];
    App.sel = { r: 1, c: 1, r2: 1, c2: 1 };
    App.applyEasy();
    App.buildGrid();
    App.renderSheetTabs();
    App.save(true);
    if (App.sheet() && App.sheet().chart && T.restoreChart) T.restoreChart();
    App.toast('Khul gayi: ' + (label || 'file'), 2400);
    } catch (e) {
      var msg = String(e && e.message || '');
      if (/JSON|Unexpected|token/i.test(msg)) msg = 'ye file .szy jaisi nahi lagti (ya kharab ho gayi hai) - asli .szy file chuno ya purani backup kholo';
      App.toast('File nahi khuli: ' + msg, 5200);
    }
  };

  // ---------------- #317: password wali .szy (bina server, browser me encrypt) ----------------
  function b64enc(buf) {
    var bytes = new Uint8Array(buf), bin = '';
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }
  function b64dec(str) {
    var bin = atob(str), out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  function askPassword(title, hint, cb) {
    var wrap = App.el('div');
    wrap.appendChild(App.el('p', 'hint', hint));
    var f = App.el('div', 'field');
    f.appendChild(App.el('label', null, 'Password (yaad rakhna - bhoolne par file nahi khulegi)'));
    var inp = App.el('input');
    inp.type = 'password'; inp.id = 'szyPw';
    inp.style.cssText = 'width:100%;padding:8px;border:1px solid var(--line);border-radius:9px;font-size:14px';
    f.appendChild(inp); wrap.appendChild(f);
    var f2 = App.el('div', 'field');
    f2.appendChild(App.el('label', null, 'Wahi password dobara'));
    var inp2 = App.el('input');
    inp2.type = 'password'; inp2.id = 'szyPw2';
    inp2.style.cssText = inp.style.cssText;
    f2.appendChild(inp2); wrap.appendChild(f2);
    App.modal({
      title: title, body: wrap,
      buttons: [
        { label: 'Band karo', kind: 'ghost' },
        {
          label: 'Theek hai', kind: 'primary', onClick: function () {
            var a = String(inp.value || '');
            if (a.length < 4) { App.toast('Password kam se kam 4 akshar ka rakho', 3000); return false; }
            if (a !== String(inp2.value || '')) { App.toast('Dono password same nahi hain', 3000); return false; }
            App.closeModal();
            cb(a);
          }
        }
      ]
    });
    setTimeout(function () { try { inp.focus(); } catch (e) { } }, 120);
  }

  function deriveKey(pw, salt) {
    var enc = new TextEncoder();
    return crypto.subtle.importKey('raw', enc.encode(pw), { name: 'PBKDF2' }, false, ['deriveKey'])
      .then(function (base) {
        return crypto.subtle.deriveKey(
          { name: 'PBKDF2', salt: salt, iterations: 150000, hash: 'SHA-256' },
          base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
      });
  }

  T._encryptJson = function (json, pw) {
    var salt = crypto.getRandomValues(new Uint8Array(16));
    var iv = crypto.getRandomValues(new Uint8Array(12));
    return deriveKey(pw, salt).then(function (key) {
      return crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, key, new TextEncoder().encode(json));
    }).then(function (buf) {
      return { kdf: { algo: 'PBKDF2-SHA256', iter: 150000, salt: b64enc(salt) }, iv: b64enc(iv), data: b64enc(buf) };
    });
  };

  T._decryptJson = function (meta, pw) {
    var salt = b64dec(meta.kdf.salt), iv = b64dec(meta.iv), data = b64dec(meta.data);
    return deriveKey(pw, salt).then(function (key) {
      return crypto.subtle.decrypt({ name: 'AES-GCM', iv: iv }, key, data);
    }).then(function (buf) { return new TextDecoder().decode(buf); });
  };

  T.saveSZYEnc = function () {
    if (!window.crypto || !crypto.subtle) { App.toast('Is browser me encryption nahi hai - normal save karo', 3400); return; }
    askPassword('Password wali .szy save karo', 'File encrypt ho jayegi - password ke bina koi nahi khol payega. Password bhool gaye to file nahi khulegi.', function (pw) {
      var d = szyPayload();
      T._encryptJson(d.json, pw).then(function (meta) {
        var out = {
          app: 'Sheetzy', format: 'szy-enc', version: 1,
          savedAt: new Date().toISOString(),
          kdf: meta.kdf, iv: meta.iv, data: meta.data
        };
        download(new Blob([JSON.stringify(out)], { type: 'application/json' }), d.name + '-password.szy');
        markBackup();
        App.toast('Password wali .szy download ho gayi - password yaad rakhna', 4000);
      }).catch(function (e) { App.toast('Encrypt nahi ho paya: ' + e.message, 3400); });
    });
  };

  T.openEncrypted = function (txt, fname) {
    if (!window.crypto || !crypto.subtle) { App.toast('Is browser me decryption nahi hai', 3200); return; }
    var meta;
    try { meta = JSON.parse(txt); } catch (e) { App.toast('Ye file theek nahi hai'); return; }
    var wrap = App.el('div');
    wrap.appendChild(App.el('p', 'hint', 'Ye file password se lock hai. Password daalo.'));
    var f = App.el('div', 'field');
    f.appendChild(App.el('label', null, 'Password'));
    var inp = App.el('input');
    inp.type = 'password'; inp.id = 'szyOpenPw';
    inp.style.cssText = 'width:100%;padding:8px;border:1px solid var(--line);border-radius:9px;font-size:14px';
    f.appendChild(inp); wrap.appendChild(f);
    App.modal({
      title: 'Password wali file kholo', body: wrap,
      buttons: [
        { label: 'Band karo', kind: 'ghost' },
        {
          label: 'Kholo', kind: 'primary', onClick: function () {
            var pw = String(inp.value || '');
            if (!pw) { App.toast('Password daalo'); return false; }
            App.closeModal();
            T._decryptJson(meta, pw).then(function (json) {
              var payload = JSON.parse(json);
              T._applyBookPayload(payload, fname || 'file.szy');
            }).catch(function () {
              App.toast('Password galat hai - file nahi khuli', 4000);
            });
          }
        }
      ]
    });
  };

  // ---------------- CSV ----------------
  T.exportCSV = function () {
    var g = gridValues();
    if (!g.rows.length) { App.toast('Sheet khaali hai'); return; }
    var csv = g.rows.map(function (row) {
      return row.map(function (v) {
        v = v == null ? '' : String(v);
        if (/[",\n\r]/.test(v)) return '"' + v.replace(/"/g, '""') + '"';
        return v;
      }).join(',');
    }).join('\r\n');
    var name = (App.book.activeSheet || 'sheet').replace(/[^\w\u0900-\u097F -]/g, '') || 'sheet';
    download(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }), name + '.csv');
    App.toast('CSV file download ho gayi');
  };

  T._parseCSV = function (t2) { return parseCSV(t2); };

  function parseCSV(text) {
    text = text.replace(/^\ufeff/, '');
    var firstLine = text.split(/\r?\n/)[0] || '';
    var delim = ',';
    if ((firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length) delim = ';';
    if ((firstLine.match(/\t/g) || []).length > (firstLine.match(/,/g) || []).length) delim = '\t';
    var rows = [], row = [], cur = '', q = false;
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (q) {
        if (ch === '"') {
          if (text[i + 1] === '"') { cur += '"'; i++; }
          else q = false;
        } else cur += ch;
      } else if (ch === '"') q = true;
      else if (ch === delim) { row.push(cur); cur = ''; }
      else if (ch === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; }
      else if (ch === '\r') { /* skip */ }
      else cur += ch;
    }
    if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
    return rows.filter(function (r) { return r.length > 1 || (r[0] || '').trim() !== ''; });
  }

  function loadMatrix(name, rows) {
    App.pushUndo();
    var sheetName = (name || 'File').replace(/\.[a-z0-9]+$/i, '').slice(0, 22) || 'File';
    var base = sheetName, i = 2;
    while (App.book.sheets[sheetName]) { sheetName = base + ' ' + i; i++; }
    var maxC = 1;
    rows.forEach(function (r) { if (r.length > maxC) maxC = r.length; });
    var sh = {
      name: sheetName, rows: Math.max(60, rows.length + 20), cols: Math.max(12, maxC + 2),
      cells: {}, colW: {}, rowH: {}, freezeRow: true, filter: null
    };
    rows.forEach(function (row, ri) {
      row.forEach(function (val, ci) {
        if (val === '' || val === null || val === undefined) return;
        sh.cells[Engine.refStr(ci + 1, ri + 1)] = { raw: String(val), style: {} };
      });
    });
    App.book.sheets[sheetName] = sh;
    App.book.order.push(sheetName);
    App.book.activeSheet = sheetName;
    App.sel = { r: 1, c: 1, r2: 1, c2: 1 };
    App.buildGrid(); App.renderSheetTabs(); App.save();
    App.toast('"' + sheetName + '" khul gayi (' + rows.length + ' row)');
  }

  T.pickFile = function (kind) {
    var inp = App.$('#fileInput');
    inp.value = '';
    inp.accept = kind === 'szy' ? '.szy,application/json'
      : kind === 'xlsx' ? '.xlsx,.xls,.xlsm,.ods'
        : kind === 'csv' ? '.csv,.txt' : '';
    inp.onchange = function () {
      var f = inp.files && inp.files[0];
      if (!f) return;
      var name = f.name || '';
      var ok = true;
      if (kind === 'szy' && !/\.szy$/i.test(name)) ok = false;
      if (kind === 'xlsx' && !/\.(xlsx|xls|xlsm|ods)$/i.test(name)) ok = false;
      if (kind === 'csv' && !/\.(csv|txt)$/i.test(name)) ok = false;
      if (!ok) { App.toast('Ye file is option ki nahi hai - sahi file chuno', 3000); return; }
      if (/\.szy$/i.test(name)) readSZY(f);
      else if (/\.(xlsx|xls|xlsm|ods)$/i.test(name)) readXLSX(f);
      else readCSVFile(f);
    };
    inp.click();
  };

  T._parseCSV = parseCSV;
  T._loadMatrix = loadMatrix;

  function readCSVFile(f) {
    T.addRecent(f.name, 'csv');
    var fr = new FileReader();
    fr.onload = function () {
      try {
        var rows = parseCSV(String(fr.result || ''));
        if (!rows.length) { App.toast('File khaali hai'); return; }
        loadMatrix(f.name, rows);
      } catch (e) { App.toast('File padhne mein dikkat: ' + e.message); }
    };
    fr.readAsText(f, 'utf-8');
  }

  // ---------------- XLSX ----------------
  function xlsxReady() { return typeof XLSX !== 'undefined' && XLSX && XLSX.utils; }
  var xlsxLoading = false;
  function ensureXLSX(cb) {
    if (xlsxReady()) { cb(); return; }
    if (xlsxLoading) return;
    xlsxLoading = true;
    App.toast('Excel engine aa raha hai…');
    var s = document.createElement('script');
    s.src = 'xlsx.full.min.js';
    s.onload = function () { xlsxLoading = false; cb(); };
    s.onerror = function () {
      xlsxLoading = false;
      App.toast('Excel engine load nahi hua - CSV wala button use karo', 3200);
    };
    document.head.appendChild(s);
  }

  T.exportXLSX = function () {
    ensureXLSX(doExportXLSX);
  };
  function fmtCode(st) {
    if (!st) return null;
    if (st.fmt === 'currency') return '"₹"#,##0.00';
    if (st.fmt === 'percent') return '0.00%';
    if (st.fmt === 'decimal') return '0.00';
    if (st.fmt === 'number') return '#,##0.00';
    if (st.fmt === 'date') return 'dd/mm/yyyy';
    if (st.fmt === 'time') return 'hh:mm';
    return null;
  }
  function usedRangeOf(sh) {
    var maxR = 1, maxC = 1;
    Object.keys(sh.cells).forEach(function (ref) {
      var m = ref.match(/^([A-Z]+)(\d+)$/);
      if (!m) return;
      var c = 0, col = m[1];
      for (var k = 0; k < col.length; k++) c = c * 26 + (col.charCodeAt(k) - 64);
      var r = parseInt(m[2], 10);
      if (r > maxR) maxR = r;
      if (c > maxC) maxC = c;
    });
    return { r1: 1, c1: 1, r2: maxR, c2: maxC };
  }
  function hex6(col) {
    var c = String(col || '').replace('#', '').trim();
    if (c.length === 3) c = c[0] + c[0] + c[1] + c[1] + c[2] + c[2];
    if (c.length !== 6 || /[^0-9a-fA-F]/.test(c)) return 'FF000000';
    return ('FF' + c).toUpperCase();
  }

  function sheetToWS(sh) {
    var used = usedRangeOf(sh);
    var ws = {};
    for (var r = used.r1; r <= used.r2; r++) {
      for (var c = used.c1; c <= used.c2; c++) {
        var cell = sh.cells[Engine.refStr(c, r)];
        // v1.115.0: khaali par unlocked cell bhi likho - warna Excel me wo cell hi nahi banta aur locked ho jata hai
        var khaaliUnlocked = cell && cell.lock === false && (cell.raw === '' || cell.raw == null);
        if (!cell || ((cell.raw === '' || cell.raw == null) && !khaaliUnlocked)) continue;
        var addr = XLSX.utils.encode_cell({ r: r - 1, c: c - 1 });
        var raw = cell.raw == null ? '' : String(cell.raw);
        var res = App.cache ? App.cache.get(sh.name + '!' + Engine.refStr(c, r)) : null;
        // v1.131.0: spill anchor Excel me value ban kar jata hai (warna formula + bhare cell
        // dono jane se Excel me #SPILL! aa jata hai)
        if (cell.spill && !cell.spill.conflict) {
          var fv0 = res ? res.v : '';
          raw = (fv0 === null || fv0 === undefined) ? '' : String(fv0);
        }
        var obj = null;
        if (raw.charAt(0) === '=') {
          var val = res ? res.v : null;
          var num = typeof val === 'number' ? val : null;
          obj = { t: num === null ? 's' : 'n', f: raw.slice(1) };
          if (num === null) obj.v = (res && res.v != null) ? String(res.v) : '';
          else obj.v = num;
        } else if (raw !== '' && !isNaN(Number(raw.replace(/,/g, ''))) && String(Number(raw.replace(/,/g, ''))) === raw && cell.type !== 'text') {
          obj = { t: 'n', v: Number(raw) };
        } else {
          obj = { t: 's', v: raw };
        }
        var z = fmtCode(cell.style);
        if (z && obj.t === 'n') obj.z = z;
        var st = cell.style || {};
        var xf = {};
        var font = {};
        if (st.b) font.bold = true;
        if (st.i) font.italic = true;
        if (st.u) font.underline = true;
        if (st.st) font.strike = true;
        if (st.fs) font.sz = st.fs;
        if (st.ff) font.name = String(st.ff).split(',')[0].replace(/['"]/g, '').trim();
        if (st.fc) font.color = { rgb: hex6(st.fc) };
        if (Object.keys(font).length) xf.font = font;
        if (st.bg) xf.fill = { patternType: 'solid', fgColor: { rgb: hex6(st.bg) } };
        if (st.bd) {
          var bStyle = st.bd === 'medium' ? 'medium' : st.bd === 'dashed' ? 'dashed' : st.bd === 'dotted' ? 'dotted' : st.bd === 'double' ? 'double' : 'thin';
          var bColor = hex6(st.bdc || '#0f766e');
          var bSideMap = { top: ['top'], bottom: ['bottom'], left: ['left'], right: ['right'], topbottom: ['top', 'bottom'], leftright: ['left', 'right'], outline: ['top', 'bottom', 'left', 'right'] };
          var bSides = bSideMap[st.bdS] || ['top', 'bottom', 'left', 'right'];
          var bObj = {};
          bSides.forEach(function (sd) { bObj[sd] = { style: bStyle, color: { rgb: bColor } }; });
          xf.border = bObj;
        }
        if (st.al) xf.alignment = { horizontal: st.al === 'center' ? 'center' : st.al === 'right' ? 'right' : 'left' };
        if (Object.keys(xf).length) obj.s = xf;
        ws[addr] = obj;
      }
    }
    ws['!ref'] = XLSX.utils.encode_range({ s: { r: used.r1 - 1, c: used.c1 - 1 }, e: { r: used.r2 - 1, c: used.c2 - 1 } });
    // v1.93.0: merge cells bhi Excel me jaye
    if (sh.merges && sh.merges.length) {
      ws['!merges'] = sh.merges.map(function (m) {
        return { s: { r: m.r1 - 1, c: m.c1 - 1 }, e: { r: m.r2 - 1, c: m.c2 - 1 } };
      });
    }
    ws['!cols'] = [];
    for (var cc = used.c1; cc <= used.c2; cc++) {
      var px = sh.colW[cc] || 96;
      ws['!cols'].push({ wch: Math.max(6, Math.round(px / 7)) });
    }
    ws['!rows'] = [];
    for (var rr = used.r1; rr <= used.r2; rr++) {
      ws['!rows'].push({ hpt: Math.round((sh.rowH[rr] || 30) * 0.75) });
    }
    return ws;
  }

  // ---------- v1.95.0: xlsx me note (comments) daalne ke liye chhota zip reader/writer ----------
  var _crcT = null;
  function crc32(u8) {
    if (!_crcT) {
      _crcT = new Uint32Array(256);
      for (var n = 0; n < 256; n++) {
        var c = n;
        for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
        _crcT[n] = c >>> 0;
      }
    }
    var crc = 0xFFFFFFFF;
    for (var i = 0; i < u8.length; i++) crc = _crcT[(crc ^ u8[i]) & 0xFF] ^ (crc >>> 8);
    return (crc ^ 0xFFFFFFFF) >>> 0;
  }
  function u8cat(list) {
    var total = 0, i;
    for (i = 0; i < list.length; i++) total += list[i].length;
    var out = new Uint8Array(total), off = 0;
    for (i = 0; i < list.length; i++) { out.set(list[i], off); off += list[i].length; }
    return out;
  }
  function strU8(s2) { return new TextEncoder().encode(s2); }
  function u8str(u) { return new TextDecoder('utf-8').decode(u); }
  function dvOf(u) { return new DataView(u.buffer, u.byteOffset, u.byteLength); }

  async function zipRead(u8) {
    var dv = dvOf(u8), len = u8.length, eocd = -1;
    for (var i = len - 22; i >= Math.max(0, len - 66000); i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('zip: EOCD nahi mila');
    var count = dv.getUint16(eocd + 10, true), cdOff = dv.getUint32(eocd + 16, true);
    var files = new Map(), p2 = cdOff;
    for (var e = 0; e < count; e++) {
      if (dv.getUint32(p2, true) !== 0x02014b50) throw new Error('zip: central dir kharab');
      var method = dv.getUint16(p2 + 10, true);
      var compSize = dv.getUint32(p2 + 20, true);
      var nameLen = dv.getUint16(p2 + 28, true);
      var extraLen = dv.getUint16(p2 + 30, true);
      var commLen = dv.getUint16(p2 + 32, true);
      var localOff = dv.getUint32(p2 + 42, true);
      var name = u8str(u8.subarray(p2 + 46, p2 + 46 + nameLen));
      var lnameLen = dv.getUint16(localOff + 26, true);
      var lextraLen = dv.getUint16(localOff + 28, true);
      var dataStart = localOff + 30 + lnameLen + lextraLen;
      var raw = u8.subarray(dataStart, dataStart + compSize);
      var data;
      if (method === 0) data = raw.slice();
      else if (method === 8) {
        var ds = new DecompressionStream('deflate-raw');
        var writer = ds.writable.getWriter();
        writer.write(raw); writer.close();
        data = new Uint8Array(await new Response(ds.readable).arrayBuffer());
      } else throw new Error('zip: method ' + method);
      files.set(name, data);
      p2 += 46 + nameLen + extraLen + commLen;
    }
    return files;
  }

  function zipStore(files) {
    var names = Array.from(files.keys());
    var local = [], central = [], offset = 0;
    names.forEach(function (nm) {
      var data = files.get(nm);
      var nameU8 = strU8(nm);
      var crc = crc32(data);
      var lh = new Uint8Array(30 + nameU8.length);
      var d1 = new DataView(lh.buffer);
      d1.setUint32(0, 0x04034b50, true);
      d1.setUint16(4, 20, true);
      d1.setUint16(6, 0x0800, true);
      d1.setUint16(8, 0, true);
      d1.setUint16(10, 0, true);
      d1.setUint16(12, 0, true);
      d1.setUint32(14, crc, true);
      d1.setUint32(18, data.length, true);
      d1.setUint32(22, data.length, true);
      d1.setUint16(26, nameU8.length, true);
      d1.setUint16(28, 0, true);
      lh.set(nameU8, 30);
      local.push(lh, data);
      var ch = new Uint8Array(46 + nameU8.length);
      var d2 = new DataView(ch.buffer);
      d2.setUint32(0, 0x02014b50, true);
      d2.setUint16(4, 20, true);
      d2.setUint16(6, 20, true);
      d2.setUint16(8, 0x0800, true);
      d2.setUint16(10, 0, true);
      d2.setUint16(12, 0, true);
      d2.setUint16(14, 0, true);
      d2.setUint32(16, crc, true);
      d2.setUint32(20, data.length, true);
      d2.setUint32(24, data.length, true);
      d2.setUint16(28, nameU8.length, true);
      d2.setUint32(42, offset, true);
      ch.set(nameU8, 46);
      central.push(ch);
      offset += lh.length + data.length;
    });
    var cdStart = offset;
    var cd = u8cat(central);
    var eocdU8 = new Uint8Array(22);
    var d3 = new DataView(eocdU8.buffer);
    d3.setUint32(0, 0x06054b50, true);
    d3.setUint16(8, names.length, true);
    d3.setUint16(10, names.length, true);
    d3.setUint32(12, cd.length, true);
    d3.setUint32(16, cdStart, true);
    return u8cat(local.concat([cd, eocdU8]));
  }

  function xmlEsc(t) {
    return String(t == null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function colRowOf(ref) {
    var m = /^([A-Z]+)(\d+)$/.exec(ref);
    if (!m) return null;
    var c = 0;
    for (var i = 0; i < m[1].length; i++) c = c * 26 + (m[1].charCodeAt(i) - 64);
    return { c: c - 1, r: parseInt(m[2], 10) - 1 };
  }

  async function addNotesToXlsx(u8, sheetNotes) {
    var files = await zipRead(u8);
    var ct = files.get('[Content_Types].xml');
    if (!ct) throw new Error('no content types');
    var ctStr = u8str(ct);
    var addOverrides = '', needVml = true;
    var idx = 0;
    var keys = Object.keys(sheetNotes);
    for (var i = 0; i < keys.length; i++) {
      var sheetIdx = sheetNotes[keys[i]].sheetIndex;   // 1-based
      var notes = sheetNotes[keys[i]].notes;           // [{ref, text}]
      if (!notes.length) continue;
      idx++;
      var cName = 'xl/comments' + idx + '.xml';
      var vName = 'xl/drawings/vmlDrawing' + idx + '.vml';
      var sName = 'xl/worksheets/sheet' + sheetIdx + '.xml';
      var relName = 'xl/worksheets/_rels/sheet' + sheetIdx + '.xml.rels';
      // comments xml
      var cXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n<comments xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><authors><author>Sheetzy</author></authors><commentList>';
      notes.forEach(function (n) {
        cXml += '<comment ref="' + n.ref + '" authorId="0"><text><r><t xml:space="preserve">' + xmlEsc(n.text) + '</t></r></text></comment>';
      });
      cXml += '</commentList></comments>';
      files.set(cName, strU8(cXml));
      // vml
      var vml = '<xml xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel">'
        + '<o:shapelayout v:ext="edit"><o:idmap v:ext="edit" data="1"/></o:shapelayout>'
        + '<v:shapetype id="_x0000_t202" coordsize="21600,21600" o:spt="202" path="m,l,21600r21600,l21600,xe"><v:stroke joinstyle="miter"/><v:path gradientshapeok="t" o:connecttype="rect"/></v:shapetype>';
      notes.forEach(function (n, k) {
        var pos = colRowOf(n.ref) || { r: 0, c: 0 };
        vml += '<v:shape id="_x0000_s' + (1025 + k) + '" type="#_x0000_t202" style="position:absolute;margin-left:60pt;margin-top:2pt;width:108pt;height:60pt;z-index:' + (k + 1) + ';visibility:hidden" fillcolor="#ffffe1" o:insetmode="auto">'
          + '<v:fill color2="#ffffe1"/><v:shadow on="t" color="black" obscured="t"/><v:path o:connecttype="none"/>'
          + '<v:textbox style="mso-direction-alt:auto"><div style="text-align:left"></div></v:textbox>'
          + '<x:ClientData ObjectType="Note"><x:MoveWithCells/><x:SizeWithCells/>'
          + '<x:Anchor>' + (pos.c + 1) + ', 15, ' + pos.r + ', 2, ' + (pos.c + 3) + ', 15, ' + (pos.r + 4) + ', 4</x:Anchor>'
          + '<x:AutoFill>False</x:AutoFill><x:Row>' + pos.r + '</x:Row><x:Column>' + pos.c + '</x:Column></x:ClientData></v:shape>';
      });
      vml += '</xml>';
      files.set(vName, strU8(vml));
      // sheet rels
      var rels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">';
      var oldRels = files.get(relName);
      var relId = 'rIdNote1';
      if (oldRels) {
        var oldStr = u8str(oldRels);
        var used = (oldStr.match(/Id="([^"]+)"/g) || []).map(function (m2) { return m2.slice(4, -1); });
        var n3 = 1;
        while (used.indexOf('rIdNote' + n3) >= 0) n3++;
        relId = 'rIdNote' + n3;
        rels = oldStr.replace('</Relationships>', '');
      }
      rels += '<Relationship Id="' + relId + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/vmlDrawing" Target="../drawings/vmlDrawing' + idx + '.vml"/>'
        + '<Relationship Id="rIdCm' + idx + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments" Target="../comments' + idx + '.xml"/>'
        + '</Relationships>';
      files.set(relName, strU8(rels));
      // sheet xml me legacyDrawing
      var sx = files.get(sName);
      if (sx) {
        var sxs = u8str(sx);
        if (sxs.indexOf('<legacyDrawing') < 0) {
          sxs = sxs.replace('</worksheet>', '<legacyDrawing r:id="' + relId + '"/></worksheet>');
          files.set(sName, strU8(sxs));
        }
      }
      addOverrides += '<Override PartName="/' + cName + '" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.comments+xml"/>';
    }
    if (!idx) return u8;
    if (needVml && ctStr.indexOf('Extension="vml"') < 0) {
      ctStr = ctStr.replace('<Default Extension="xml"', '<Default Extension="vml" ContentType="application/vnd.openxmlformats-officedocument.vmlDrawing"/><Default Extension="xml"');
    }
    ctStr = ctStr.replace('</Types>', addOverrides + '</Types>');
    files.set('[Content_Types].xml', strU8(ctStr));
    return zipStore(files);
  }

  // v1.104.0: Excel me freeze panes aur rang rules (conditional formatting) bhi bhejo
  // v1.105.0: sheet ke chart Excel file me bhi jayein (chart1.xml + drawing1.xml + rels)
  function addChartsToXlsx(u8, chartsBySheet) {
    return zipRead(u8).then(function (files) {
      var ct = files.get('[Content_Types].xml');
      if (!ct) throw new Error('no ct');
      var ctStr = u8str(ct);
      var overrides = '', chartNo = 0, drawingNo = 0;
      chartsBySheet.forEach(function (ex) {
        var sName = 'xl/worksheets/sheet' + ex.sheetIndex + '.xml';
        var sx = files.get(sName);
        if (!sx || !ex.charts.length) return;
        drawingNo++;
        var anchors = '', drawRels = '';
        ex.charts.forEach(function (ch, ci) {
          chartNo++;
          var d = chartData(ch.r) || { labels: [], series: [], names: [] };
          // v1.111.0: pehla column text (labels) ho aur series count columns se match kare to cell reference
          var ctxC = { sheet: ex.name || '', r: ch.r, useRefs: false, hdr: !(ch.opts && ch.opts.hdr === false) };
          if (ch.r && d.series && d.series.length && (ch.r.c2 - ch.r.c1) === d.series.length && d.labels && d.labels.length) {
            var pehla = (d.labels[0] == null ? '' : String(d.labels[0]));
            if (!/^-?\d+(\.\d+)?$/.test(pehla)) ctxC.useRefs = true;
          }
          files.set('xl/charts/chart' + chartNo + '.xml', strU8(chartXml(ch.type, ch.opts || {}, d, ctxC)));
          overrides += '<Override PartName="/xl/charts/chart' + chartNo + '.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/>';
          drawRels += '<Relationship Id="rIdC' + ci + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart" Target="../charts/chart' + chartNo + '.xml"/>';
          // v1.105.1: chart data ke ek column right me lage (data ke upar na chadhe)
          var c0 = Math.max(0, (ch.r && ch.r.c2 ? ch.r.c2 : 6) + 1);
          var r0 = Math.max(0, (ch.r && ch.r.r1 ? ch.r.r1 - 1 : 0));
          anchors += '<xdr:twoCellAnchor><xdr:from><xdr:col>' + c0 + '</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>' + r0 + '</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from>'
            + '<xdr:to><xdr:col>' + (c0 + 8) + '</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>' + (r0 + 18) + '</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to>'
            + '<xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="' + (chartNo + 1) + '" name="Chart ' + chartNo + '"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr>'
            + '<xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm>'
            + '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart">'
            + '<c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:id="rIdC' + ci + '"/>'
            + '</a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:twoCellAnchor>';
        });
        var drawingXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n'
          + '<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">'
          + anchors + '</xdr:wsDr>';
        files.set('xl/drawings/drawing' + drawingNo + '.xml', strU8(drawingXml));
        files.set('xl/drawings/_rels/drawing' + drawingNo + '.xml.rels', strU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + drawRels + '</Relationships>'));
        overrides += '<Override PartName="/xl/drawings/drawing' + drawingNo + '.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>';
        // sheet rels
        var relName = 'xl/worksheets/_rels/sheet' + ex.sheetIndex + '.xml.rels';
        var rels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">';
        var oldRels = files.get(relName);
        var relId = 'rIdDraw1';
        if (oldRels) {
          var oldStr = u8str(oldRels);
          var used = (oldStr.match(/Id="([^"]+)"/g) || []).map(function (m2) { return m2.slice(4, -1); });
          var n3 = 1;
          while (used.indexOf('rIdDraw' + n3) >= 0) n3++;
          relId = 'rIdDraw' + n3;
          rels = oldStr.replace('</Relationships>', '');
        }
        rels += '<Relationship Id="' + relId + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing' + drawingNo + '.xml"/></Relationships>';
        files.set(relName, strU8(rels));
        // sheet xml me <drawing> (legacyDrawing se pehle)
        var sxs = u8str(sx);
        if (sxs.indexOf('<drawing ') < 0) {
          if (sxs.indexOf('<legacyDrawing') >= 0) sxs = sxs.replace('<legacyDrawing', '<drawing r:id="' + relId + '"/><legacyDrawing');
          else sxs = sxs.replace('</worksheet>', '<drawing r:id="' + relId + '"/></worksheet>');
          files.set(sName, strU8(sxs));
        }
      });
      if (!chartNo) return u8;
      ctStr = ctStr.replace('</Types>', overrides + '</Types>');
      files.set('[Content_Types].xml', strU8(ctStr));
      return zipStore(files);
    });
  }


  // v1.123.0: sheet ki photos Excel me (xl/media + drawing anchors)
  function addImagesToXlsx(u8, imagesBySheet) {
    return zipRead(u8).then(function (files) {
      var ct = files.get('[Content_Types].xml');
      if (!ct) throw new Error('no ct');
      var ctStr = u8str(ct);
      var overrides = '', mediaNo = 0, anyMedia = false, defs = '';
      var maxDrawing = 0;
      files.keys().forEach(function (p) {
        var m = /^xl\/drawings\/drawing(\d+)\.xml$/.exec(p);
        if (m) maxDrawing = Math.max(maxDrawing, +m[1]);
      });
      imagesBySheet.forEach(function (ex) {
        var sName = 'xl/worksheets/sheet' + ex.sheetIndex + '.xml';
        var sx = files.get(sName);
        if (!sx || !ex.images.length) return;
        var relName = 'xl/worksheets/_rels/sheet' + ex.sheetIndex + '.xml.rels';
        var relsStr = files.get(relName) ? u8str(files.get(relName)) : '';
        var dTarget = null;
        var relRe = /<Relationship\b([^>]*)\/?>/g, rm;
        while ((rm = relRe.exec(relsStr))) {
          var type = (/Type="([^"]+)"/.exec(rm[1]) || [])[1] || '';
          var target = (/Target="([^"]+)"/.exec(rm[1]) || [])[1] || '';
          if (/\/drawing$/.test(type)) dTarget = target;
        }
        var drawingNo, drawingPath, drelsPath, drawingXml, drawingRels, isNew = false;
        if (dTarget) {
          drawingPath = String(dTarget).replace(/^\.\.\//, 'xl/').replace(/^\//, '');
          if (drawingPath.indexOf('xl/') !== 0) drawingPath = 'xl/' + drawingPath;
          drawingNo = +((/drawing(\d+)\.xml$/.exec(drawingPath) || [])[1] || 0);
          drawingXml = u8str(files.get(drawingPath));
          drelsPath = 'xl/drawings/_rels/drawing' + drawingNo + '.xml.rels';
          drawingRels = files.get(drelsPath) ? u8str(files.get(drelsPath)) : ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>');
        } else {
          isNew = true;
          maxDrawing++; drawingNo = maxDrawing;
          drawingPath = 'xl/drawings/drawing' + drawingNo + '.xml';
          drawingXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"></xdr:wsDr>';
          drelsPath = 'xl/drawings/_rels/drawing' + drawingNo + '.xml.rels';
          drawingRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>';
        }
        ex.images.forEach(function (im) {
          var src = String(im.src || '');
          var mm = /^data:image\/(png|jpeg|jpg|gif|webp);base64,([\s\S]+)$/.exec(src);
          if (!mm) return;
          var ext = (mm[1] === 'jpeg') ? 'jpg' : mm[1];
          var hasDef = function (e2) { return ctStr.indexOf('Extension="' + e2 + '"') >= 0 || defs.indexOf('Extension="' + e2 + '"') >= 0; };
          if (ext === 'png' && !hasDef('png')) defs += '<Default Extension="png" ContentType="image/png"/>';
          if (ext === 'jpg' && !hasDef('jpg')) defs += '<Default Extension="jpg" ContentType="image/jpeg"/>';
          if (ext === 'gif' && !hasDef('gif')) defs += '<Default Extension="gif" ContentType="image/gif"/>';
          mediaNo++;
          var bin = atob(mm[2]);
          var arr = new Uint8Array(bin.length);
          for (var k = 0; k < bin.length; k++) arr[k] = bin.charCodeAt(k);
          files.set('xl/media/image' + mediaNo + '.' + ext, arr);
          anyMedia = true;
          var rId = 'rIdImg' + mediaNo;
          drawingRels = drawingRels.replace('</Relationships>', '<Relationship Id="' + rId + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image' + mediaNo + '.' + ext + '"/></Relationships>');
          var cx = Math.round((im.w || 240) * 9525), cy = Math.round((im.h || 160) * 9525);
          var col0 = Math.max(0, (im.c || 1) - 1), row0 = Math.max(0, (im.r || 1) - 1);
          var anchorXml = '<xdr:oneCellAnchor><xdr:from><xdr:col>' + col0 + '</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>' + row0 + '</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from>'
            + '<xdr:ext cx="' + cx + '" cy="' + cy + '"/>'
            + '<xdr:pic><xdr:nvPicPr><xdr:cNvPr id="' + (mediaNo + 100) + '" name="Photo ' + mediaNo + '"/><xdr:cNvPicPr/></xdr:nvPicPr>'
            + '<xdr:blipFill><a:blip xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:embed="' + rId + '"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill>'
            + '<xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="' + cx + '" cy="' + cy + '"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr>'
            + '</xdr:pic><xdr:clientData/></xdr:oneCellAnchor>';
          drawingXml = drawingXml.replace('</xdr:wsDr>', anchorXml + '</xdr:wsDr>');
        });
        files.set(drawingPath, strU8(drawingXml));
        files.set(drelsPath, strU8(drawingRels));
        if (ctStr.indexOf('PartName="/' + drawingPath + '"') < 0) {
          overrides += '<Override PartName="/' + drawingPath + '" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>';
        }
        if (isNew) {
          var oldRels = files.get(relName);
          var rels2 = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">';
          var relId = 'rIdDrawImg1';
          if (oldRels) {
            var oldStr = u8str(oldRels);
            var used = (oldStr.match(/Id="([^"]+)"/g) || []).map(function (m2) { return m2.slice(4, -1); });
            var n3 = 1;
            while (used.indexOf('rIdDrawImg' + n3) >= 0) n3++;
            relId = 'rIdDrawImg' + n3;
            rels2 = oldStr.replace('</Relationships>', '');
          }
          rels2 += '<Relationship Id="' + relId + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing' + drawingNo + '.xml"/></Relationships>';
          files.set(relName, strU8(rels2));
          var sxs = u8str(sx);
          if (sxs.indexOf('<drawing ') < 0) {
            if (sxs.indexOf('<legacyDrawing') >= 0) sxs = sxs.replace('<legacyDrawing', '<drawing r:id="' + relId + '"/><legacyDrawing');
            else sxs = sxs.replace('</worksheet>', '<drawing r:id="' + relId + '"/></worksheet>');
            files.set(sName, strU8(sxs));
          }
        }
      });
      if (!anyMedia) return u8;
      if (defs) ctStr = ctStr.replace(/(<Types\b[^>]*>)/, '$1' + defs);
      if (overrides) ctStr = ctStr.replace('</Types>', overrides + '</Types>');
      files.set('[Content_Types].xml', strU8(ctStr));
      return zipStore(files);
    });
  }

  // v1.111.0: chart ke andar cell reference (Sheet1!$B$2:$B$5) - Excel me number badlo to chart khud badle
  function xlSheetRef(name) {
    var n = String(name || 'Sheet1');
    if (/^[A-Za-z_][A-Za-z0-9_.]*$/.test(n)) return n;
    return "'" + n.replace(/'/g, "''") + "'";
  }
  function chartSerXml(si, name, labels, vals, color, ctx) {
    var s = '<c:ser><c:idx val="' + si + '"/><c:order val="' + si + '"/>';
    var useRef = !!(ctx && ctx.useRefs && ctx.r);
    var r = ctx && ctx.r;
    var colOf = function (i) { return Engine.numToCol((r ? r.c1 : 1) + 1 + i); };
    var lblCol = r ? Engine.numToCol(r.c1) : '';
    // v1.120.1: agar range me header row nahi hai (hdr === false) to data r1 se hi shuru hota hai
    var hdr = !(ctx && ctx.hdr === false);
    var rowA = r ? (hdr ? r.r1 + 1 : r.r1) : 2, rowB = r ? r.r2 : 2;
    var shq = xlSheetRef(ctx && ctx.sheet);
    if (name) {
      if (useRef && hdr) s += '<c:tx><c:strRef><c:f>' + shq + '!$' + colOf(si) + '$' + (r ? r.r1 : 1) + '</c:f><c:strCache><c:ptCount val="1"/><c:pt idx="0"><c:v>' + xmlEsc(name) + '</c:v></c:pt></c:strCache></c:strRef></c:tx>';
      else s += '<c:tx><c:v>' + xmlEsc(name) + '</c:v></c:tx>';
    }
    if (color) s += '<c:spPr><a:solidFill><a:srgbClr val="' + color + '"/></a:solidFill></c:spPr>';
    var pts = '';
    labels.forEach(function (lb, i) { pts += '<c:pt idx="' + i + '"><c:v>' + xmlEsc(String(lb)) + '</c:v></c:pt>'; });
    if (useRef) {
      s += '<c:cat><c:strRef><c:f>' + shq + '!$' + lblCol + '$' + rowA + ':$' + lblCol + '$' + rowB + '</c:f>'
        + '<c:strCache><c:ptCount val="' + labels.length + '"/>' + pts + '</c:strCache></c:strRef></c:cat>';
    } else {
      s += '<c:cat><c:strLit><c:ptCount val="' + labels.length + '"/>' + pts + '</c:strLit></c:cat>';
    }
    var vpts = '';
    vals.forEach(function (v, i) { vpts += '<c:pt idx="' + i + '"><c:v>' + (isFinite(Number(v)) ? Number(v) : 0) + '</c:v></c:pt>'; });
    if (useRef) {
      s += '<c:val><c:numRef><c:f>' + shq + '!$' + colOf(si) + '$' + rowA + ':$' + colOf(si) + '$' + rowB + '</c:f>'
        + '<c:numCache><c:formatCode>General</c:formatCode><c:ptCount val="' + vals.length + '"/>' + vpts + '</c:numCache></c:numRef></c:val>';
    } else {
      s += '<c:val><c:numLit><c:formatCode>General</c:formatCode><c:ptCount val="' + vals.length + '"/>' + vpts + '</c:numLit></c:val>';
    }
    s += '</c:ser>';
    return s;
  }

  function chartXml(type, opts, d, ctx) {
    var PAL = ['0F766E', 'F59E0B', '3B82F6', 'EF4444', '8B5CF6', '10B981'];
    var labels = d.labels || [];
    var series = d.series || [];
    var names = d.names || [];
    var isPie = (type === 'pie' || type === 'doughnut');
    var body = '';
    series.forEach(function (vals, si) {
      body += chartSerXml(si, names[si] || ('Series ' + (si + 1)), labels, vals, PAL[si % PAL.length], ctx);
    });
    var chartTypeXml;
    if (isPie) {
      chartTypeXml = '<c:pieChart><c:varyColors val="1"/>' + body + '</c:pieChart>';
    } else if (type === 'line') {
      chartTypeXml = '<c:lineChart><c:grouping val="standard"/><c:varyColors val="0"/>' + body
        + '<c:marker val="1"/><c:axId val="111111111"/><c:axId val="222222222"/></c:lineChart>'
        + '<c:catAx><c:axId val="111111111"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="b"/><c:crossAx val="222222222"/></c:catAx>'
        + '<c:valAx><c:axId val="222222222"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="l"/><c:crossAx val="111111111"/></c:valAx>';
    } else {
      var dir = (type === 'hbar') ? 'bar' : 'col';
      chartTypeXml = '<c:barChart><c:barDir val="' + dir + '"/><c:grouping val="clustered"/><c:varyColors val="0"/>' + body
        + '<c:axId val="111111111"/><c:axId val="222222222"/></c:barChart>'
        + '<c:catAx><c:axId val="111111111"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="b"/><c:crossAx val="222222222"/></c:catAx>'
        + '<c:valAx><c:axId val="222222222"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="l"/><c:crossAx val="111111111"/></c:valAx>';
    }
    var titleXml = '';
    if (opts && opts.title) {
      titleXml = '<c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:r><a:t>' + xmlEsc(opts.title) + '</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title><c:autoTitleDeleted val="0"/>';
    }
    // v1.119.0: legend ki position (top/right/bottom/left) Excel me wahi jaye
    var lgV = (opts && opts.legend) || 'bottom';
    var lgPosVal = lgV === 'top' ? 't' : (lgV === 'right' ? 'r' : (lgV === 'left' ? 'l' : 'b'));
    var legendPos = (lgV === 'none') ? '' : ('<c:legend><c:legendPos val="' + lgPosVal + '"/><c:overlay val="0"/></c:legend>');
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n'
      + '<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
      + '<c:chart>' + titleXml + '<c:plotArea><c:layout/>' + chartTypeXml + '</c:plotArea>' + legendPos
      + '<c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart></c:chartSpace>';
  }

  // v1.127.0: data validation ke helpers (Excel ke asli tarike)
  var dvLongLists = [];                       // lambi list -> chhupi sheet me
  var DV_LONG_SHEET = '_SheetzyList';
  function dvColLetter(n) { var s = ''; while (n > 0) { var m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; }
  function dvColNum(t) { var n = 0; for (var i = 0; i < t.length; i++) n = n * 26 + (t.toUpperCase().charCodeAt(i) - 64); return n; }
  function dvRefsToRanges(refs) {
    var byCol = {};
    refs.forEach(function (rf) {
      var m = /^([A-Z]+)(\d+)$/.exec(String(rf).toUpperCase());
      if (!m) return;
      (byCol[m[1]] = byCol[m[1]] || []).push(parseInt(m[2], 10));
    });
    var out = [];
    Object.keys(byCol).sort(function (a, b) { return dvColNum(a) - dvColNum(b); }).forEach(function (col) {
      var rows = byCol[col].sort(function (a, b) { return a - b; });
      var start = rows[0], prev = rows[0];
      for (var i = 1; i <= rows.length; i++) {
        var cur = rows[i];
        if (cur != null && cur === prev + 1) { prev = cur; continue; }
        out.push(start === prev ? (col + start) : (col + start + ':' + col + prev));
        start = cur; prev = cur;
      }
    });
    return out.join(' ');
  }
  function dvLongListRange(vals) {
    var idx = -1, sig = JSON.stringify(vals);
    for (var i = 0; i < dvLongLists.length; i++) { if (JSON.stringify(dvLongLists[i]) === sig) { idx = i; break; } }
    if (idx < 0) { dvLongLists.push(vals.slice()); idx = dvLongLists.length - 1; }
    var col = dvColLetter(idx + 1);
    return "'" + DV_LONG_SHEET + "'!$" + col + "$1:$" + col + '$' + vals.length;
  }
  function addExtrasToXlsx(u8, extras) {
    dvLongLists.length = 0;
    return zipRead(u8).then(function (files) {
      var dxfs = [];
      extras.forEach(function (ex) {
        var sName = 'xl/worksheets/sheet' + ex.sheetIndex + '.xml';
        var sx = files.get(sName);
        if (!sx) return;
        var sxs = u8str(sx);
        // ---- v1.124.0: sheet tab ka rang (Excel me tab ka colour)
        if (ex.tabColor) {
          var tcHex = String(ex.tabColor).replace('#', '');
          if (/^[0-9a-fA-F]{6}$/.test(tcHex)) {
            var tcXml = '<sheetPr><tabColor rgb="FF' + tcHex.toUpperCase() + '"/></sheetPr>';
            if (/<sheetPr\b[^>]*\/>/.test(sxs)) sxs = sxs.replace(/<sheetPr\b[^>]*\/>/, tcXml);
            else if (sxs.indexOf('<sheetPr') >= 0) {
              if (sxs.indexOf('<tabColor') < 0) sxs = sxs.replace(/(<sheetPr\b[^>]*>)/, '$1<tabColor rgb="FF' + tcHex.toUpperCase() + '"/>');
            } else {
              sxs = sxs.replace(/(<worksheet\b[^>]*>)/, '$1' + tcXml);
            }
          }
        }
        // ---- freeze panes
        var fr = ex.freeze && ex.freeze.rows ? ex.freeze.rows : 0;
        var fc = ex.freeze && ex.freeze.cols ? ex.freeze.cols : 0;
        if (fr || fc) {
          var tl = Engine.numToCol(fc + 1) + (fr + 1);
          var pane = fr && fc
            ? '<pane xSplit="' + fc + '" ySplit="' + fr + '" topLeftCell="' + tl + '" activePane="bottomRight" state="frozen"/>'
            : (fr ? '<pane ySplit="' + fr + '" topLeftCell="' + tl + '" activePane="bottomLeft" state="frozen"/>'
                  : '<pane xSplit="' + fc + '" topLeftCell="' + tl + '" activePane="topRight" state="frozen"/>');
          if (sxs.indexOf('<pane ') < 0) {
            // v1.104.1: sheetView self-closing ho to pane uske andar daalo
            var svSelf = /<sheetView\b([^>]*?)\/>/.exec(sxs);
            if (svSelf) {
              sxs = sxs.replace(svSelf[0], '<sheetView' + svSelf[1] + '>' + pane + '</sheetView>');
            } else {
              sxs = sxs.replace(/(<sheetView\b[^>]*>)/, '$1' + pane);
            }
          }
        }
        // ---- sheet protection (v1.114.0)
        if (ex.protect && sxs.indexOf('<sheetProtection') < 0) {
          var spXml = '<sheetProtection' + (ex.protect.hash ? ' password="' + ex.protect.hash + '"' : '') + ' sheet="1" objects="1" scenarios="1"/>';
          if (sxs.indexOf('</sheetData>') >= 0) sxs = sxs.replace('</sheetData>', '</sheetData>' + spXml);
          else sxs = sxs.replace('</worksheet>', spXml + '</worksheet>');
        }
        // ---- per-cell lock state (v1.115.0): unlocked cells ke liye naya xf + locked="0"
        if (ex.protect && ex.unlocked && ex.unlocked.length) {
          var stx = files.get('xl/styles.xml');
          if (stx) {
            var stylesStr = u8str(stx);
            var xfsRe = /<cellXfs\b([^>]*)>([\s\S]*?)<\/cellXfs>/;
            var xfsM = xfsRe.exec(stylesStr);
            if (xfsM) {
              var xfList = [];
              var xfRe2 = /<xf\b[^>]*\/>|<xf\b[^>]*>[\s\S]*?<\/xf>/g, xm2;
              while ((xm2 = xfRe2.exec(xfsM[2]))) xfList.push(xm2[0]);
              var xfVar = {};
              var variantOf = function (i) {
                if (xfVar[i] != null) return xfVar[i];
                var src = xfList[i] || '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>';
                var v;
                if (/<protection\b/.test(src)) v = src.replace(/<protection\b[^>]*\/>/, '<protection locked="0"/>');
                else if (/\/>$/.test(src)) v = src.replace(/\/>$/, ' applyProtection="1"><protection locked="0"/></xf>');
                else v = src.replace(/<\/xf>$/, '<protection locked="0"/></xf>').replace(/^<xf\b/, '<xf applyProtection="1"');
                xfList.push(v);
                xfVar[i] = xfList.length - 1;
                return xfVar[i];
              };
              ex.unlocked.forEach(function (rf) {
                var cm = new RegExp('<c r="' + rf + '"([^>]*)>').exec(sxs);
                if (!cm) return;
                var curS = / s="(\d+)"/.exec(cm[1]);
                var idx = curS ? parseInt(curS[1], 10) : 0;
                var nIdx = variantOf(idx);
                var nAttr = curS ? cm[1].replace(/ s="\d+"/, ' s="' + nIdx + '"') : cm[1] + ' s="' + nIdx + '"';
                sxs = sxs.replace(cm[0], '<c r="' + rf + '"' + nAttr + '>');
              });
              var nBlock = '<cellXfs' + xfsM[1].replace(/count="\d+"/, 'count="' + xfList.length + '"') + '>' + xfList.join('') + '</cellXfs>';
              stylesStr = stylesStr.replace(xfsRe, nBlock);
              files.set('xl/styles.xml', strU8(stylesStr));
            }
          }
        }
        // ---- page setup (v1.112.0)
        if (ex.page) {
          var pgp = ex.page;
          var paperId = pgp.paper === 'Letter' ? 1 : 9;
          var orient = pgp.orientation === 'landscape' ? 'landscape' : 'portrait';
          var mmm = pgp.margin === 'narrow' ? 0.2 : (pgp.margin === 'wide' ? 0.71 : 0.39);
          var pgXml = '<pageMargins left="' + mmm + '" right="' + mmm + '" top="' + mmm + '" bottom="' + mmm + '" header="0.3" footer="0.3"/>'
            + '<pageSetup paperSize="' + paperId + '" orientation="' + orient + '"' + (pgp.scale ? (' scale="' + Math.round(pgp.scale) + '"') : (' fitToWidth="' + (pgp.fit === false ? 0 : 1) + '" fitToHeight="0"')) + '/>';
          var anchorRe = /<(drawing|legacyDrawing)\b/;
          if (anchorRe.test(sxs)) sxs = sxs.replace(anchorRe, pgXml + '<$1');
          else sxs = sxs.replace('</worksheet>', pgXml + '</worksheet>');
        }
        // ---- header / footer (v1.121.1): Excel ke oddHeader / oddFooter
        if (ex.hdr || ex.ftr) {
          var hfXml = '<headerFooter>';
          if (ex.hdr) hfXml += '<oddHeader>' + '&amp;C' + xmlEsc(String(ex.hdr)) + '</oddHeader>';
          if (ex.ftr) hfXml += '<oddFooter>' + '&amp;C' + xmlEsc(String(ex.ftr)) + '</oddFooter>';
          hfXml += '</headerFooter>';
          var hfAnchor = /<(rowBreaks|colBreaks|drawing|legacyDrawing)\b/;
          if (hfAnchor.test(sxs)) sxs = sxs.replace(hfAnchor, hfXml + '<$1');
          else sxs = sxs.replace('</worksheet>', hfXml + '</worksheet>');
        }
        // ---- manual page breaks (v1.118.0)
        if ((ex.rowBreaks && ex.rowBreaks.length) || (ex.colBreaks && ex.colBreaks.length)) {
          var brkXml = '';
          if (ex.rowBreaks && ex.rowBreaks.length) {
            brkXml += '<rowBreaks count="' + ex.rowBreaks.length + '" manualBreakCount="' + ex.rowBreaks.length + '">';
            ex.rowBreaks.forEach(function (rb) { brkXml += '<brk id="' + (rb - 1) + '" max="16383" man="1"/>'; });
            brkXml += '</rowBreaks>';
          }
          if (ex.colBreaks && ex.colBreaks.length) {
            brkXml += '<colBreaks count="' + ex.colBreaks.length + '" manualBreakCount="' + ex.colBreaks.length + '">';
            ex.colBreaks.forEach(function (cb) { brkXml += '<brk id="' + (cb - 1) + '" max="1048575" man="1"/>'; });
            brkXml += '</colBreaks>';
          }
          sxs = sxs.replace('</worksheet>', brkXml + '</worksheet>');
        }
        // ---- conditional formatting
        if (ex.cf && ex.cf.length) {
          var cfXml = '';
          ex.cf.forEach(function (ru, i) {
            var g = ru.range;
            if (!g) return;
            var sq = Engine.refStr(g.c1, g.r1) + ':' + Engine.refStr(g.c2, g.r2);
            var dxfId = dxfs.length;
            var fg = String(ru.bg || '#fee2e2').replace('#', '').toUpperCase();
            var fc2 = String(ru.fc || '#b91c1c').replace('#', '').toUpperCase();
            dxfs.push('<dxf><font><color rgb="FF' + fc2 + '"/></font><fill><patternFill patternType="solid"><fgColor rgb="FF' + fg + '"/><bgColor indexed="64"/></patternFill></fill></dxf>');
            var op = String(ru.op || 'lt');
            var val = String(ru.val == null ? '' : ru.val);
            var rule = '';
            if (op === 'lt') rule = '<cfRule type="cellIs" dxfId="' + dxfId + '" priority="' + (i + 1) + '" operator="lessThan"><formula>' + xmlEsc(val) + '</formula></cfRule>';
            else if (op === 'gt') rule = '<cfRule type="cellIs" dxfId="' + dxfId + '" priority="' + (i + 1) + '" operator="greaterThan"><formula>' + xmlEsc(val) + '</formula></cfRule>';
            else if (op === 'eq') rule = '<cfRule type="cellIs" dxfId="' + dxfId + '" priority="' + (i + 1) + '" operator="equal"><formula>' + xmlEsc(val) + '</formula></cfRule>';
            else if (op === 'contains') rule = '<cfRule type="containsText" dxfId="' + dxfId + '" priority="' + (i + 1) + '" operator="containsText" text="' + xmlEsc(val) + '"><formula>NOT(ISERROR(SEARCH("' + xmlEsc(val) + '",' + Engine.refStr(g.c1, g.r1) + ')))</formula></cfRule>';
            else rule = '<cfRule type="containsBlanks" dxfId="' + dxfId + '" priority="' + (i + 1) + '"><formula>LEN(TRIM(' + Engine.refStr(g.c1, g.r1) + '))=0</formula></cfRule>';
            cfXml += '<conditionalFormatting sqref="' + sq + '">' + rule + '</conditionalFormatting>';
          });
          // v1.107.0: data bar / colour scale / icon set bhi Excel me
          var dbars = (ex.db || []);
          dbars.forEach(function (dbr, di) {
            var g2 = dbr.range;
            if (!g2) return;
            var sq2 = Engine.refStr(g2.c1, g2.r1) + ':' + Engine.refStr(g2.c2, g2.r2);
            var pri = ex.cf ? (ex.cf.length + di + 1) : (di + 1);
            if (dbr.type === 'icons') {
              cfXml += '<conditionalFormatting sqref="' + sq2 + '"><cfRule type="iconSet" priority="' + pri + '"><iconSet iconSet="3TrafficLights1">'
                + '<cfvo type="percent" val="0"/><cfvo type="percent" val="33"/><cfvo type="percent" val="67"/></iconSet></cfRule></conditionalFormatting>';
            } else if (dbr.type === 'scale') {
              var cc = (dbr.colors && dbr.colors.length >= 3) ? dbr.colors : ['#f8696b', '#ffeb84', '#63be7b'];
              var hexOf = function (h) { return String(h || '#63be7b').replace('#', '').toUpperCase(); };
              cfXml += '<conditionalFormatting sqref="' + sq2 + '"><cfRule type="colorScale" priority="' + pri + '"><colorScale>'
                + '<cfvo type="min"/><cfvo type="percentile" val="50"/><cfvo type="max"/>'
                + '<color rgb="FF' + hexOf(cc[0]) + '"/><color rgb="FF' + hexOf(cc[1]) + '"/><color rgb="FF' + hexOf(cc[2]) + '"/>'
                + '</colorScale></cfRule></conditionalFormatting>';
            } else {
              var barCol = String(dbr.color || '#0f766e59').replace('#', '').slice(0, 6).toUpperCase();
              cfXml += '<conditionalFormatting sqref="' + sq2 + '"><cfRule type="dataBar" priority="' + pri + '"><dataBar>'
                + '<cfvo type="min"/><cfvo type="max"/><color rgb="FF' + barCol + '"/></dataBar></cfRule></conditionalFormatting>';
            }
          });
          if (cfXml && sxs.indexOf('<conditionalFormatting') < 0) {
            sxs = sxs.replace('</worksheet>', cfXml + '</worksheet>');
          }
        }
        // ---- v1.127.0: dropdown / value limit (data validation) Excel me
        try {
          var dvs = ex.validations || null;
          if (dvs) {
            var dvEsc3 = function (t) { return String(t == null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
            // Excel me list ke andar ka " dohra ke "" likha jata hai
            var dvListFormula = function (vals) { return '"' + vals.join(',').replace(/"/g, '""') + '"'; };
            var gL = {}, gN = {}, listRefs = {};
            Object.keys(dvs).forEach(function (rf) {
              var v = dvs[rf];
              if (!v) return;
              var listV = (v.values || []).map(function (x) { return String(x); }).filter(function (x) { return x !== ''; });
              if (listV.length) {
                var s1 = JSON.stringify(listV);
                (gL[s1] = gL[s1] || { list: listV, refs: [] }).refs.push(rf);
                listRefs[rf] = 1;
              }
              var hMin = v.min != null && v.min !== '', hMax = v.max != null && v.max !== '';
              // v1.130.0: Excel ek cell par ek hi validation rakhta hai - dropdown ho to number rule chhod do
              if ((hMin || hMax) && !listV.length) {
                var mOp = v.minOp === 'gt' ? 'gt' : 'gte';
                var xOp = v.maxOp === 'lt' ? 'lt' : 'lte';
                var s2 = JSON.stringify([hMin ? +v.min : null, hMax ? +v.max : null, mOp, xOp]);
                (gN[s2] = gN[s2] || { min: hMin ? +v.min : null, max: hMax ? +v.max : null, minOp: mOp, maxOp: xOp, refs: [] }).refs.push(rf);
              }
            });
            var dvParts = [], dvStrict = [];
            Object.keys(gL).forEach(function (sg) {
              var g = gL[sg];
              var sq = dvRefsToRanges(g.refs);
              if (!sq) return;
              var f1 = dvListFormula(g.list);
              // Excel ki inline list ki limit 255 chars - usse badi ho to chhupi sheet
              if (f1.length > 255) f1 = dvLongListRange(g.list);
              dvParts.push('<dataValidation type="list" allowBlank="1" showInputMessage="1" showErrorMessage="1" sqref="' + sq + '"><formula1>' + dvEsc3(f1) + '</formula1></dataValidation>');
            });
            Object.keys(gN).forEach(function (sg) {
              var g = gN[sg];
              var sq = dvRefsToRanges(g.refs);
              if (!sq) return;
              var opV, f1v = null, f2v = null, dvExt = '';
              if (g.min != null && g.max != null) {
                // v1.131.8: strict (gt/lt) bounds ko integer me sikoda nahi jata (pehle >1 <5 -> 2..4
                // ban jata tha aur Excel 4.5 reject karta tha jabki app leta hai). Ab Excel me poora
                // between 1..5 jata hai + strict nishan, taaki Excel koi valid decimal na phenke;
                // strict niyam app lagata hai aur wapas import par nishan se gt/lt wapas aata hai.
                opV = 'between'; f1v = g.min; f2v = g.max;
                if (g.minOp === 'gt' || g.maxOp === 'lt') {
                  dvStrict.push({ sq: sq, minOp: g.minOp, maxOp: g.maxOp });
                }
              } else if (g.min != null) {
                opV = g.minOp === 'gt' ? 'greaterThan' : 'greaterThanOrEqual'; f1v = g.min;
              } else {
                opV = g.maxOp === 'lt' ? 'lessThan' : 'lessThanOrEqual'; f1v = g.max;
              }
              dvParts.push('<dataValidation type="decimal" operator="' + opV + '" allowBlank="1" showErrorMessage="1" sqref="' + sq + '"><formula1>' + f1v + '</formula1>' + (f2v != null ? '<formula2>' + f2v + '</formula2>' : '') + dvExt + '</dataValidation>');
            });
            if (dvParts.length) {
              var dvXml2 = '<dataValidations count="' + dvParts.length + '">' + dvParts.join('') + '</dataValidations>';
              if (sxs.indexOf('<dataValidations') < 0) {
                var dvAt2 = sxs.indexOf('<hyperlinks');
                if (dvAt2 < 0) dvAt2 = sxs.indexOf('<printOptions');
                if (dvAt2 < 0) dvAt2 = sxs.indexOf('<pageMargins');
                if (dvAt2 < 0) dvAt2 = sxs.indexOf('<drawing');
                if (dvAt2 < 0) dvAt2 = sxs.indexOf('</worksheet>');
                sxs = sxs.slice(0, dvAt2) + dvXml2 + sxs.slice(dvAt2);
              }
              // v1.130.1: strict (gt/lt) decimal niyam ka nishan - worksheet ke extLst me
              if (dvStrict.length && sxs.indexOf('SHEETZY-DV-STRICT') < 0) {
                var szMarks = dvStrict.map(function (m) {
                  return '<d sqref="' + m.sq + '" minOp="' + m.minOp + '" maxOp="' + m.maxOp + '"/>';
                }).join('');
                var szExt = '<extLst><ext uri="{SHEETZY-DV-STRICT}"><szStrict>' + szMarks + '</szStrict></ext></extLst>';
                sxs = sxs.replace('</worksheet>', szExt + '</worksheet>');
              }
            }
          }
        } catch (eDV3) { }
        files.set(sName, strU8(sxs));
      });
      // ---- dxfs styles.xml me
      // v1.112.0: print area ko defined name me daalo
      var paNames = '';
      extras.forEach(function (ex2) {
        if (!ex2.printArea || !ex2.name) return;
        var parts = String(ex2.printArea).replace(/\$/g, '').split(':');
        if (!parts[0]) return;
        var q = /^[A-Za-z_][A-Za-z0-9_.]*$/.test(ex2.name) ? ex2.name : ("'" + ex2.name.replace(/'/g, "''") + "'");
        var a1 = parts[0], a2 = parts[1] || parts[0];
        var ref1 = /^([A-Z]+)(\d+)$/i.exec(a1), ref2 = /^([A-Z]+)(\d+)$/i.exec(a2);
        if (!ref1 || !ref2) return;
        var localId = ex2.sheetIndex - 1;
        paNames += '<definedName name="_xlnm.Print_Area" localSheetId="' + localId + '">' + q + '!$' + ref1[1].toUpperCase() + '$' + ref1[2] + ':$' + ref2[1].toUpperCase() + '$' + ref2[2] + '</definedName>';
      });
      // v1.120.0: print titles (repeat rows/cols) bhi definedName me
      var ptNames = '';
      extras.forEach(function (ex3) {
        if (!ex3.printTitles || !ex3.name) return;
        var q3 = /^[A-Za-z_][A-Za-z0-9_.]*$/.test(ex3.name) ? ex3.name : ("'" + ex3.name.replace(/'/g, "''") + "'");
        var bits = [];
        if (ex3.printTitles.rows) {
          var rp = String(ex3.printTitles.rows).split(':');
          bits.push(q3 + '!$' + rp[0] + ':$' + (rp[1] || rp[0]));
        }
        if (ex3.printTitles.cols) {
          var cp2 = String(ex3.printTitles.cols).toUpperCase().split(':');
          bits.push(q3 + '!$' + cp2[0] + ':$' + (cp2[1] || cp2[0]));
        }
        if (!bits.length) return;
        ptNames += '<definedName name="_xlnm.Print_Titles" localSheetId="' + (ex3.sheetIndex - 1) + '">' + bits.join(',') + '</definedName>';
      });
      // v1.113.0: named ranges bhi definedName me
      var nmNames = '';
      var bookNames = App.book.names || {};
      Object.keys(bookNames).forEach(function (nmk) {
        var val = String(bookNames[nmk] || '').replace(/^=/, '').trim();
        if (!val || !/^[A-Za-z_\\][A-Za-z0-9_.\\]*$/.test(nmk)) return;
        if (/^_xlnm\./.test(nmk)) return;
        // v1.114.2: purane / import kiye relative naam bhi absolute karke likho
        nmNames += '<definedName name="' + xmlEsc(nmk) + '">' + xmlEsc(typeof absNameRange === 'function' ? absNameRange(val) : val) + '</definedName>';
      });
      paNames += nmNames + ptNames;
      if (paNames) {
        var wbx = files.get('xl/workbook.xml');
        if (wbx) {
          var wbs = u8str(wbx);
          var block = '<definedNames>' + paNames + '</definedNames>';
          if (/<definedNames[\s\S]*?<\/definedNames>/.test(wbs)) {
            wbs = wbs.replace(/<definedNames[\s\S]*?<\/definedNames>/, function (m0) { return m0.replace('</definedNames>', paNames + '</definedNames>'); });
          } else if (/<definedNames\s*\/>/.test(wbs)) {
            wbs = wbs.replace(/<definedNames\s*\/>/, block);
          } else if (wbs.indexOf('<calcPr') >= 0) {
            wbs = wbs.replace('<calcPr', block + '<calcPr');
          } else {
            wbs = wbs.replace('</workbook>', block + '</workbook>');
          }
          files.set('xl/workbook.xml', strU8(wbs));
        }
      }
      if (dxfs.length) {
        var st = files.get('xl/styles.xml');
        if (st) {
          var sts = u8str(st);
          var block = '<dxfs count="' + dxfs.length + '">' + dxfs.join('') + '</dxfs>';
          if (/<dxfs[^>]*\/>/.test(sts)) sts = sts.replace(/<dxfs[^>]*\/>/, block);
          else if (/<dxfs[^>]*>[\s\S]*?<\/dxfs>/.test(sts)) sts = sts.replace(/<dxfs[^>]*>[\s\S]*?<\/dxfs>/, block);
          else sts = sts.replace('</styleSheet>', block + '</styleSheet>');
          files.set('xl/styles.xml', strU8(sts));
        }
      }
      // v1.127.0: lambi dropdown list ke liye chhupi sheet (Excel ka asli tarika)
      try {
        if (dvLongLists.length) {
          var maxN = 0;
          files.forEach(function (vv, kk) { var mm = /^xl\/worksheets\/sheet(\d+)\.xml$/.exec(kk); if (mm) maxN = Math.max(maxN, +mm[1]); });
          var newIdx = maxN + 1;
          var maxRows = 0;
          dvLongLists.forEach(function (v2) { maxRows = Math.max(maxRows, v2.length); });
          var sheetDataX = '';
          for (var rI = 0; rI < maxRows; rI++) {
            var cellsX = '';
            dvLongLists.forEach(function (vals2, ci2) {
              if (vals2[rI] == null) return;
              var colX = dvColLetter(ci2 + 1);
              cellsX += '<c r="' + colX + (rI + 1) + '" t="inlineStr"><is><t xml:space="preserve">' + xmlEsc(String(vals2[rI])) + '</t></is></c>';
            });
            sheetDataX += '<row r="' + (rI + 1) + '">' + cellsX + '</row>';
          }
          var lastCol = dvColLetter(dvLongLists.length);
          var sheetXmlX = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n'
            + '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
            + '<dimension ref="A1:' + lastCol + maxRows + '"/><sheetData>' + sheetDataX + '</sheetData></worksheet>';
          files.set('xl/worksheets/sheet' + newIdx + '.xml', strU8(sheetXmlX));
          var ctX = files.get('[Content_Types].xml');
          if (ctX) {
            var ctsX = u8str(ctX);
            var partX = '/xl/worksheets/sheet' + newIdx + '.xml';
            if (ctsX.indexOf(partX) < 0) {
              ctsX = ctsX.replace('</Types>', '<Override PartName="' + partX + '" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>');
              files.set('[Content_Types].xml', strU8(ctsX));
            }
          }
          var relIdX = 'rId' + (1000 + newIdx);
          var relsX = files.get('xl/_rels/workbook.xml.rels');
          if (relsX) {
            var relsS = u8str(relsX);
            if (relsS.indexOf('worksheets/sheet' + newIdx + '.xml') < 0) {
              relsS = relsS.replace('</Relationships>', '<Relationship Id="' + relIdX + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + newIdx + '.xml"/></Relationships>');
              files.set('xl/_rels/workbook.xml.rels', strU8(relsS));
            }
          }
          var wbxX = files.get('xl/workbook.xml');
          if (wbxX) {
            var wbsX = u8str(wbxX);
            if (wbsX.indexOf('name="' + DV_LONG_SHEET + '"') < 0) {
              var entryX = '<sheet name="' + DV_LONG_SHEET + '" sheetId="' + (100 + newIdx) + '" state="hidden" r:id="' + relIdX + '"/>';
              wbsX = wbsX.replace('</sheets>', entryX + '</sheets>');
              files.set('xl/workbook.xml', strU8(wbsX));
            }
          }
        }
      } catch (eDVS) { }
      return zipStore(files);
    });
  }

  function doExportXLSX() {
    if (!xlsxReady()) { App.toast('Excel engine load nahi hua - CSV use karo'); return; }
    var wb = XLSX.utils.book_new();
    var names = App.book.order.filter(function (n) { return App.book.sheets[n]; });
    var count = 0;
    names.forEach(function (n) {
      var sh = App.book.sheets[n];
      var ws = sheetToWS(sh);
      var safe = String(n).replace(/[\\\/\?\*\[\]:]/g, ' ').slice(0, 31) || ('Sheet' + (count + 1));
      XLSX.utils.book_append_sheet(wb, ws, safe);
      count++;
    });
    var out = XLSX.write(wb, { bookType: 'xlsx', type: 'array', cellStyles: true });
    var name = String(App.book.name || App.book.activeSheet || 'sheet').replace(/[^\w\u0900-\u097F -]/g, '') || 'sheet';
    // v1.95.0: note (comments) bhi Excel me jaye
    var sheetNotes = {}, anyNote = false, sIdx = 0;
    names.forEach(function (n) {
      sIdx++;
      var sh2 = App.book.sheets[n], list = [];
      Object.keys(sh2.cells).forEach(function (ref) {
        var cc = sh2.cells[ref];
        if (cc && cc.note) list.push({ ref: ref, text: String(cc.note) });
      });
      if (list.length) { anyNote = true; sheetNotes[n] = { sheetIndex: sIdx, notes: list }; }
    });
    // v1.104.0: freeze + rang rules
    var sheetExtras = [], anyExtra = false, sIdxE = 0;
    names.forEach(function (n) {
      sIdxE++;
      var shE = App.book.sheets[n];
      var frE = shE.freezeRowN || (shE.freezeRow ? 1 : 0);
      var fcE = shE.freezeColN || (shE.freezeCol ? 1 : 0);
      var cfE = (shE.cf || []).filter(function (ru) { return ru && ru.range; });
      var dbE = (shE.databars || []).filter(function (ru) { return ru && ru.range; });
      var pgE = shE.page || null;
      var paE = shE.printArea ? String(shE.printArea) : '';
      // v1.114.0: sheet lock bhi Excel me jaye
      var prE = !!shE.protect;
      var prHashE = prE ? String(shE.protectPwHash || '') : '';
      // v1.115.0: kis cell ka lock khula hai (Excel me wahi cell type ho sake)
      var unlkE = prE ? Object.keys(shE.cells || {}).filter(function (k) { return shE.cells[k] && shE.cells[k].lock === false; }) : [];
      var rbE = (shE.rowBreaks || []).slice(), cbE = (shE.colBreaks || []).slice();
      var ptE = (shE.printTitles && (shE.printTitles.rows || shE.printTitles.cols)) ? shE.printTitles : null;
      // v1.126.0: dropdown / value limit (data validation) bhi Excel me jaye
      var dvE = (shE.validations && Object.keys(shE.validations).length) ? shE.validations : null;
      if (frE || fcE || cfE.length || dbE.length || pgE || paE || prE || rbE.length || cbE.length || ptE || shE.hdr || shE.ftr || shE.tabColor || dvE) {
        anyExtra = true;
        sheetExtras.push({ sheetIndex: sIdxE, name: n, freeze: { rows: frE, cols: fcE }, cf: cfE, db: dbE, page: pgE, printArea: paE, protect: prE ? { hash: prHashE } : null, unlocked: unlkE, rowBreaks: rbE, colBreaks: cbE, printTitles: ptE, hdr: (shE.hdr || ''), ftr: (shE.ftr || ''), tabColor: (shE.tabColor || ''), validations: dvE });
      }
    });
    var finish = function (bytes, withNotes, withExtras) {
      download(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), name + '.xlsx');
      App.toast('Excel ban gayi - ' + count + ' sheet, formula aur format' + (withNotes ? ' + note' : '') + (withExtras ? ' + freeze/rang rule' : '') + (anyChart ? ' + chart' : '') + ' ke saath', 3400);
    };
    // v1.105.0: chart bhi Excel me jaye
    var sheetCharts = [], anyChart = false, sIdxC = 0;
    names.forEach(function (n) {
      sIdxC++;
      var shC = App.book.sheets[n];
      var chs = (shC.charts || []).filter(function (c) { return c && c.r; });
      if (chs.length) { anyChart = true; sheetCharts.push({ sheetIndex: sIdxC, name: n, charts: chs }); }
    });
    // v1.123.0: photos bhi Excel me
    var sheetImages = [], anyImages = false, sIdxI = 0;
    names.forEach(function (n) {
      sIdxI++;
      var shI = App.book.sheets[n];
      var ims = (shI.images || []).filter(function (im) { return im && im.src; });
      if (ims.length) { anyImages = true; sheetImages.push({ sheetIndex: sIdxI, name: n, images: ims }); }
    });
    // v1.113.2: named ranges ho to bhi extras step chale
    if (!anyExtra && Object.keys(App.book.names || {}).length) {
      anyExtra = true;
      if (!sheetExtras.length && names.length) sheetExtras.push({ sheetIndex: 1, freeze: { rows: 0, cols: 0 }, cf: [], db: [] });
    }
    var step = Promise.resolve(new Uint8Array(out));
    if (anyNote) step = step.then(function (b) { return addNotesToXlsx(b, sheetNotes); });
    if (anyExtra) step = step.then(function (b) { return addExtrasToXlsx(b, sheetExtras); });
    if (anyChart) step = step.then(function (b) { return addChartsToXlsx(b, sheetCharts); });
    if (anyImages) step = step.then(function (b) { return addImagesToXlsx(b, sheetImages); });
    step.then(function (bytes) {
      finish(bytes, anyNote, anyExtra);
    }, function () {
      finish(out, false, false);
      App.toast('Note/freeze Excel me nahi ja paye - baaki sab sahi hai', 3200);
    });
  };

  function readXLSX(f) {
    ensureXLSX(function () { readXLSX2(f); });
  }
  // 1.78.0 helpers: sheet xml se style index, aur number format code se apna fmt
  function bytesToStr(arr) {
    if (!arr) return '';
    if (typeof arr === 'string') return arr;
    var out = '', CH = 8192;
    for (var i = 0; i < arr.length; i += CH) {
      out += String.fromCharCode.apply(null, Array.prototype.slice.call(arr, i, i + CH));
    }
    return out;
  }

  // v1.97.0: Microsoft 365 / naya Excel comment ko threadedComments me likhta hai
  // (xl/threadedComments/*.xml + xl/persons/person.xml). SheetJS sirf purana
  // comments1.xml padhta hai, isliye ye alag se padhte hain.
  function entUnesc(t) {
    return String(t == null ? '' : t)
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"').replace(/&apos;/g, "'")
      .replace(/&#x([0-9a-fA-F]+);/g, function (m, h) { try { return String.fromCodePoint(parseInt(h, 16)); } catch (e) { return m; } })
      .replace(/&#([0-9]+);/g, function (m, d) { try { return String.fromCodePoint(parseInt(d, 10)); } catch (e) { return m; } })
      .replace(/&amp;/g, '&');
  }
  function xlsxThreadedNotes(wb) {
    var out = {};
    try {
      var files = (wb && wb.files) || {};
      var txt = function (p) { var f = files[p]; return f && f.content ? bytesToStr(f.content) : ''; };
      // person id -> naam (author)
      var persons = {};
      var personXml = txt('xl/persons/person.xml');
      var pre = /<person\b[^>]*>/g, pm;
      while ((pm = pre.exec(personXml))) {
        var pid = /id="([^"]+)"/.exec(pm[0]), dn = /displayName="([^"]*)"/.exec(pm[0]);
        if (pid) persons[pid[1]] = dn ? entUnesc(dn[1]) : '';
      }
      // sheet index -> worksheet file
      var rels = txt('xl/_rels/workbook.xml.rels'), wbxml = txt('xl/workbook.xml');
      var relMap = {}, rm, rre = /<Relationship\b[^>]*>/g;
      while ((rm = rre.exec(rels))) {
        var idm = /Id="([^"]+)"/.exec(rm[0]), tgm = /Target="([^"]+)"/.exec(rm[0]);
        if (idm && tgm) relMap[idm[1]] = String(tgm[1]).replace(/^\.\.\//, '').replace(/^\/?xl\//, '').replace(/^\//, '');
      }
      var si = 0, sm, sre = /<sheet\b[^>]*>/g;
      while ((sm = sre.exec(wbxml))) {
        var ridm = /r:id="([^"]+)"/.exec(sm[0]);
        var target = ridm ? relMap[ridm[1]] : null;
        var sheetFile = target || ('worksheets/sheet' + (si + 1) + '.xml');
        var baseName = sheetFile.replace(/^.*\//, '');
        var srels = txt('xl/' + sheetFile.replace(/[^\/]+$/, '') + '_rels/' + baseName + '.rels');
        var tcPath = '';
        var trm, tre = /<Relationship\b[^>]*>/g;
        while ((trm = tre.exec(srels))) {
          if (/threadedComment/i.test(trm[0])) {
            var tm = /Target="([^"]+)"/.exec(trm[0]);
            if (tm) tcPath = String(tm[1]).replace(/^\.\.\//, 'xl/').replace(/^\//, '');
          }
        }
        if (!tcPath) {
          var g1 = 'xl/threadedComments/threadedComment' + (si + 1) + '.xml';
          var g2 = 'xl/threadedComments/threadedComments' + (si + 1) + '.xml';
          if (files[g1]) tcPath = g1; else if (files[g2]) tcPath = g2;
        }
        var xml = tcPath ? txt(tcPath) : '';
        if (xml) {
          var map = {};
          var cre = /<threadedComment\b[^>]*>([\s\S]*?)<\/threadedComment>/g, cm;
          while ((cm = cre.exec(xml))) {
            var open = cm[0].slice(0, cm[0].indexOf('>') + 1);
            var refm = /ref="([A-Za-z]+[0-9]+)"/.exec(open);
            if (!refm) continue;
            var t = /<text[^>]*>([\s\S]*?)<\/text>/.exec(cm[1]);
            var body = t ? entUnesc(t[1].replace(/<[^>]*>/g, '')).trim() : '';
            if (!body) continue;
            var rf = refm[1].toUpperCase();
            map[rf] = map[rf] ? (map[rf] + '\n' + body) : body;
          }
          if (Object.keys(map).length) out[si] = map;
        }
        si++;
      }
    } catch (e1) { }
    return out;
  }
  // v1.106.0: Excel ki freeze panes + conditional formatting wapas app me
  function sqrefToRange(sq) {
    var m = /^([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?$/.exec(String(sq || '').split(' ')[0]);
    if (!m) return null;
    function colOf(t) { var c = 0; for (var i = 0; i < t.length; i++) c = c * 26 + (t.charCodeAt(i) - 64); return c; }
    var c1 = colOf(m[1]), r1 = +m[2];
    var c2 = m[3] ? colOf(m[3]) : c1, r2 = m[4] ? +m[4] : r1;
    return { r1: r1, c1: c1, r2: r2, c2: c2 };
  }
  function xlsxExtras(wb) {
    var out = {};
    try {
      var files = (wb && wb.files) || {};
      var stylesXml = files['xl/styles.xml'] && files['xl/styles.xml'].content ? bytesToStr(files['xl/styles.xml'].content) : '';
      var dxfs = [];
      var dBlock = /<dxfs[^>]*>([\s\S]*?)<\/dxfs>/.exec(stylesXml);
      if (dBlock) {
        var dre = /<dxf>([\s\S]*?)<\/dxf>/g, dm;
        while ((dm = dre.exec(dBlock[1]))) {
          var inner = dm[1];
          var fg = /<fgColor[^>]*rgb="([0-9A-Fa-f]{6,8})"/.exec(inner);
          var fnc = /<color[^>]*rgb="([0-9A-Fa-f]{6,8})"/.exec(inner);
          dxfs.push({
            bg: fg ? '#' + fg[1].slice(-6) : '#fee2e2',
            fc: fnc ? '#' + fnc[1].slice(-6) : '#b91c1c'
          });
        }
      }
      // v1.112.1: workbook.xml se print area (definedName _xlnm.Print_Area)
      var paByIndex = {};
      try {
        var wbXml2 = files['xl/workbook.xml'] && files['xl/workbook.xml'].content ? bytesToStr(files['xl/workbook.xml'].content) : '';
        // v1.120.0: print titles (rows/cols repeat)
        var ptByIndex = {};
        try {
          var ptre = /<definedName[^>]*name="_xlnm\.Print_Titles"[^>]*localSheetId="(\d+)"[^>]*>([\s\S]*?)<\/definedName>/g, ptm;
          while ((ptm = ptre.exec(wbXml2))) {
            var body3 = String(ptm[2]);
            var rr3 = /\$(\d+):\$(\d+)/.exec(body3);
            var cc3 = /\$([A-Z]+):\$([A-Z]+)/.exec(body3.replace(/\$\d+:\$\d+/g, ''));
            ptByIndex[ptm[1]] = { rows: rr3 ? (rr3[1] + ':' + rr3[2]) : '', cols: cc3 ? (cc3[1] + ':' + cc3[2]) : '' };
          }
        } catch (ePT) { }
        var dnr = /<definedName[^>]*name="_xlnm\.Print_Area"[^>]*localSheetId="(\d+)"[^>]*>([\s\S]*?)<\/definedName>/g, dnm;
        while ((dnm = dnr.exec(wbXml2))) {
          var val = String(dnm[2]).replace(/^'?[^!]*'?!/, '').replace(/\$/g, '');
          var pr = val.split(':');
          if (pr.length) paByIndex[dnm[1]] = pr[0] + (pr[1] ? ':' + pr[1] : '');
        }
      } catch (ePA) { }
      var sheetXml = xlsxSheetXml(wb);
      // v1.127.0: Excel ki list validation ka source range (jaise E1:E5 ya dusri sheet) resolve karo
      var dvNameToPath = {}, dvSst = null;
      (function () {
        try {
          var wbFilesD = wb.files || {};
          var wbXmlD = wbFilesD['xl/workbook.xml'] && wbFilesD['xl/workbook.xml'].content ? bytesToStr(wbFilesD['xl/workbook.xml'].content) : '';
          var relsD = wbFilesD['xl/_rels/workbook.xml.rels'] && wbFilesD['xl/_rels/workbook.xml.rels'].content ? bytesToStr(wbFilesD['xl/_rels/workbook.xml.rels'].content) : '';
          var idToT = {};
          var rre = /<Relationship\b([^>]*)\/?>/g, rrm;
          while ((rrm = rre.exec(relsD))) {
            if (!/worksheet/.test(rrm[1])) continue;
            var rid = (/Id="([^"]+)"/.exec(rrm[1]) || [])[1];
            var tgt = (/Target="([^"]+)"/.exec(rrm[1]) || [])[1];
            if (rid && tgt) idToT[rid] = String(tgt).replace(/^\//, '').replace(/^xl\//, '');
          }
          var sre = /<sheet\b([^>]*)\/?>/g, srm;
          while ((srm = sre.exec(wbXmlD))) {
            var nmD = (/name="([^"]+)"/.exec(srm[1]) || [])[1];
            var ridD = (/r:id="([^"]+)"/.exec(srm[1]) || [])[1];
            if (nmD && ridD && idToT[ridD]) dvNameToPath[nmD.replace(/&amp;/g, '&')] = 'xl/' + idToT[ridD];
          }
        } catch (eWD) { }
      })();
      function dvSstGet(i) {
        if (!dvSst) {
          dvSst = [];
          try {
            var sstF = (wb.files || {})['xl/sharedStrings.xml'];
            if (sstF && sstF.content) {
              var sstX = bytesToStr(sstF.content);
              var siRe = /<si\b[^>]*>([\s\S]*?)<\/si>/g, siM;
              while ((siM = siRe.exec(sstX))) {
                var chunk = siM[1].replace(/<rPh[\s\S]*?<\/rPh>/g, '');
                var tRe = /<t[^>]*>([\s\S]*?)<\/t>/g, tM, acc = '';
                while ((tM = tRe.exec(chunk))) acc += tM[1];
                dvSst.push(acc);
              }
            }
          } catch (eSst) { }
        }
        return dvSst[i] != null ? dvSst[i] : '';
      }
      function dvUnesc(t) {
        return String(t == null ? '' : t).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
      }
      function dvRangeValues(ref, curName) {
        try {
          // v1.127.1: sheet ka naam na ho to wahi sheet (Excel aksar "$A$1:$A$5" likhta hai)
          var rm = /^(?:(?:'([^']+)'|([^!]+))!)?\$?([A-Za-z]+)\$?(\d+)(?::\$?([A-Za-z]+)\$?(\d+))?$/.exec(String(ref).trim());
          if (!rm) return null;
          var nmR = (rm[1] || rm[2] || curName || '').trim();
          var pth = dvNameToPath[nmR];
          if (!pth) return null;
          var fB = (wb.files || {})[pth];
          if (!fB || !fB.content) return null;
          var xR = bytesToStr(fB.content);
          var cA = dvColNum(rm[3]), rA = parseInt(rm[4], 10);
          var cB = rm[5] ? dvColNum(rm[5]) : cA, rB = rm[6] ? parseInt(rm[6], 10) : rA;
          var vals = [];
          for (var rr2 = rA; rr2 <= rB && vals.length < 500; rr2++) {
            for (var cc2 = cA; cc2 <= cB && vals.length < 500; cc2++) {
              var refX = dvColLetter(cc2) + rr2;
              var cRe = new RegExp('<c\\b[^>]*r="' + refX + '"[^>]*?(?:\\/>|>([\\s\\S]*?)<\\/c>)', 'i');
              var cM = cRe.exec(xR);
              if (!cM) continue;
              var innerX = cM[1] || '';
              var isS = /t="s"/.test(cM[0].slice(0, cM[0].indexOf('>') + 1));
              var vM = /<v>([\s\S]*?)<\/v>/.exec(innerX);
              var tM2 = /<t[^>]*>([\s\S]*?)<\/t>/.exec(innerX);
              var valX = '';
              if (isS && vM) valX = dvUnesc(dvSstGet(parseInt(vM[1], 10)));
              else if (tM2) valX = dvUnesc(tM2[1]);
              else if (vM) valX = dvUnesc(vM[1]);
              if (valX !== '') vals.push(valX);
            }
          }
          return vals.length ? vals : null;
        } catch (eRv) { return null; }
      }
      Object.keys(sheetXml).forEach(function (k) {
        var xml = sheetXml[k], ex = {};
        var pm = /<pane\b([^>]*)\/?>/.exec(xml);
        if (pm) {
          var ys = /ySplit="(\d+)"/.exec(pm[1]), xs = /xSplit="(\d+)"/.exec(pm[1]);
          var fr = ys ? +ys[1] : 0, fcol = xs ? +xs[1] : 0;
          if (fr || fcol) ex.freeze = { rows: fr, cols: fcol };
        }
        // v1.114.0: Excel ki sheet protection
        var prm = /<sheetProtection\b([^>]*?)\/?>/.exec(xml);
        if (prm) {
          var sheetAttr = (/sheet="([^"]+)"/.exec(prm[1]) || [])[1];
          if (sheetAttr !== '0') {
            ex.protect = { hash: ((/password="([^"]+)"/.exec(prm[1]) || [])[1] || '') };
          }
        }
        var cfList = [];
        var cre = /<conditionalFormatting[^>]*sqref="([^"]+)"[^>]*>([\s\S]*?)<\/conditionalFormatting>/g, cm2;
        while ((cm2 = cre.exec(xml))) {
          var sq = cm2[1], body = cm2[2];
          var rr = /<cfRule\b([^>]*)>([\s\S]*?)<\/cfRule>/.exec(body);
          if (!rr) continue;
          var attrs = rr[1], inner2 = rr[2];
          var ctype = (/type="([^"]+)"/.exec(attrs) || [])[1] || '';
          var cop = (/operator="([^"]+)"/.exec(attrs) || [])[1] || '';
          var dxfId = (/dxfId="(\d+)"/.exec(attrs) || [])[1];
          var fml = (/<formula>([\s\S]*?)<\/formula>/.exec(inner2) || [])[1] || '';
          // v1.107.0: data bar / colour scale / icon set bhi wapas
          if (ctype === 'dataBar' || ctype === 'colorScale' || ctype === 'iconSet') {
            var rgD = sqrefToRange(sq);
            if (rgD) {
              if (!ex.db) ex.db = [];
              if (ctype === 'dataBar') {
                var dcol = /<color[^>]*rgb="([0-9A-Fa-f]{6,8})"/.exec(inner2);
                ex.db.push({ range: rgD, color: (dcol ? '#' + dcol[1].slice(-6) : '#0f766e') + '59' });
              } else if (ctype === 'colorScale') {
                var cols = [], ccre = /<color[^>]*rgb="([0-9A-Fa-f]{6,8})"/g, ccm;
                while ((ccm = ccre.exec(inner2))) cols.push('#' + ccm[1].slice(-6));
                ex.db.push({ type: 'scale', range: rgD, colors: cols });
              } else {
                var iset = (/iconSet="([^"]+)"/.exec(inner2) || [])[1] || '3TrafficLights1';
                ex.db.push({ type: 'icons', shape: /Traffic|Circle|Symbol/i.test(iset) ? 'circle' : 'tri', range: rgD });
              }
            }
            continue;
          }
          var myOp = '';
          if (ctype === 'cellIs') {
            myOp = cop === 'greaterThan' ? 'gt' : (cop === 'equal' ? 'eq' : (cop === 'lessThan' ? 'lt' : ''));
          } else if (ctype === 'containsText') {
            myOp = 'contains';
            fml = (/text="([^"]*)"/.exec(attrs) || [])[1] || fml;
          } else if (ctype === 'containsBlanks') {
            myOp = 'empty';
          }
          if (!myOp) continue;
          var rg = sqrefToRange(sq);
          if (!rg) continue;
          var dx = (dxfId != null) ? dxfs[+dxfId] : null;
          cfList.push({
            range: rg, op: myOp,
            val: entUnesc(String(fml)).replace(/^"|"$/g, ''),
            bg: dx ? dx.bg : '#fee2e2', fc: dx ? dx.fc : '#b91c1c'
          });
        }
        // v1.112.1: page setup + print area bhi wapas
        var ps = /<pageSetup\b([^>]*)\/?>/.exec(xml);
        var pmg = /<pageMargins\b([^>]*)\/?>/.exec(xml);
        if (ps) {
          var pattr = ps[1];
          var paperId2 = (/paperSize="(\d+)"/.exec(pattr) || [])[1];
          var orient2 = (/orientation="([a-z]+)"/.exec(pattr) || [])[1];
          var fitW2 = (/fitToWidth="(\d+)"/.exec(pattr) || [])[1];
          var mLeft = pmg ? parseFloat((/left="([0-9.]+)"/.exec(pmg[1]) || [])[1]) : 0.39;
          var scaleAttr = (/ scale="(\d+)"/.exec(pattr) || [])[1];
          ex.page = {
            scale: scaleAttr ? parseInt(scaleAttr, 10) : null,
            paper: String(paperId2) === '1' ? 'Letter' : 'A4',
            orientation: orient2 === 'landscape' ? 'landscape' : 'portrait',
            fit: fitW2 === '0' ? false : true,
            margin: (mLeft >= 0.6 ? 'wide' : (mLeft <= 0.25 ? 'narrow' : 'normal'))
          };
        }
        if (cfList.length) ex.cf = cfList;
        // v1.118.0: manual page breaks
        var rbm = /<rowBreaks[^>]*>([\s\S]*?)<\/rowBreaks>/.exec(xml);
        if (rbm) {
          var rlist = [], rre2 = /<brk\b([^>]*)\/?>/g, rmm;
          while ((rmm = rre2.exec(rbm[1]))) {
            var rid = (/id="(\d+)"/.exec(rmm[1]) || [])[1];
            var man = (/man="(\d+)"/.exec(rmm[1]) || [])[1];
            if (rid != null && man === '1') rlist.push(parseInt(rid, 10) + 1);
          }
          if (rlist.length) ex.rowBreaks = rlist;
        }
        var cbm = /<colBreaks[^>]*>([\s\S]*?)<\/colBreaks>/.exec(xml);
        if (cbm) {
          var clist = [], cre2 = /<brk\b([^>]*)\/?>/g, cmm;
          while ((cmm = cre2.exec(cbm[1]))) {
            var cid = (/id="(\d+)"/.exec(cmm[1]) || [])[1];
            var cman = (/man="(\d+)"/.exec(cmm[1]) || [])[1];
            if (cid != null && cman === '1') clist.push(parseInt(cid, 10) + 1);
          }
          if (clist.length) ex.colBreaks = clist;
        }
        // v1.130.1: strict (gt/lt) decimal niyam ka nishan worksheet ke extLst me hota hai
        var dvStrictByRef = {};
        try {
          var szBlock = /<szStrict>([\s\S]*?)<\/szStrict>/.exec(xml);
          if (szBlock) {
            var dRe2 = /<d\b([^>]*)\/?>/g, dm3;
            while ((dm3 = dRe2.exec(szBlock[1]))) {
              var sqS = (/sqref="([^"]+)"/.exec(dm3[1]) || [])[1] || '';
              var mnS = (/minOp="([^"]*)"/.exec(dm3[1]) || [])[1] || '';
              var mxS = (/maxOp="([^"]*)"/.exec(dm3[1]) || [])[1] || '';
              if (!sqS) continue;
              sqS.split(/\s+/).forEach(function (part2) {
                var pm3 = /^([A-Za-z]+)(\d+)(?::([A-Za-z]+)(\d+))?$/.exec(part2);
                if (!pm3) return;
                var q1 = dvColNum(pm3[1]), q2 = parseInt(pm3[2], 10);
                var q3 = pm3[3] ? dvColNum(pm3[3]) : q1, q4 = pm3[4] ? parseInt(pm3[4], 10) : q2;
                for (var qr = q2; qr <= q4 && qr - q2 < 500; qr++) {
                  for (var qc = q1; qc <= q3 && qc - q1 < 100; qc++) {
                    dvStrictByRef[Engine.refStr(qc, qr)] = { minOp: mnS || 'gte', maxOp: mxS || 'lte' };
                  }
                }
              });
            }
          }
        } catch (eSz) { }
        // v1.127.0: Excel ke dropdown / value limit (data validation) wapas
        try {
          var dvOut = {}, dvAny = false;
          var dvRx = /<dataValidation\b([^>]*?)(?:\/>|>([\s\S]*?)<\/dataValidation>)/g, dvm2;
          while ((dvm2 = dvRx.exec(xml))) {
            var dAttrs = dvm2[1] || '', dInner = dvm2[2] || '';
            var dSq = (/sqref="([^"]+)"/.exec(dAttrs) || [])[1] || '';
            if (!dSq) continue;
            var dType = (/type="([^"]+)"/.exec(dAttrs) || [])[1] || '';
            var dOp = (/operator="([^"]+)"/.exec(dAttrs) || [])[1] || '';
            var dF1 = (/<formula1>([\s\S]*?)<\/formula1>/.exec(dInner) || [])[1];
            var dF2 = (/<formula2>([\s\S]*?)<\/formula2>/.exec(dInner) || [])[1];
            var dRule = { values: [], min: null, max: null, minOp: 'gte', maxOp: 'lte' };
            if (dType === 'list') {
              var dRaw = dvUnesc(dF1 || '').trim();
              var dVals = null;
              if (dRaw.charAt(0) === '"') {
                // inline list: "a,b,c" - andar ka "" ek " hai
                dVals = dRaw.replace(/^"|"$/g, '').split(',').map(function (x) { return x.replace(/""/g, '"').trim(); }).filter(function (x) { return x !== ''; });
              } else if (dRaw) {
                // range / naam se aayi list (Excel ka tarika) - values resolve karo
                dVals = dvRangeValues(dRaw, wb.SheetNames[parseInt(k, 10)]);
              }
              if (dVals && dVals.length) dRule.values = dVals;
            } else if (dType === 'decimal' || dType === 'whole' || dType === 'number') {
              var dN1 = parseFloat(dvUnesc(dF1)), dN2 = parseFloat(dvUnesc(dF2));

              if (dOp === 'between') { dRule.min = isFinite(dN1) ? dN1 : null; dRule.max = isFinite(dN2) ? dN2 : null; }
              else if (dOp === 'notBetween') { continue; }
              else if (dOp === 'greaterThan') { dRule.min = isFinite(dN1) ? dN1 : null; dRule.minOp = 'gt'; }
              else if (dOp === 'greaterThanOrEqual') { dRule.min = isFinite(dN1) ? dN1 : null; dRule.minOp = 'gte'; }
              else if (dOp === 'lessThan') { dRule.max = isFinite(dN1) ? dN1 : null; dRule.maxOp = 'lt'; }
              else if (dOp === 'lessThanOrEqual') { dRule.max = isFinite(dN1) ? dN1 : null; dRule.maxOp = 'lte'; }
              else if (dOp === 'equal') { dRule.min = isFinite(dN1) ? dN1 : null; dRule.max = isFinite(dN1) ? dN1 : null; }
              else if (dOp === 'notEqual') { continue; }
              else if (isFinite(dN1)) { dRule.min = dN1; }
            }
            if (!dRule.values.length && dRule.min == null && dRule.max == null) continue;
            dSq.split(/\s+/).forEach(function (part) {
              if (!part) return;
              var dm = /^([A-Za-z]+)(\d+)(?::([A-Za-z]+)(\d+))?$/.exec(part);
              if (!dm) return;
              var dc1 = dvColNum(dm[1]), dr1 = parseInt(dm[2], 10);
              var dc2 = dm[3] ? dvColNum(dm[3]) : dc1, dr2 = dm[4] ? parseInt(dm[4], 10) : dr1;
              for (var dr = dr1; dr <= dr2 && dr - dr1 < 500; dr++) {
                for (var dc = dc1; dc <= dc2 && dc - dc1 < 100; dc++) {
                  var rfD = Engine.refStr(dc, dr);
                  var prevD = dvOut[rfD] || { values: [], min: null, max: null, minOp: 'gte', maxOp: 'lte' };
                  if (dRule.values.length) prevD.values = dRule.values.slice();
                  var stM = dvStrictByRef[rfD];
                  if (dRule.min != null) { prevD.min = dRule.min; prevD.minOp = stM ? stM.minOp : dRule.minOp; }
                  if (dRule.max != null) { prevD.max = dRule.max; prevD.maxOp = stM ? stM.maxOp : dRule.maxOp; }
                  dvOut[rfD] = prevD;
                  dvAny = true;
                }
              }
            });
          }
          if (dvAny) ex.validations = dvOut;
        } catch (eDV4) { }
        // v1.124.0: sheet tab ka rang wapas
        var tcm = /<tabColor\b[^>]*rgb="([0-9a-fA-F]{8})"/.exec(xml);
        if (tcm) ex.tabColor = '#' + tcm[1].slice(2).toUpperCase();
        // v1.121.1: Excel ke header / footer wapas
        var hfm = /<headerFooter\b[^>]*>([\s\S]*?)<\/headerFooter>/.exec(xml);
        if (hfm) {
          function hfText(tag) {
            var mm2 = new RegExp('<' + tag + '\\b[^>]*>([\\s\\S]*?)<\\/' + tag + '>').exec(hfm[1]);
            if (!mm2) return '';
            var t2 = mm2[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
            t2 = t2.replace(/^\s*&[LCR]\s*/, '').replace(/&[LCR]/g, ' ');
            return t2.trim();
          }
          var hTxt = hfText('oddHeader'), fTxt = hfText('oddFooter');
          if (hTxt) ex.hdr = hTxt;
          if (fTxt) ex.ftr = fTxt;
        }
        // v1.115.0: kaun se xf me protection locked="0" hai
        try {
          var xfsBlock = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(stylesXml);
          if (xfsBlock) {
            var protArr = [];
            var pr2 = /<xf\b[^>]*\/>|<xf\b[^>]*>[\s\S]*?<\/xf>/g, pm2;
            while ((pm2 = pr2.exec(xfsBlock[1]))) {
              protArr.push(/<protection\b[^>]*locked="0"/.test(pm2[0]) ? false : true);
            }
            out.__protXf = protArr;
          }
        } catch (ePX) { }
        if (paByIndex[k]) ex.printArea = paByIndex[k];
        if (ptByIndex[k] && (ptByIndex[k].rows || ptByIndex[k].cols)) ex.printTitles = ptByIndex[k];
        if (ex.freeze || ex.cf || ex.page || ex.printArea || ex.protect || ex.rowBreaks || ex.colBreaks || ex.printTitles || ex.hdr || ex.ftr || ex.tabColor || ex.validations) out[k] = ex;
      });
    } catch (e) { }
    return out;
  }

  // v1.116.0: Excel se chart wapas (type, series range, title, legend)
  // v1.123.0: Excel file ki photos wapas app me (drawing anchors + xl/media)
  function xlsxImages(zipMap) {
    var getStr = function (p) { var b = (zipMap && typeof zipMap.get === 'function') ? zipMap.get(p) : null; return b ? u8str(b) : ''; };
    var out = {};
    var mediaPath = function (target) {
      var tp = String(target || '').replace(/^\.\.\//, 'xl/').replace(/^\//, '');
      if (tp.indexOf('xl/') !== 0) tp = 'xl/' + tp;
      return tp;
    };
    var keys = (zipMap && typeof zipMap.keys === 'function') ? Array.from(zipMap.keys()) : [];
    keys.forEach(function (p) {
      var m = /^xl\/worksheets\/_rels\/sheet(\d+)\.xml\.rels$/.exec(p);
      if (!m) return;
      var wi = m[1];
      var relsStr = getStr(p);
      var drawingTargets = [];
      var relRe = /<Relationship\b([^>]*)\/?>/g, rm;
      while ((rm = relRe.exec(relsStr))) {
        var type = (/Type="([^"]+)"/.exec(rm[1]) || [])[1] || '';
        var target = (/Target="([^"]+)"/.exec(rm[1]) || [])[1] || '';
        if (/\/drawing$/.test(type)) drawingTargets.push(mediaPath(target));
      }
      var list = [];
      drawingTargets.forEach(function (dp) {
        var dx = getStr(dp);
        if (!dx) return;
        var drels = getStr('xl/drawings/_rels/' + dp.split('/').pop() + '.rels');
        var imgRel = {};
        var dre = /<Relationship\b([^>]*)\/?>/g, dm;
        while ((dm = dre.exec(drels))) {
          var t2 = (/Type="([^"]+)"/.exec(dm[1]) || [])[1] || '';
          var id2 = (/Id="([^"]+)"/.exec(dm[1]) || [])[1] || '';
          var tg2 = (/Target="([^"]+)"/.exec(dm[1]) || [])[1] || '';
          if (/\/image$/.test(t2) && id2) imgRel[id2] = mediaPath(tg2);
        }
        var flat = dx.replace(/<(\/?)[A-Za-z0-9]+:/g, '<$1');
        var anchorRe = /<oneCellAnchor>([\s\S]*?)<\/oneCellAnchor>|<twoCellAnchor[^>]*>([\s\S]*?)<\/twoCellAnchor>/g, am;
        while ((am = anchorRe.exec(flat))) {
          var chunk = am[1] || am[2] || '';
          var em = /r:embed="([^"]+)"/.exec(chunk);
          if (!em) continue;
          var srcPath = imgRel[em[1]];
          var mediaBytes = srcPath ? ((zipMap && typeof zipMap.get === 'function') ? zipMap.get(srcPath) : null) : null;
          if (!mediaBytes) continue;
          var colM = /<col>(\d+)<\/col>/.exec(chunk);
          var rowM = /<row>(\d+)<\/row>/.exec(chunk);
          var extM = /<ext cx="(\d+)" cy="(\d+)"/.exec(chunk);
          var c = colM ? (parseInt(colM[1], 10) + 1) : 1;
          var r = rowM ? (parseInt(rowM[1], 10) + 1) : 1;
          var w = extM ? Math.max(40, Math.round(parseInt(extM[1], 10) / 9525)) : 240;
          var h = extM ? Math.max(30, Math.round(parseInt(extM[2], 10) / 9525)) : 160;
          var bytes = mediaBytes;
          var b64 = '';
          try {
            var arr = new Uint8Array(bytes);
            var s2 = '';
            for (var k = 0; k < arr.length; k += 8192) s2 += String.fromCharCode.apply(null, arr.subarray(k, k + 8192));
            b64 = btoa(s2);
          } catch (e) { continue; }
          var ext = (/\.([a-z0-9]+)$/i.exec(srcPath) || [])[1] || 'png';
          var mime = ext === 'jpg' ? 'jpeg' : ext;
          list.push({ id: 'i' + Date.now() + Math.floor(Math.random() * 100000) + list.length, r: r, c: c, w: w, h: h, src: 'data:image/' + mime + ';base64,' + b64, name: 'photo.' + ext });
        }
      });
      if (list.length) out[wi] = list;
    });
    return out;
  }

  function xlsxCharts(zipMap) {
    var out = {};
    try {
      var getStr = function (p) {
        if (!zipMap || typeof zipMap.get !== 'function') return '';
        var b = zipMap.get(p);
        return b ? u8str(b) : '';
      };
      var files = { keys: function () { return zipMap ? Array.from(zipMap.keys()) : []; } };
      var a1ToRC = function (s) {
        var m = /^\$?([A-Za-z]+)\$?(\d+)$/.exec(String(s || '').trim());
        if (!m) return null;
        var col = 0, t = m[1].toUpperCase();
        for (var i = 0; i < t.length; i++) col = col * 26 + (t.charCodeAt(i) - 64);
        return { r: parseInt(m[2], 10), c: col };
      };
      var parseRef = function (refIn) {
        var ref = String(refIn || '').replace(/^=/, '').trim();
        var bang = ref.lastIndexOf('!');
        var shName = bang >= 0 ? ref.slice(0, bang).replace(/^'|'$/g, '').replace(/''/g, "'") : '';
        var body = bang >= 0 ? ref.slice(bang + 1) : ref;
        var parts = body.split(':');
        var a = a1ToRC(parts[0]), b = a1ToRC(parts[1] || parts[0]);
        if (!a || !b) return null;
        return { sheet: shName, r1: Math.min(a.r, b.r), c1: Math.min(a.c, b.c), r2: Math.max(a.r, b.r), c2: Math.max(a.c, b.c) };
      };
      var chartPath = function (target) {
        var tp = String(target || '').replace(/^\.\.\//, 'xl/').replace(/^\//, '');
        if (tp.indexOf('xl/') !== 0) tp = 'xl/' + tp;
        return tp;
      };
      files.keys().forEach(function (p) {
        var m = /^xl\/worksheets\/_rels\/sheet(\d+)\.xml\.rels$/.exec(p);
        if (!m) return;
        var wi = m[1];
        var relsStr = getStr(p);
        var chartTargets = [];
        var relRe = /<Relationship\b([^>]*)\/?>/g, rm;
        while ((rm = relRe.exec(relsStr))) {
          var at = rm[1];
          var type = (/Type="([^"]+)"/.exec(at) || [])[1] || '';
          var target = (/Target="([^"]+)"/.exec(at) || [])[1] || '';
          if (/\/chart$/.test(type)) chartTargets.push(chartPath(target));
          else if (/\/drawing$/.test(type)) {
            var dp = chartPath(target);
            var drels = getStr('xl/drawings/_rels/' + dp.split('/').pop() + '.rels');
            var dre = /<Relationship\b([^>]*)\/?>/g, dm2;
            while ((dm2 = dre.exec(drels))) {
              var t2 = (/Type="([^"]+)"/.exec(dm2[1]) || [])[1] || '';
              var tg2 = (/Target="([^"]+)"/.exec(dm2[1]) || [])[1] || '';
              if (/\/chart$/.test(t2)) chartTargets.push(chartPath(tg2));
            }
          }
        }
        var list = [];
        chartTargets.forEach(function (cp) {
          var cx = String(getStr(cp) || "").replace(/<(\/?)[A-Za-z0-9]+:/g, "<$1");
          if (!cx) return;
          var type = 'bar';
          if (/<lineChart>/.test(cx)) type = 'line';
          else if (/<pieChart>/.test(cx)) type = 'pie';
          else if (/<doughnutChart>/.test(cx)) type = 'doughnut';
          else if (/<areaChart>/.test(cx)) type = 'area';
          else if (/<barChart>/.test(cx)) type = (/<barDir val="bar"/.test(cx) ? 'hbar' : 'bar');
          var title = '';
          var tm = /<title>([\s\S]*?)<\/title>/.exec(cx);
          if (tm) {
            var tts = tm[1].match(/<a:t>[\s\S]*?<\/a:t>/g) || tm[1].match(/<t>[\s\S]*?<\/t>/g) || [];
            title = tts.map(function (x) { return x.replace(/<\/?a:t>/g, '').replace(/<\/?t>/g, ''); }).join('').trim();
          }
          // v1.119.0: legend ki asli jagah padho (t/b/r/l/tr)
          var legend = 'none';
          var lgBlk = /<legend>([\s\S]*?)<\/legend>/.exec(cx);
          if (lgBlk) {
            var lgPv = (/<legendPos val="([a-z]+)"/.exec(lgBlk[1]) || [])[1] || 'b';
            legend = lgPv === 't' ? 'top' : (lgPv === 'r' ? 'right' : (lgPv === 'l' ? 'left' : (lgPv === 'tr' ? 'top' : 'bottom')));
          }
          var serM = /<ser>([\s\S]*?)<\/ser>/.exec(cx);
          var bodyS = serM ? serM[1] : cx;
          var valRef = '', catRef = '';
          var vBlock = /<val>([\s\S]*?)<\/val>/.exec(bodyS);
          if (vBlock) { var vf = /<f>([\s\S]*?)<\/f>/.exec(vBlock[1]); if (vf) valRef = vf[1]; }
          var cBlock = /<cat>([\s\S]*?)<\/cat>/.exec(bodyS);
          if (cBlock) { var cf2 = /<f>([\s\S]*?)<\/f>/.exec(cBlock[1]); if (cf2) catRef = cf2[1]; }
          var vr = parseRef(valRef), cr2 = parseRef(catRef);
          // v1.120.1: series ke naam wala cell (tx strRef) - wahi header row hoti hai
          var nmRefM = /<tx>\s*<strRef>\s*<f>([\s\S]*?)<\/f>/.exec(bodyS);
          var nmParsed = nmRefM ? parseRef(nmRefM[1]) : null;
          var rg = null, hdrFlag = false;
          if (vr && cr2 && cr2.r1 === vr.r1 && cr2.r2 === vr.r2) {
            rg = { r1: vr.r1, c1: Math.min(cr2.c1, vr.c1), r2: vr.r2, c2: Math.max(vr.c2, cr2.c2) };
          } else if (vr) rg = { r1: vr.r1, c1: vr.c1, r2: vr.r2, c2: vr.c2 };
          if (!rg) return;
          // agar naam ka cell theek ek row upar hai to range me header row shaamil karo
          if (nmParsed && nmParsed.r === rg.r1 - 1) { rg.r1 = nmParsed.r; hdrFlag = true; }
          list.push({ type: type, r: rg, opts: { title: title, legend: legend, hdr: hdrFlag } });
        });
        if (list.length) out[wi] = list;
      });
    } catch (e) { }
    return out;
  }

  function xlsxSheetXml(wb) {
    var out = {};
    try {
      var files = (wb && wb.files) || {};
      var rels = bytesToStr(files['xl/_rels/workbook.xml.rels'] && files['xl/_rels/workbook.xml.rels'].content);
      var wbxml = bytesToStr(files['xl/workbook.xml'] && files['xl/workbook.xml'].content);
      var relMap = {}, rm, rre = /<Relationship\b[^>]*>/g;
      while ((rm = rre.exec(rels))) {
        var idm = /Id="([^"]+)"/.exec(rm[0]), tgm = /Target="([^"]+)"/.exec(rm[0]);
        if (idm && tgm) relMap[idm[1]] = String(tgm[1]).replace(/^\.\.\//, '').replace(/^\/?xl\//, '').replace(/^\//, '');
      }
      var sm, si = 0, sre = /<sheet\b[^>]*>/g;
      while ((sm = sre.exec(wbxml))) {
        var ridm = /r:id="([^"]+)"/.exec(sm[0]);
        var target = ridm ? relMap[ridm[1]] : null;
        var key = target ? ('xl/' + target) : ('xl/worksheets/sheet' + (si + 1) + '.xml');
        if (files[key] && files[key].content) out[si] = bytesToStr(files[key].content);
        si++;
      }
      if (!si) {
        Object.keys(files).forEach(function (k) {
          var m2 = /^xl\/worksheets\/[^\/]+\.xml$/.exec(k);
          if (m2) { out[si] = bytesToStr(files[k].content); si++; }
        });
      }
    } catch (e0) { }
    return out;
  }
  // 1.83.0: is build me wb.Styles.Borders khaali aata hai, isliye styles.xml se border khud padhte hain
  function styleBorders(wb) {
    var out = [];
    try {
      var files = (wb && wb.files) || {};
      var xml = files['xl/styles.xml'] ? bytesToStr(files['xl/styles.xml'].content) : '';
      var m = /<borders\b[^>]*>([\s\S]*?)<\/borders>/.exec(xml);
      if (!m) return out;
      m[1].split('<border').slice(1).forEach(function (ch) {
        var sides = {};
        ['left', 'right', 'top', 'bottom'].forEach(function (sd) {
          var re = new RegExp('<' + sd + '\\b([^>]*?)(?:/>|>([\\s\\S]*?)</' + sd + '>)');
          var sm = re.exec(ch);
          if (!sm) return;
          var stm = /style="([^"]+)"/.exec(sm[1] || '');
          if (!stm) return;
          var colm = /rgb="([0-9A-Fa-f]{6,8})"/.exec(sm[2] || '');
          sides[sd] = { style: stm[1], color: colm ? colm[1] : null };
        });
        out.push(sides);
      });
    } catch (e0) { }
    return out;
  }
  function cellStyleMap(xml) {
    var out = {};
    if (!xml) return out;
    var re = /<c\b[^>]*>/g, m;
    while ((m = re.exec(xml))) {
      var tag = m[0];
      var rr = /\br="([A-Z]+[0-9]+)"/.exec(tag);
      if (!rr) continue;
      var ss = /\bs="([0-9]+)"/.exec(tag);
      if (ss) out[rr[1]] = +ss[1];
    }
    return out;
  }
  function fmtFromCode(z) {
    var c2 = String(z == null ? '' : z).trim();
    if (!c2 || /^general$/i.test(c2)) return null;
    if (/\u20b9|Rs\.?|INR|\[\$/.test(c2)) return 'currency';
    if (/%/.test(c2)) return 'percent';
    if (!/#/.test(c2) && /[dmy]/i.test(c2) && /[\/\-.]/.test(c2)) return 'date';
    if (/#,##0|#,##/.test(c2)) return 'number';
    if (/^0\.0+$/.test(c2)) return 'decimal';
    return null;
  }
  // v1.124.2: "sheet khaali hai?" - photo ya chart wali sheet khaali nahi hai
  // (pehle sirf cells dekhte the, isliye sirf photo wali sheet import par ud jati thi)
  function sheetKhaaliHai(sh) {
    if (!sh) return true;
    if (sh.cells && Object.keys(sh.cells).length) return false;
    if (sh.images && sh.images.length) return false;
    if (sh.charts && sh.charts.length) return false;
    return true;
  }
  function readXLSX2(f) {
    if (!xlsxReady()) { App.toast('Excel engine load nahi hua'); return; }
    var fr = new FileReader();
    fr.onload = function () {
      try {
        var wb = XLSX.read(new Uint8Array(fr.result), { type: 'array', cellStyles: true, bookFiles: true });
        App.pushUndo();
        // 1.88.0: agar abhi ki book khaali hai to Excel file hi book banti hai
        // (pehle khaali "Sheet1" bhi reh jata tha - file ke saath ek fizool tab)
        var bookKhaali = true;
        (App.book.order || []).forEach(function (nm0) {
          var s0 = App.book.sheets[nm0];
          if (!sheetKhaaliHai(s0)) bookKhaali = false;
        });
        if (bookKhaali) {
          var fresh0 = App.newBook();
          fresh0.easy = App.book.easy; fresh0.dark = App.book.dark;
          fresh0.name = App.book.name || fresh0.name;
          // 1.88.1: khaali book me default "Sheet1" bhi na rakho, warna file ki Sheet1 se takra jata hai
          fresh0.order = []; fresh0.sheets = {}; fresh0.activeSheet = '';
          App.book = fresh0;
        }
        var first = null, total = 0;
        var sheetNameByWi = {};
        // v1.98.0: is import me ab tak jode gaye sheet naam (khaali sheet replace wali check ke liye)
        var addedNow = {};
        // v1.99.0: naam badalne par user ko toast (bhari sheet ka data kabhi nahi udta)
        var renamedSheets = [];
        // v1.113.3: purana naam -> naya naam (named ranges ka sheet hissa badalne ke liye)
        var renamedMap = {};
        var fileNames = null;
        // 1.78.0: SheetJS is build me cell.s poora style nahi deta (bold/rang chhoot jate the).
        // Isliye sheet xml se har cell ka style index (s="N") nikaal ke wb.Styles se jodte hain.
        var sheetXmlByIndex = xlsxSheetXml(wb);
        // v1.106.0: freeze + rang rules bhi wapas
        var sheetExtras = xlsxExtras(wb);
        // v1.113.0: Excel ke named ranges wapas
        try {
          var wbFilesX = wb.files || {};
          var wbXmlX = wbFilesX['xl/workbook.xml'] && wbFilesX['xl/workbook.xml'].content ? bytesToStr(wbFilesX['xl/workbook.xml'].content) : '';
          var dnRe = /<definedName\b([^>]*)>([\s\S]*?)<\/definedName>/g, dnM;
          var foundNames = {};
          while ((dnM = dnRe.exec(wbXmlX))) {
            var attrsX = dnM[1];
            var nmX = (/name="([^"]+)"/.exec(attrsX) || [])[1] || '';
            if (!nmX || /^_xlnm\./.test(nmX)) continue;
            foundNames[nmX] = String(dnM[2]).trim().replace(/^=/, '');
          }
          if (Object.keys(foundNames).length) {
            fileNames = foundNames;
            App.book.names = App.book.names || {};
            Object.keys(foundNames).forEach(function (k3) { App.book.names[k3] = foundNames[k3]; });
          }
        } catch (eNm) { }
        // v1.97.0: naya Excel (M365) ke threaded comment
        var threadedNotes = xlsxThreadedNotes(wb);
        var borderTable = styleBorders(wb);
        // v1.127.0: Excel ki chhupi sheet (jaise lambi list wali _SheetzyList) tab na bane
        var hiddenNames = {};
        try {
          var wbFilesH = wb.files || {};
          var wbXmlH = wbFilesH['xl/workbook.xml'] && wbFilesH['xl/workbook.xml'].content ? bytesToStr(wbFilesH['xl/workbook.xml'].content) : '';
          var hRe = /<sheet\b([^>]*)\/?>/g, hM;
          while ((hM = hRe.exec(wbXmlH))) {
            if (!/state="(hidden|veryHidden)"/.test(hM[1])) continue;
            var hNm = (/name="([^"]+)"/.exec(hM[1]) || [])[1];
            if (hNm) hiddenNames[hNm.replace(/&amp;/g, '&')] = 1;
          }
        } catch (eHid) { }
        wb.SheetNames.forEach(function (nm, wi) {
          if (hiddenNames[nm]) { sheetNameByWi[wi] = null; return; }
          var ws = wb.Sheets[nm];
          // 1.87.0: khaali sheet bhi tab banti hai (Excel jaisa) - pehle chhoot jati thi
          var isEmptySheet = !ws || !ws['!ref'];
          var range = isEmptySheet ? { s: { r: 0, c: 0 }, e: { r: 59, c: 11 } } : XLSX.utils.decode_range(ws['!ref']);
          var sheetName = String(nm || 'Sheet').slice(0, 22);
          var base = sheetName, n2 = 2;
          // v1.98.0: Excel jaisa - book me isi naam ki khaali sheet ho to usko hata ke
          // file ki sheet usi naam par aati hai (pehle "Sheet1 2" ban jati thi).
          while (App.book.sheets[sheetName]) {
            var exSh = App.book.sheets[sheetName];
            var exKhaali = sheetKhaaliHai(exSh);
            if (exKhaali && !addedNow[sheetName]) {
              delete App.book.sheets[sheetName];
              App.book.order = (App.book.order || []).filter(function (x) { return x !== sheetName; });
              break;
            }
            sheetName = base + ' ' + n2; n2++;
          }
          if (sheetName !== base) { renamedSheets.push(base + ' \u2192 ' + sheetName); renamedMap[base] = sheetName; }
          // 1.86.0: khaali sheet bhi ginti me hai (warna uske baad wali har sheet ka style ek aage chala jata tha)
          var styleMap = cellStyleMap(sheetXmlByIndex[wi]);
          var sh = {
            name: sheetName,
            rows: Math.max(60, range.e.r + 20),
            cols: Math.max(12, range.e.c + 3),
            cells: {}, colW: {}, rowH: {}, freezeRow: false, freezeCol: false, filter: null,
            hiddenRows: {}, hiddenCols: {}, tabColor: null, protect: false
          };
          for (var r = isEmptySheet ? 1 : range.s.r; r <= (isEmptySheet ? 0 : range.e.r); r++) { // khaali sheet par loop nahi chalta
            for (var c = range.s.c; c <= range.e.c; c++) {
              var cell = ws[XLSX.utils.encode_cell({ r: r, c: c })];
              if (!cell) continue;
              var raw = '', cellType = null;
              if (cell.f) raw = '=' + String(cell.f).replace(/_xlfn\./g, '').replace(/_xlws\./g, '');
              else if (cell.v == null) continue;
              else if (cell.t === 's' || cell.t === 'str') { raw = String(cell.v); cellType = 'text'; }
              else raw = String(cell.v);
              if (raw === '') continue;
              var stl = {};
              // 1.78.0: number format (currency / date / percent) wapas laao
              var zcode = cell.z || (cell.s && cell.s.numFmt) || '';
              var fmtK = fmtFromCode(zcode);
              if (fmtK) stl.fmt = fmtK;
              // 1.78.0: bold / rang / border / align - sheet xml ke style index se
              var xfi = styleMap[Engine.refStr(c + 1, r + 1)];
              if (xfi != null && wb.Styles && wb.Styles.CellXf && wb.Styles.CellXf[xfi]) {
                var xf = wb.Styles.CellXf[xfi];
                var fnt = wb.Styles.Fonts && wb.Styles.Fonts[xf.fontId || 0];
                if (fnt) {
                  if (fnt.bold) stl.b = true;
                  if (fnt.italic) stl.i = true;
                  if (fnt.underline) stl.u = true;
                  if (fnt.strike) stl.st = true;
                  // 1.83.0: font size wapas (sirf jab default size se alag ho)
                  if (fnt.sz) {
                    var defSz = (wb.Styles.Fonts && wb.Styles.Fonts[0] && wb.Styles.Fonts[0].sz) || 11;
                    if (Math.abs(Number(fnt.sz) - Number(defSz)) > 0.01) stl.fs = Math.round(Number(fnt.sz));
                  }
                  if (fnt.color && fnt.color.rgb) {
                    var fc3 = String(fnt.color.rgb);
                    // 1.88.0: Excel ka default kaala rang (000000) chhod do - warna dark mode me text dikhta hi nahi
                    if (/^[0-9A-Fa-f]{6,8}$/.test(fc3) && fc3.slice(-6).toUpperCase() !== '000000') stl.fc = '#' + fc3.slice(-6);
                  }
                }
                var fl2 = wb.Styles.Fills && wb.Styles.Fills[xf.fillId || 0];
                if (fl2 && fl2.fgColor && fl2.fgColor.rgb) {
                  var bg3 = String(fl2.fgColor.rgb);
                  var bg3k = bg3.slice(-6).toUpperCase();
                  // 1.88.0: safed bharni (FFFFFF) default hai - use chhod do, warna dark mode me cell safed reh jata hai
                  if (/^[0-9A-Fa-f]{6,8}$/.test(bg3) && bg3k !== '000000' && bg3k !== 'FFFFFF') stl.bg = '#' + bg3.slice(-6);
                }
                if (xf.alignment && xf.alignment.horizontal && xf.alignment.horizontal !== 'general') {
                  var hz = String(xf.alignment.horizontal);
                  stl.al = hz === 'center' ? 'center' : (hz === 'right' ? 'right' : 'left');
                }
                // 1.83.0: border wapas (thin/medium/dashed/dotted/double + side + rang)
                var bdx = borderTable[xf.borderId || 0];
                if (bdx) {
                  var bsides = [];
                  ['left', 'right', 'top', 'bottom'].forEach(function (sd) { if (bdx[sd] && bdx[sd].style) bsides.push(sd); });
                  if (bsides.length) {
                    var bs0 = String(bdx[bsides[0]].style);
                    stl.bd = bs0 === 'medium' ? 'medium' : bs0 === 'dashed' ? 'dashed' : bs0 === 'dotted' ? 'dotted' : bs0 === 'double' ? 'double' : 'all';
                    if (bdx[bsides[0]].color) stl.bdc = '#' + String(bdx[bsides[0]].color).slice(-6);
                    if (bsides.length < 4) {
                      var bset = bsides.slice().sort().join(',');
                      stl.bdS = { 'bottom': 'bottom', 'left': 'left', 'right': 'right', 'top': 'top', 'left,right': 'leftright', 'bottom,top': 'topbottom' }[bset] || 'outline';
                    }
                  }
                }
              }
              var cs = cell.s || null;
              if (cs) {
                if (cs.font && cs.font.bold) stl.b = true;
                if (cs.font && cs.font.color && cs.font.color.rgb) {
                  var fc2 = String(cs.font.color.rgb);
                  if (/^[0-9A-Fa-f]{6,8}$/.test(fc2) && fc2.slice(-6).toUpperCase() !== '000000') stl.fc = '#' + fc2.slice(-6);
                }
                if (cs.fill && cs.fill.fgColor && cs.fill.fgColor.rgb) {
                  var bg2 = String(cs.fill.fgColor.rgb);
                  var bg2k = bg2.slice(-6).toUpperCase();
                  if (/^[0-9A-Fa-f]{6,8}$/.test(bg2) && bg2k !== '000000' && bg2k !== 'FFFFFF') stl.bg = '#' + bg2.slice(-6);
                }
                if (cs.font && cs.font.sz) stl.fs = Math.round(cs.font.sz);
              }
              var newCell = { raw: raw, style: stl }; if (cellType) newCell.type = cellType;
              // v1.115.0: Excel ka per-cell lock wapas
              var protXf = sheetExtras && sheetExtras.__protXf;
              if (protXf) {
                var pxi = (xfi != null ? protXf[xfi] : protXf[0]);
                if (pxi === false) newCell.lock = false;
              }
              // v1.95.1: Excel ke note (comments) wapas app me
              if (cell.c && cell.c.length) {
                var nt = cell.c.map(function (cx) { return cx && cx.t != null ? String(cx.t) : ''; }).join('\n').trim();
                if (nt) newCell.note = nt;
              }
              sh.cells[Engine.refStr(c + 1, r + 1)] = newCell;
              total++;
            }
          }
          // v1.97.0: threaded comment note (cell par legacy note ho to naya jeete)
          var tnote = threadedNotes[wi];
          if (tnote) {
            Object.keys(tnote).forEach(function (rf) {
              var exn = sh.cells[rf];
              if (exn) exn.note = tnote[rf];
              else sh.cells[rf] = { raw: '', style: {}, note: tnote[rf] };
            });
          }
          // v1.106.0: Excel ke freeze panes aur rang rules app me wapas
          var exF = sheetExtras[wi];
          if (exF) {
            if (exF.freeze && exF.freeze.rows) { sh.freezeRow = true; sh.freezeRowN = exF.freeze.rows; }
            if (exF.freeze && exF.freeze.cols) { sh.freezeCol = true; sh.freezeColN = exF.freeze.cols; }
            if (exF.cf && exF.cf.length) sh.cf = exF.cf;
            if (exF.db && exF.db.length) sh.databars = exF.db;
            if (exF.page) sh.page = exF.page;
            if (exF.printArea) sh.printArea = exF.printArea;
            // v1.114.0: sheet protection wapas (password Excel ka hash hi rehta hai)
            if (exF.protect) { sh.protect = true; sh.protectPwHash = exF.protect.hash || ''; }
            if (exF.printTitles) sh.printTitles = exF.printTitles;
            if (exF.rowBreaks && exF.rowBreaks.length) sh.rowBreaks = exF.rowBreaks;
            if (exF.colBreaks && exF.colBreaks.length) sh.colBreaks = exF.colBreaks;
            // v1.121.1: header / footer wapas
            if (exF.hdr) sh.hdr = exF.hdr;
            if (exF.ftr) sh.ftr = exF.ftr;
            // v1.124.0: tab ka rang wapas
            if (exF.tabColor) sh.tabColor = exF.tabColor;
            // v1.126.0: Excel ke dropdown / value limit wapas
            if (exF.validations && Object.keys(exF.validations).length) sh.validations = exF.validations;
          }
          // v1.117.2: khaali (sirf style wale) unlocked cell bhi wapas banao - SheetJS aise cell
          // ko value ke bina chhod deta hai, isliye lock=false chhoot jata tha
          try {
            var protArr2 = sheetExtras && sheetExtras.__protXf;
            if (protArr2 && styleMap) {
              Object.keys(styleMap).forEach(function (rf) {
                var xi = styleMap[rf];
                if (xi == null || protArr2[xi] !== false) return;
                var ec = sh.cells[rf];
                if (!ec) {
                  sh.cells[rf] = { raw: '', style: {}, lock: false };
                  var mm = /^([A-Z]+)(\d+)$/.exec(rf);
                  if (mm) {
                    var rr2 = parseInt(mm[2], 10);
                    if (rr2 >= sh.rows) sh.rows = rr2 + 20;
                    var cc2 = 0, cl2 = mm[1];
                    for (var kk = 0; kk < cl2.length; kk++) cc2 = cc2 * 26 + (cl2.charCodeAt(kk) - 64);
                    if (cc2 >= sh.cols) sh.cols = cc2 + 3;
                  }
                } else {
                  ec.lock = false;
                }
              });
            }
          } catch (ePL) { }
          // v1.93.0: Excel ki merge cells wapas
          if (ws['!merges'] && ws['!merges'].length) {
            sh.merges = [];
            ws['!merges'].forEach(function (mg) {
              if (!mg || !mg.s || !mg.e) return;
              sh.merges.push({ r1: mg.s.r + 1, c1: mg.s.c + 1, r2: mg.e.r + 1, c2: mg.e.c + 1 });
            });
          }
          if (ws['!cols']) {
            for (var ci = 0; ci < ws['!cols'].length; ci++) {
              var w = ws['!cols'][ci];
              if (w && w.wch) sh.colW[ci + 1] = Math.max(56, Math.round(w.wch * 7));
            }
          }
          App.book.sheets[sheetName] = sh;
          App.book.order.push(sheetName);
          addedNow[sheetName] = 1;
          sheetNameByWi[wi] = sheetName;
          if (!first) first = sheetName;
        });
        // v1.113.3: agar sheet ka naam clash se badla, to named range ka sheet hissa bhi badlo
        // (warna naam purani sheet ko point karta reh jata - galat number, chupchaap)
        if (fileNames && App.book.names && Object.keys(renamedMap).length) {
          var escRe = function (t) { return String(t).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); };
          Object.keys(fileNames).forEach(function (k4) {
            var v4 = String(App.book.names[k4] || '');
            Object.keys(renamedMap).forEach(function (o4) {
              var re4 = new RegExp("^'?" + escRe(o4) + "'?!", 'i');
              if (re4.test(v4)) v4 = v4.replace(re4, "'" + renamedMap[o4] + "'!");
            });
            App.book.names[k4] = v4;
          });
        }
        if (!first) {
          // 1.88.1: file me kuch na mile to book wapas normal (khaali book me sheet bachi rahe)
          if (!App.book.order.length) { App.book = App.newBook(); App.buildGrid(); App.renderSheetTabs(); }
          App.toast('Is file me koi data nahi mila'); return;
        }
        // v1.116.1: Excel ke chart wapas app me (raw zip se padhte hain - wb.files me rels nahi aate)
        try {
          zipRead(new Uint8Array(fr.result)).then(function (zipM) {
            try {
              var chartsBySheet = xlsxCharts(zipM);
              Object.keys(chartsBySheet).forEach(function (wi2) {
                // sheet1.xml.rels = workbook ka pehla sheet (0-based index wi2-1)
                var nm2 = sheetNameByWi[String(Number(wi2) - 1)] || sheetNameByWi[wi2];
                var sh2 = nm2 && App.book.sheets[nm2];
                if (!sh2) return;
                sh2.charts = sh2.charts || [];
                chartsBySheet[wi2].forEach(function (c2) {
                // v1.120.2: header row data se pehchano (refs par bharosa nahi) - warna
                // har round-trip me ek data row kat jati thi
                try {
                  if (c2 && c2.r && c2.r.r1 > 1 && !(c2.opts && c2.opts.hdr)) {
                    var upR = c2.r.r1 - 1, hdrLooks = false;
                    for (var cc4 = c2.r.c1 + 1; cc4 <= c2.r.c2; cc4++) {
                      var rawv = (sh2.cells[Engine.refStr(cc4, upR)] || {}).raw;
                      if (rawv != null && String(rawv) !== '' && isNaN(Number(String(rawv).replace(/,/g, '')))) { hdrLooks = true; break; }
                    }
                    if (hdrLooks) { c2.r.r1 = upR; c2.opts = c2.opts || {}; c2.opts.hdr = true; }
                  }
                } catch (eUp) { }
                sh2.charts.push(c2);
              });
              });
              App.save(); App.paintAll();
            } catch (eCh2) { }
          }, function () { });
        } catch (eCh) { }
        // v1.123.0: photos wapas
        try {
          zipRead(new Uint8Array(fr.result)).then(function (zipI) {
            try {
              var imgsBySheet = xlsxImages(zipI);
              Object.keys(imgsBySheet).forEach(function (wi3) {
                var nm3 = sheetNameByWi[String(Number(wi3) - 1)] || sheetNameByWi[wi3];
                var sh3 = nm3 && App.book.sheets[nm3];
                if (!sh3) return;
                sh3.images = (sh3.images || []).concat(imgsBySheet[wi3]);
              });
              App.save();
              if (window.Tools && Tools.renderImages) { try { Tools.renderImages(); } catch (e) { } }
            } catch (eImg) { }
          }, function () { });
        } catch (eImg2) { }
        App.book.activeSheet = first;
        App.sel = { r: 1, c: 1, r2: 1, c2: 1 };
        App.buildGrid(); App.renderSheetTabs(); App.save();
        App.toast('Excel khul gayi - ' + wb.SheetNames.length + ' sheet, ' + total + ' cell', 3000);
        // v1.99.0: naam clash hua ho to saaf batao
        if (renamedSheets.length) {
          setTimeout(function () {
            App.toast('Sheet ka naam badal diya (pehle se wahi naam tha): ' + renamedSheets.join(', '), 5000);
          }, 3200);
        }
      } catch (e) {
        // 1.88.1: beech me error aaye to bhi book me kam se kam ek sheet rahe
        try { if (!App.book.order || !App.book.order.length) { App.book = App.newBook(); App.buildGrid(); App.renderSheetTabs(); } } catch (e2) { }
        App.toast('Excel file padhne mein dikkat: ' + e.message);
      }
    };
    fr.readAsArrayBuffer(f);
  }

  // ---------------- print ----------------
  // v1.29.0 - print options: header repeat + fit to width
  // v1.112.0: page layout - paper, orientation, margins, fit, print area
  T.pageLayout = function () {
    var sh = App.sheet();
    var pg = sh.page || (sh.page = { paper: 'A4', orientation: 'portrait', fit: true, margin: 'normal' });
    if (!pg.paper) pg.paper = 'A4';
    if (!pg.margin) pg.margin = 'normal';
    var wrap = App.el('div');
    wrap.appendChild(App.el('p', 'hint', 'Print / PDF ka page kaise dikhe - paper, landscape, margin aur print area.'));
    function selField(label, opts, cur) {
      var f = App.el('div', 'field');
      f.appendChild(App.el('label', null, label));
      var s = App.el('select');
      opts.forEach(function (o) {
        var op = App.el('option', null, o[1]); op.value = o[0];
        if (o[0] === cur) op.selected = true;
        s.appendChild(op);
      });
      f.appendChild(s); wrap.appendChild(f);
      return s;
    }
    var paperSel = selField('Paper', [['A4', 'A4 (sabse aam)'], ['Letter', 'Letter (US)']], pg.paper);
    var orientSel = selField('Layout', [['portrait', 'Khada (portrait)'], ['landscape', 'Aada (landscape)']], pg.orientation || 'portrait');
    var marginSel = selField('Margin', [['narrow', 'Patla (5 mm)'], ['normal', 'Normal (10 mm)'], ['wide', 'Chaura (18 mm)']], pg.margin);
    var fitRow = App.el('label');
    fitRow.style.cssText = 'display:flex;gap:8px;align-items:center;margin:8px 0;font-size:13.5px';
    var fitCb = App.el('input'); fitCb.type = 'checkbox'; fitCb.checked = (pg.fit !== false);
    fitRow.appendChild(fitCb);
    fitRow.appendChild(App.el('span', null, 'Ek page ki chaudai me fit karo (column kaate nahi jayenge)'));
    wrap.appendChild(fitRow);

    // v1.120.0: print titles + scaling
    var ttl0 = sh.printTitles || {};
    function textField(label, val, ph) {
      var f2 = App.el('div', 'field');
      f2.appendChild(App.el('label', null, label));
      var inp = App.el('input');
      inp.type = 'text'; inp.value = val || ''; inp.placeholder = ph || '';
      inp.style.cssText = 'width:100%;padding:8px;border:1px solid #d7e3e0;border-radius:9px;font-size:13.5px';
      f2.appendChild(inp); wrap.appendChild(f2);
      return inp;
    }
    var trInp = textField('Print titles - upar repeat hone wali rows (jaise 1:2)', ttl0.rows, '1:2');
    var tcInp = textField('Print titles - bayen repeat hone wale columns (jaise A:B)', ttl0.cols, 'A:B');
    var scInp = textField('Scaling % (khaali = page ki chaudai me fit)', (pg.scale ? String(pg.scale) : ''), 'jaise 85');
    function pageObjNow() {
      var scv = parseFloat(scInp.value);
      return {
        paper: paperSel.value, orientation: orientSel.value, fit: fitCb.checked, margin: marginSel.value,
        scale: (isFinite(scv) && scv >= 10 && scv <= 400) ? Math.round(scv) : null
      };
    }
    function titlesNow() {
      var rr = (trInp.value || '').trim().replace(/\$/g, '');
      var cc = (tcInp.value || '').trim().replace(/\$/g, '').toUpperCase();
      sh.printTitles = { rows: /^\d+(:\d+)?$/.test(rr) ? rr : '', cols: /^[A-Z]+(:[A-Z]+)?$/.test(cc) ? cc : '' };
    }
    var paRow = App.el('div', 'chip-row');
    paRow.style.marginTop = '6px';
    var paInfo = App.el('p', 'hint', 'Print area: ' + (sh.printArea ? sh.printArea : 'poora data'));
    var bSet = App.el('button', 'chip', 'Chune hue cell print area banao');
    bSet.onclick = function () {
      var rg = App.range();
      sh.printArea = Engine.refStr(rg.c1, rg.r1) + ':' + Engine.refStr(rg.c2, rg.r2);
      paInfo.textContent = 'Print area: ' + sh.printArea;
      App.save();
      App.toast('Print area: ' + sh.printArea);
    };
    var bClr = App.el('button', 'chip', 'Print area hatayo');
    bClr.onclick = function () {
      sh.printArea = '';
      paInfo.textContent = 'Print area: poora data';
      App.save();
      App.toast('Print area hata diya');
    };
    // v1.120.0: sirf chune hue cell print karo (print area badle bina)
    var bSel = App.el('button', 'chip', 'Sirf chune hue cell print karo');
    bSel.onclick = function () {
      var rg = App.range();
      var prev = sh.printArea;
      sh.printArea = Engine.refStr(rg.c1, rg.r1) + ':' + Engine.refStr(rg.c2, rg.r2);
      App.closeModal();
      setTimeout(function () {
        T.printSheet();
        setTimeout(function () { sh.printArea = prev; App.save(); }, 1200);
      }, 200);
    };
    paRow.appendChild(bSet); paRow.appendChild(bClr); paRow.appendChild(bSel);
    wrap.appendChild(paRow);
    wrap.appendChild(paInfo);

    App.modal({
      title: 'Page layout (print / PDF)', body: wrap,
      buttons: [
        { label: 'Preview dekho', kind: 'ghost', onClick: function () {
          sh.page = pageObjNow();
          titlesNow();
          App.save();
          setTimeout(function () { T.printPreview(); }, 150);
          return false;
        } },
        { label: 'Print karo', kind: 'primary', onClick: function () {
          sh.page = pageObjNow();
          titlesNow();
          sh.printFitWidth = fitCb.checked;
          App.save();
          setTimeout(function () { T.printSheet(); }, 150);
          return false;
        } },
        { label: 'Band karo', kind: 'ghost' }
      ]
    });
  };


  // ---------------- v1.121.0: ek hi "Print / Page layout" dialog ----------------
  T.printLayout = function () {
    var sh = App.sheet();
    if (!sh) return;
    sh.page = sh.page || { paper: 'A4', orientation: 'portrait', fit: true, margin: 'normal', scale: null };
    var pg = sh.page;
    var wrap = App.el('div');
    var inputCss = 'width:100%;padding:8px;border:1px solid #d7e3e0;border-radius:9px;font-size:13.5px';

    function sect(title) {
      var d = App.el('div');
      d.style.cssText = 'margin-top:12px;padding-top:10px;border-top:1px solid #e3e7ec';
      var h = App.el('div', null, title);
      h.style.cssText = 'font-weight:700;font-size:12.5px;color:#0f766e;margin-bottom:6px';
      d.appendChild(h); wrap.appendChild(d);
      return d;
    }
    function selRow(parent, label, opts, val, onChange) {
      var f = App.el('div'); f.style.cssText = 'display:flex;gap:8px;align-items:center;margin:6px 0';
      var l = App.el('label', null, label); l.style.cssText = 'font-size:12.5px;min-width:104px';
      var s2 = App.el('select'); s2.style.cssText = 'flex:1;padding:7px;border:1px solid #d7e3e0;border-radius:9px;font-size:13px';
      opts.forEach(function (o) {
        var op = App.el('option', null, o[1]); op.value = o[0];
        if (String(val) === String(o[0])) op.selected = true;
        s2.appendChild(op);
      });
      s2.onchange = function () { onChange(s2.value); };
      f.appendChild(l); f.appendChild(s2); parent.appendChild(f);
      return s2;
    }
    function textRow(parent, label, val, ph, onSet) {
      var f = App.el('div'); f.style.cssText = 'margin:6px 0';
      var l = App.el('label', null, label); l.style.cssText = 'display:block;font-size:12.5px;margin-bottom:4px';
      var inp = App.el('input'); inp.type = 'text'; inp.value = val || ''; inp.placeholder = ph || '';
      inp.style.cssText = inputCss;
      inp.onchange = function () { onSet(inp.value.trim()); App.save(); };
      f.appendChild(l); f.appendChild(inp); parent.appendChild(f);
      return inp;
    }

    // 1. kaagaz
    var sPaper = sect('Kaagaz');
    selRow(sPaper, 'Paper', [['A4', 'A4'], ['Letter', 'Letter']], pg.paper || 'A4', function (v) { pg.paper = v; App.save(); });
    selRow(sPaper, 'Layout', [['portrait', 'Khada'], ['landscape', 'Aada']], pg.orientation || 'portrait', function (v) { pg.orientation = v; App.save(); });
    selRow(sPaper, 'Margin', [['narrow', 'Patla'], ['normal', 'Normal'], ['wide', 'Chauda']], pg.margin || 'normal', function (v) { pg.margin = v; App.save(); });

    // 2. scaling
    var sScale = sect('Scaling');
    var scInp = textRow(sScale, 'Scale % (khaali = page ki chaudai me fit)', (pg.scale ? String(pg.scale) : ''), 'jaise 85', function (v) {
      var n = parseFloat(v);
      pg.scale = (isFinite(n) && n >= 10 && n <= 400) ? Math.round(n) : null;
    });
    var fitRow = App.el('label');
    fitRow.style.cssText = 'display:flex;gap:8px;align-items:center;margin:8px 0;font-size:12.5px';
    var fitCb = App.el('input'); fitCb.type = 'checkbox'; fitCb.checked = (pg.fit !== false);
    fitCb.onchange = function () { pg.fit = fitCb.checked; App.save(); };
    fitRow.appendChild(fitCb); fitRow.appendChild(App.el('span', null, 'Ek page ki chaudai me fit karo (column kaate nahi jayenge)'));
    sScale.appendChild(fitRow);

    // 3. print titles
    var sTtl = sect('Har page par dohrane wali rows / columns');
    var ttl0 = sh.printTitles || {};
    var trInp = textRow(sTtl, 'Rows (jaise 1:2)', ttl0.rows, '1:2', function (v) { applyTitles(v, null); });
    var tcInp = textRow(sTtl, 'Columns (jaise A:B)', ttl0.cols, 'A:B', function (v) { applyTitles(null, v); });
    function applyTitles(rows, cols) {
      var rr = (rows == null ? trInp.value : rows) || '';
      var cc = (cols == null ? tcInp.value : cols) || '';
      rr = String(rr).trim().replace(/\$/g, '');
      cc = String(cc).trim().replace(/\$/g, '').toUpperCase();
      sh.printTitles = { rows: /^\d+(:\d+)?$/.test(rr) ? rr : '', cols: /^[A-Z]+(:[A-Z]+)?$/.test(cc) ? cc : '' };
      App.save();
    }

    // 4. print area
    var sArea = sect('Print area (kaun sa hissa print ho)');
    var paInfo = App.el('p', 'hint', 'Abhi: ' + (sh.printArea ? sh.printArea : 'poora data'));
    var paRow = App.el('div', 'chip-row'); paRow.style.marginTop = '6px';
    var bSet = App.el('button', 'chip', 'Chune hue cell print area banao');
    bSet.onclick = function () {
      var rg = App.range();
      sh.printArea = Engine.refStr(rg.c1, rg.r1) + ':' + Engine.refStr(rg.c2, rg.r2);
      paInfo.textContent = 'Abhi: ' + sh.printArea;
      App.save(); App.toast('Print area: ' + sh.printArea);
    };
    var bClr = App.el('button', 'chip', 'Print area hatayo');
    bClr.onclick = function () { sh.printArea = ''; paInfo.textContent = 'Abhi: poora data'; App.save(); App.toast('Print area hata diya'); };
    var bSel = App.el('button', 'chip', 'Sirf chune hue cell print karo');
    bSel.onclick = function () {
      var rg = App.range();
      var prev = sh.printArea;
      sh.printArea = Engine.refStr(rg.c1, rg.r1) + ':' + Engine.refStr(rg.c2, rg.r2);
      App.closeModal();
      setTimeout(function () { T.printSheet(); setTimeout(function () { sh.printArea = prev; App.save(); }, 1500); }, 200);
    };
    paRow.appendChild(bSet); paRow.appendChild(bClr); paRow.appendChild(bSel);
    sArea.appendChild(paRow); sArea.appendChild(paInfo);

    // 5. header / footer
    var sHF = sect('Header / Footer (har page par)');
    var hdrInp = textRow(sHF, 'Header (page ke upar)', sh.hdr, 'jaise: Dukaan ka hisaab', function (v) { sh.hdr = v; });
    var ftrInp = textRow(sHF, 'Footer (page ke neeche)', sh.ftr, 'jaise: Sheetzy se banaya', function (v) { sh.ftr = v; });

    // 6. page break
    var sBrk = sect('Page break (naya page yahan se)');
    var brkInfo = App.el('p', 'hint', 'Row break: ' + ((sh.rowBreaks || []).join(', ') || 'koi nahi') + ' | Column break: ' + ((sh.colBreaks || []).join(', ') || 'koi nahi'));
    var brkRow = App.el('div', 'chip-row'); brkRow.style.marginTop = '6px';
    var bRow = App.el('button', 'chip', 'Chuni row se pehle break');
    bRow.onclick = function () {
      var r = App.range().r1;
      sh.rowBreaks = sh.rowBreaks || [];
      if (sh.rowBreaks.indexOf(r) < 0) sh.rowBreaks.push(r);
      sh.rowBreaks.sort(function (a, b) { return a - b; });
      brkInfo.textContent = 'Row break: ' + sh.rowBreaks.join(', ') + ' | Column break: ' + ((sh.colBreaks || []).join(', ') || 'koi nahi');
      App.save(); App.rebuild(); App.toast('Row ' + r + ' se pehle naya page');
    };
    var bCol = App.el('button', 'chip', 'Chune column se pehle break');
    bCol.onclick = function () {
      var c = App.range().c1;
      sh.colBreaks = sh.colBreaks || [];
      if (sh.colBreaks.indexOf(c) < 0) sh.colBreaks.push(c);
      sh.colBreaks.sort(function (a, b) { return a - b; });
      brkInfo.textContent = 'Row break: ' + ((sh.rowBreaks || []).join(', ') || 'koi nahi') + ' | Column break: ' + sh.colBreaks.join(', ');
      App.save(); App.rebuild(); App.toast('Column ' + c + ' se pehle naya page');
    };
    var bBrkClr = App.el('button', 'chip', 'Saare break hatao');
    bBrkClr.onclick = function () {
      sh.rowBreaks = []; sh.colBreaks = [];
      brkInfo.textContent = 'Row break: koi nahi | Column break: koi nahi';
      App.save(); App.rebuild(); App.toast('Saare page break hata diye');
    };
    brkRow.appendChild(bRow); brkRow.appendChild(bCol); brkRow.appendChild(bBrkClr);
    sBrk.appendChild(brkRow); sBrk.appendChild(brkInfo);

    function applyAll() {
      var n = parseFloat(scInp.value);
      sh.page = {
        paper: pg.paper || 'A4', orientation: pg.orientation || 'portrait',
        fit: fitCb.checked, margin: pg.margin || 'normal',
        scale: (isFinite(n) && n >= 10 && n <= 400) ? Math.round(n) : null
      };
      applyTitles();
      sh.hdr = (hdrInp.value || '').trim();
      sh.ftr = (ftrInp.value || '').trim();
      sh.printFitWidth = fitCb.checked;
      App.save();
    }

    App.modal({
      title: 'Print / Page layout', body: wrap,
      buttons: [
        { label: 'Preview dekho', kind: 'ghost', onClick: function () { applyAll(); setTimeout(function () { T.printPreview(); }, 150); return false; } },
        { label: 'PDF banao', kind: 'ghost', onClick: function () { applyAll(); App.closeModal(); setTimeout(function () { T.printSheet(true); }, 150); return false; } },
        { label: 'Print karo', kind: 'primary', onClick: function () { applyAll(); App.closeModal(); setTimeout(function () { T.printSheet(); }, 150); return false; } },
        { label: 'Band karo', kind: 'ghost' }
      ]
    });
  };
  T.pageLayout = T.printLayout;
  T.pageSetup = T.printLayout;

  T.printOptions = function () {
    var sh = App.sheet();
    var wrap = App.el('div');
    wrap.appendChild(App.el('p', 'hint', 'Print ya PDF se pehle ye do cheezein chuno.'));
    function cbRow(id, label, val) {
      var l = App.el('label');
      l.style.cssText = 'display:flex;gap:8px;align-items:center;margin:8px 0;font-size:13.5px';
      var cb = App.el('input'); cb.type = 'checkbox'; cb.id = id; cb.checked = !!val;
      l.appendChild(cb); l.appendChild(App.el('span', null, label));
      wrap.appendChild(l);
      return cb;
    }
    var rep = cbRow('prRepeat', 'Pehli row har page par header ke roop me dohrano', sh.printRepeatHeader);
    var fit = cbRow('prFit', 'Ek page ki chaudai me fit karo (column kaate nahi jayenge)', sh.printFitWidth !== false);
    App.modal({
      title: 'Print / PDF', body: wrap,
      buttons: [
        {
          label: 'Print karo', kind: 'primary', onClick: function () {
            sh.printRepeatHeader = !!rep.checked;
            sh.printFitWidth = !!fit.checked;
            App.save();
            setTimeout(function () { T.printSheet(); }, 150);
            return false;
          }
        },
        { label: 'Band karo', kind: 'ghost' }
      ]
    });
  };

  T.chartPng = function (panel) {
    panel = panel || document.getElementById('chartPanel');
    if (!panel) return;
    var svg = panel.querySelector('#chartSvg svg');
    if (!svg) { App.toast('Pehle chart banao'); return; }
    var src = new XMLSerializer().serializeToString(svg);
    if (src.indexOf('xmlns=') < 0) src = src.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
    var img = new Image();
    var blob = new Blob([src], { type: 'image/svg+xml;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    img.onload = function () {
      var scale = 2;
      var cv = document.createElement('canvas');
      cv.width = (svg.viewBox.baseVal.width || 640) * scale;
      cv.height = (svg.viewBox.baseVal.height || 380) * scale;
      var ctx = cv.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, cv.width, cv.height);
      ctx.drawImage(img, 0, 0, cv.width, cv.height);
      URL.revokeObjectURL(url);
      var a = document.createElement('a');
      a.download = 'sheetzy-chart.png';
      a.href = cv.toDataURL('image/png');
      document.body.appendChild(a); a.click(); a.remove();
      App.toast('Chart PNG download ho gaya');
    };
    img.onerror = function () { URL.revokeObjectURL(url); App.toast('PNG nahi ban paya - chart dobara banao'); };
    img.src = url;
  };

  T.iconSetDialog = function () {
    var wrap = App.el('div');
    wrap.appendChild(App.el('p', 'hint', 'Chune hue numbers par teen icon (bada / beech / chhota) lagao - Excel ka icon set.'));
    var row = App.el('div', 'chip-row');
    [['tri', 'Teen kone (▲ ■ ▼)'], ['circle', 'Gol (●)'], ['arrow', 'Teer (▲ ▬ ▼)']].forEach(function (o) {
      var b = App.el('button', 'chip', o[1]);
      b.onclick = function () {
        var sh = App.sheet(), rg = App.range();
        sh.databars = sh.databars || [];
        sh.databars.push({ type: 'icons', shape: o[0], range: { r1: rg.r1, c1: rg.c1, r2: rg.r2, c2: rg.c2 } });
        App.save(); App.paintAll(); App.closeModal();
        App.toast('Icon set lag gaya');
      };
      row.appendChild(b);
    });
    wrap.appendChild(row);
    var clr = App.el('button', 'btn ghost', 'Saare icon hatao');
    clr.style.marginTop = '10px';
    clr.onclick = function () { App.sheet().databars = []; App.save(); App.paintAll(); App.closeModal(); App.toast('Icon/data bar hata diye'); };
    wrap.appendChild(clr);
    App.modal({ title: 'Icon set', body: wrap, buttons: [{ label: 'Band karo', kind: 'ghost' }] });
  };

  T.chartPrint = function (panel) {
    var svgEl = (panel || App.$('#chartPanel')).querySelector('#chartSvg svg');
    if (!svgEl) { App.toast('Chart nahi mila - pehle chart banao'); return; }
    var w = svgEl.getAttribute('width') || 560, h = svgEl.getAttribute('height') || 340;
    var html = '<!doctype html><html><head><title>Sheetzy chart</title><style>body{margin:12px;font-family:sans-serif}svg{max-width:100%;height:auto}</style></head><body>' + svgEl.outerHTML + '</body></html>';
    var fr = document.createElement('iframe');
    fr.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
    document.body.appendChild(fr);
    var d = fr.contentWindow.document;
    d.open(); d.write(html); d.close();
    setTimeout(function () {
      try { fr.contentWindow.focus(); fr.contentWindow.print(); } catch (e) { App.toast('Print nahi khula - browser ne roka'); }
      setTimeout(function () { fr.remove(); }, 2000);
    }, 300);
  };

  T.colorScaleDialog = function () {
    var sh = App.sheet(), rg = App.range();
    sh.databars = sh.databars || [];
    sh.databars.push({ type: 'scale', range: { r1: rg.r1, c1: rg.c1, r2: rg.r2, c2: rg.c2 } });
    App.save(); App.paintAll();
    App.toast('Colour scale lag gayi - chhota number halka, bada gehra');
  };

  T.quickAnalysis = function () {
    var rg = App.range(), sh = App.sheet();
    var wrap = App.el('div');
    wrap.appendChild(App.el('p', 'hint', 'Chune hue data par ek tap me kaam:'));
    var items = [
      ['Jod nikaalo (SUM)', function () { T.quickSum(); }],
      ['Chart banao', function () { T.chartDialog(); }],
      ['Rang rule (chhota-bada)', function () { T.cfDialog(); }],
      ['Filter lagao', function () { T.filterDialog(); }],
      ['Data bar', function () { T.dataBarDialog(); }],
      ['Colour scale', function () { T.colorScaleDialog(); }],
      ['Icon set', function () { T.iconSetDialog(); }],
      ['Group ke jod (subtotal)', function () { T.subtotalInsert(); }],
      ['Duplicate hatao', function () { T.removeDuplicates(); }],
      ['Pivot table', function () { T.pivotDialog(); }]
    ];
    var row = App.el('div', 'chip-row');
    items.forEach(function (it) {
      var b = App.el('button', 'chip', it[0]);
      b.onclick = function () { App.closeModal(); setTimeout(it[1], 100); };
      row.appendChild(b);
    });
    wrap.appendChild(row);
    App.modal({ title: 'Quick analysis - ' + Engine.refStr(rg.c1, rg.r1) + ':' + Engine.refStr(rg.c2, rg.r2), body: wrap, buttons: [{ label: 'Band karo', kind: 'ghost' }] });
  };

  T.dataBarDialog = function () {
    var wrap = App.el('div');
    wrap.appendChild(App.el('p', 'hint', 'Chune hue numbers ke aage unki value ke hisaab se rang ki patti (data bar) lagao - bada number badi patti.'));
    var row = App.el('div', 'chip-row');
    [['#12433d', 'Hara'], ['#0b63c5', 'Neela'], ['#d9534f', 'Laal'], ['#e0a800', 'Peela']].forEach(function (col) {
      var b = App.el('button', 'chip');
      b.innerHTML = '<i style="display:inline-block;width:12px;height:12px;border-radius:3px;background:' + col[0] + ';margin-right:6px;vertical-align:-1px"></i>' + col[1];
      b.onclick = function () {
        var sh = App.sheet(), rg = App.range();
        sh.databars = sh.databars || [];
        sh.databars.push({ range: { r1: rg.r1, c1: rg.c1, r2: rg.r2, c2: rg.c2 }, color: col[0] + '59' });
        App.save(); App.paintAll(); App.closeModal();
        App.toast('Data bar lag gayi (' + col[1] + ')');
      };
      row.appendChild(b);
    });
    wrap.appendChild(row);
    var off = App.el('button', 'btn ghost', 'Saari data bar hatao');
    off.style.marginTop = '10px';
    off.onclick = function () { App.sheet().databars = []; App.save(); App.paintAll(); App.closeModal(); App.toast('Data bar hata di'); };
    wrap.appendChild(off);
    App.modal({ title: 'Data bar (value ke hisaab se patti)', body: wrap, buttons: [{ label: 'Band karo', kind: 'ghost' }] });
  };

  T.printPreview = function () {
    var sh = App.sheet();
    var used = T.usedRange ? T.usedRange() : { r1: 1, c1: 1, r2: 20, c2: 8 };
    var r1 = 1, c1 = 1, r2 = used.r2, c2 = used.c2;
    if (sh.printArea) {
      var pa = String(sh.printArea).replace(/\$/g, '').split(':');
      var a1 = Engine.parseRef(pa[0]), a2 = pa[1] ? Engine.parseRef(pa[1]) : a1;
      if (a1) { r1 = Math.min(a1.r, a2.r); c1 = Math.min(a1.c, a2.c); r2 = Math.max(a1.r, a2.r); c2 = Math.max(a1.c, a2.c); }
    }
    var rowsPerPage = 42, colsPerPage = 8;
    var pagesDown = Math.max(1, Math.ceil((r2 - r1 + 1) / rowsPerPage));
    var pagesWide = Math.max(1, Math.ceil((c2 - c1 + 1) / colsPerPage));
    var wrap = App.el('div');
    wrap.appendChild(App.el('p', 'hint', 'Print preview: ' + pagesWide + ' x ' + pagesDown + ' = ' + (pagesWide * pagesDown) + ' page (' + (((sh.page||{}).paper)||'A4') + ' ' +
      ((sh.page && sh.page.orientation === 'landscape') ? 'aada' : 'khada') + '). Bindu wali line par page tootega.'));
    if (sh.hdr) {
      var pvH = App.el('div', null, String(sh.hdr));
      pvH.style.cssText = 'font-size:12px;font-weight:700;color:#12181f;padding:6px 8px;border-bottom:1px solid #cfdedb;background:#f6fbfa';
      wrap.appendChild(pvH);
    }
    var box = App.el('div');
    box.style.cssText = 'max-height:420px;overflow:auto;border:1px solid #d7e3e0;border-radius:10px';
    var tbl = document.createElement('table');
    tbl.style.cssText = 'border-collapse:collapse;font-size:11px;width:100%';
    var maxRow = Math.min(r2, r1 + 300);
    for (var r = r1; r <= maxRow; r++) {
      if (r > r1 && (r - r1) % rowsPerPage === 0) {
        var brk = document.createElement('tr');
        var btd = document.createElement('td');
        btd.colSpan = (c2 - c1 + 2);
        btd.style.cssText = 'border-top:2px dashed #d9534f;color:#d9534f;font-size:10px;padding:2px 6px';
        btd.textContent = 'page break (page ' + ((r - r1) / rowsPerPage + 1) + ')';
        brk.appendChild(btd); tbl.appendChild(brk);
      }
      var tr = document.createElement('tr');
      var th = document.createElement('th');
      th.textContent = r;
      th.style.cssText = 'background:#eef4f3;border:1px solid #cfdedb;padding:2px 5px;font-size:10px;width:34px';
      tr.appendChild(th);
      for (var c = c1; c <= c2; c++) {
        var td = document.createElement('td');
        td.textContent = App.displayText(r, c);
        td.style.cssText = 'border:1px solid #dfe9e7;padding:2px 6px;white-space:pre';
        tr.appendChild(td);
      }
      tbl.appendChild(tr);
    }
    box.appendChild(tbl);
    wrap.appendChild(box);
    if (sh.ftr) {
      var pvF = App.el('div', null, String(sh.ftr));
      pvF.style.cssText = 'font-size:11px;color:#44505c;padding:6px 8px;border-top:1px solid #cfdedb;background:#f6fbfa';
      wrap.appendChild(pvF);
    }
    if (r2 > maxRow) wrap.appendChild(App.el('p', 'hint', 'Preview me pehli ' + (maxRow - r1 + 1) + ' row dikh rahi hain (print me sab jayengi).'));
    App.modal({ title: 'Print preview / page break', body: wrap, buttons: [
      { label: 'Print karo', kind: 'primary', onClick: function () { App.closeModal(); setTimeout(function () { T.printSheet(); }, 200); return false; } },
      { label: 'Band karo', kind: 'ghost' }
    ] });
  };

  T.printSheet = function (asPdf) {
    if (App.editing) App.commitEdit();
    var __cap = (App._printCapture === true);   // v1.148.0: multi-sheet print ke liye sirf DOM banao
    var sh = App.sheet();
    var pg = (sh && sh.page) || { orientation: 'portrait', fit: true };
    var repeat = !!sh.printRepeatHeader;
    var fitWidth = sh.printFitWidth !== false;

    // print-only table: header row repeat + fit to width
    var old = document.getElementById('printSheet');
    if (old) old.remove();
    var wrap = document.createElement('div');
    wrap.id = 'printSheet';
    var used = T.usedRange ? T.usedRange() : { r1: 1, c1: 1, r2: Math.min(sh.rows, 40), c2: Math.min(sh.cols, 10) };
    var r1 = 1, c1 = 1, r2 = used.r2, c2 = used.c2;
    if (sh.printArea) {
      var pa = String(sh.printArea).replace(/\$/g, '').split(':');
      var pa1 = Engine.parseRef(pa[0]), pa2 = pa[1] ? Engine.parseRef(pa[1]) : pa1;
      if (pa1) {
        r1 = Math.min(pa1.r, pa2.r); c1 = Math.min(pa1.c, pa2.c);
        r2 = Math.max(pa1.r, pa2.r); c2 = Math.max(pa1.c, pa2.c);
      }
    }

    // v1.121.3: print titles + column break - har column band ki apni table
    var ttl = sh.printTitles || {};
    var tR1 = 0, tR2 = 0, tC1 = 0, tC2 = 0;
    if (ttl.rows) {
      var trp = String(ttl.rows).split(':');
      tR1 = parseInt(trp[0], 10) || 0; tR2 = parseInt(trp[1] || trp[0], 10) || tR1;
      if (tR1 < 1) { tR1 = 0; tR2 = 0; }
    }
    if (ttl.cols) {
      var tcp = String(ttl.cols).toUpperCase().split(':');
      var pc1 = Engine.parseRef(tcp[0] + '1'), pc2 = Engine.parseRef((tcp[1] || tcp[0]) + '1');
      if (pc1 && pc2) { tC1 = Math.min(pc1.c, pc2.c); tC2 = Math.max(pc1.c, pc2.c); }
    }
    if (!tR1 && repeat) { tR1 = 1; tR2 = 1; }

    // title columns data me dobara nahi aate (pehle A:A do baar chhapta tha)
    var dataC1 = tC2 ? Math.max(c1, tC2 + 1) : c1;
    var bands = [];
    var curStart = dataC1;
    (sh.colBreaks || []).slice().sort(function (a, b) { return a - b; }).forEach(function (cb) {
      if (cb > curStart && cb <= c2) { bands.push([curStart, cb - 1]); curStart = cb; }
    });
    if (curStart <= c2) bands.push([curStart, c2]);
    if (!bands.length) bands.push([dataC1, c2]);

    var tables = [];
    bands.forEach(function (band, bi) {
      var tbl = document.createElement('table');
      tbl.style.borderCollapse = 'collapse';
      tbl.style.fontSize = '11px';
      if (bi > 0) { tbl.style.pageBreakBefore = 'always'; tbl.style.breakBefore = 'page'; }
      if (tR1) {
        var thead = document.createElement('thead');
        for (var thR = tR1; thR <= tR2; thR++) {
          var trh = document.createElement('tr');
          for (var tch = tC1; tch && tch <= tC2; tch++) {
            var thc = document.createElement('th');
            thc.textContent = App.displayText(thR, tch);
            thc.style.border = '1px solid #999'; thc.style.padding = '3px 6px'; thc.style.background = '#eee';
            trh.appendChild(thc);
          }
          for (var hc = band[0]; hc <= band[1]; hc++) {
            var th = document.createElement('th');
            th.textContent = App.displayText(thR, hc);
            th.style.border = '1px solid #999';
            th.style.padding = '3px 6px';
            th.style.background = '#eee';
            trh.appendChild(th);
          }
          thead.appendChild(trh);
        }
        tbl.appendChild(thead);
      }
      var tbody = document.createElement('tbody');
      var brkRows = {};
      (sh.rowBreaks || []).forEach(function (br) { brkRows[br - 1] = 1; });
      for (var r = (tR2 ? tR2 + 1 : 1); r <= r2; r++) {
        var tr = document.createElement('tr');
        if (brkRows[r]) tr.style.pageBreakAfter = 'always';
        for (var tc = tC1; tc && tc <= tC2; tc++) {
          var tdc = document.createElement('td');
          tdc.textContent = App.displayText(r, tc);
          tdc.style.border = '1px solid #bbb'; tdc.style.padding = '2px 6px'; tdc.style.fontWeight = '700';
          tr.appendChild(tdc);
        }
        for (var c = band[0]; c <= band[1]; c++) {
          var td = document.createElement('td');
          td.textContent = App.displayText(r, c);
          td.style.border = '1px solid #bbb';
          td.style.padding = '2px 6px';
          var st = (App.getCell(r, c) || {}).style || {};
          if (st.b) td.style.fontWeight = '700';
          if (st.al) td.style.textAlign = st.al;
          tr.appendChild(td);
        }
        tbody.appendChild(tr);
      }
      tbl.appendChild(tbody);
      wrap.appendChild(tbl);
      tables.push(tbl);
    });

    // v1.121.6: header/footer ko frame table ke thead/tfoot me rakha - Chrome unhe
    // har page par dohraya karta hai, isliye kisi page par overlap/clip nahi hota
    var frame = document.createElement('table');
    frame.id = 'printSheet';
    frame.style.cssText = 'width:100%;border-collapse:collapse';
    if (sh.hdr) {
      var fh = document.createElement('thead');
      var fhr = document.createElement('tr');
      var fhc = document.createElement('td');
      fhc.textContent = String(sh.hdr);
      fhc.style.cssText = 'font-size:12px;font-weight:700;border-bottom:1px solid #999;padding:0 0 2mm';
      fhr.appendChild(fhc); fh.appendChild(fhr); frame.appendChild(fh);
    }
    if (sh.ftr) {
      var ff = document.createElement('tfoot');
      var ffr = document.createElement('tr');
      var ffc = document.createElement('td');
      ffc.textContent = String(sh.ftr);
      ffc.style.cssText = 'font-size:11px;color:#555;border-top:1px solid #999;padding:1.5mm 0 0';
      ffr.appendChild(ffc); ff.appendChild(ffr); frame.appendChild(ff);
    }
    var fb = document.createElement('tbody');
    var fbr = document.createElement('tr');
    var fbc = document.createElement('td');
    fbc.style.cssText = 'padding:0';
    fbc.appendChild(wrap);
    fbr.appendChild(fbc); fb.appendChild(fbr); frame.appendChild(fb);
    document.body.appendChild(frame);

    var styleId = 'sheetzyPageStyle';
    var oldStyle = document.getElementById(styleId);
    if (oldStyle) oldStyle.remove();
    var st2 = document.createElement('style');
    st2.id = styleId;
    // v1.120.0: mm pehle (pehle ye baad me define hota tha, isliye fit-to-width ka scale NaN ho jata tha)
    var mm = pg.margin === 'narrow' ? 5 : (pg.margin === 'wide' ? 18 : 10);
    var scale = 1;
    if (pg.scale && pg.scale >= 10 && pg.scale <= 400) {
      scale = pg.scale / 100;              // user ka manual scaling %
    } else if (fitWidth) {
      var baseW = (pg.paper === 'Letter') ? 216 : 210;
      var avail = (pg.orientation === 'landscape' ? (baseW === 210 ? 297 : 279) : baseW) - (mm * 2);
      var tblW = tables.length ? (tables[0].getBoundingClientRect().width || 600) : 600;
      scale = Math.min(1, (avail * 3.78) / tblW);
      if (!isFinite(scale) || scale <= 0) scale = 1;
    }
    var paperCss = (pg.paper === 'Letter' ? 'Letter' : 'A4') + ' ' + (pg.orientation === 'landscape' ? 'landscape' : 'portrait');
    st2.textContent = '@page { size: ' + paperCss + '; margin: ' + mm + 'mm; }' +
      '@media print {' +
      ' body > *:not(#printSheet) { display: none !important; }' +
      ' #printSheet { display: block !important; }' +
      ' #printSheet table { width: 100%; zoom: ' + scale.toFixed(2) + '; }' +
      ' #printSheet thead { display: table-header-group; }' +
      ' #printSheet tr { page-break-inside: avoid; }' +
      ' #printSheet > thead { display: table-header-group; }' +
      ' #printSheet > tfoot { display: table-footer-group; }' +
      ' #printSheet > tbody > tr > td { padding: 0; }' +
      ' }';
    document.head.appendChild(st2);
    // v1.121.4: zoom layout hi chhota karta hai, isliye scale ke baad page bhara rehta hai
    // (pehle transform se sirf dikhawa chhota hota tha aur pagination unscaled rehti thi)

    App.save(true);
    if (asPdf) { App.toast('PDF: print window me Destination = "Save as PDF" chuno', 3600); }
    else App.toast('Print: ' + (tR1 ? 'title row har page par, ' : '') + (tC1 ? 'title column har page par, ' : '') + (pg.scale ? (pg.scale + '% scaling') : (fitWidth ? 'page me fit' : 'asal size')) + ' - "Save as PDF" bhi chalega', 2800);
    if (__cap) {
      var stCap = document.getElementById(styleId);
      if (stCap) stCap.remove();
      if (frame && frame.parentNode) frame.parentNode.removeChild(frame);
      return frame;
    }
    setTimeout(function () {
      window.print();
      setTimeout(function () {
        var w2 = document.getElementById('printSheet');
        if (w2) w2.remove();
        var st3 = document.getElementById(styleId);
        if (st3) st3.remove();
      }, 800);
    }, 400);
  };

  // ===== v1.148.0: kai sheet ek saath print (har sheet nayi page par) =====
  T.printMultiSheets = function () {
    var wrap = App.el('div');
    wrap.appendChild(App.el('p', 'hint', 'Kaun si sheets print karni hain? Har sheet nayi page par aayegi.'));
    var boxes = [];
    (App.book.order || []).forEach(function (nm) {
      var lab = App.el('label');
      lab.style.cssText = 'display:flex;gap:8px;align-items:center;margin:5px 0;font-size:13.5px';
      var cb = App.el('input'); cb.type = 'checkbox';
      cb.checked = (nm === App.book.activeSheet);
      boxes.push({ nm: nm, cb: cb });
      lab.appendChild(cb); lab.appendChild(App.el('span', null, nm));
      wrap.appendChild(lab);
    });
    var b = App.el('button', 'btn primary', 'Print karo');
    b.onclick = function () {
      var names = boxes.filter(function (x) { return x.cb.checked; }).map(function (x) { return x.nm; });
      if (!names.length) { App.toast('Kam se kam ek sheet chuno', 2800); return; }
      App.closeModal();
      T.printSheetsNow(names);
    };
    wrap.appendChild(b);
    App.modal({ title: 'Kai sheet print', body: wrap, buttons: [{ label: 'Band karo', kind: 'ghost' }] });
  };
  T.printSheetsNow = function (names) {
    var prev = App.book.activeSheet;
    var frames = [];
    names.forEach(function (nm) {
      if (!App.book.sheets[nm]) return;
      App.book.activeSheet = nm;
      try { App.recalc(); } catch (e) { }
      App._printCapture = true;
      var fr = T.printSheet(true);
      App._printCapture = false;
      if (fr) frames.push({ nm: nm, el: fr });
    });
    App.book.activeSheet = prev;
    try { App.recalc(); App.buildGrid(); } catch (e) { }
    if (!frames.length) { App.toast('Print karne ke liye kuch nahi mila', 2800); return; }
    var oldFrame = document.getElementById('printSheet');
    if (oldFrame) oldFrame.remove();
    var combined = document.createElement('div');
    combined.id = 'printSheet';
    frames.forEach(function (f, i) {
      var head = document.createElement('div');
      head.textContent = f.nm;
      head.style.cssText = 'font:600 13px system-ui,sans-serif;padding:4px 0 6px' + (i > 0 ? ';page-break-before:always' : '');
      combined.appendChild(head);
      while (f.el.firstChild) combined.appendChild(f.el.firstChild);
    });
    document.body.appendChild(combined);
    var st = document.createElement('style');
    st.id = 'sheetzyMultiPrintStyle';
    st.textContent = '@page { size: A4 portrait; margin: 10mm; }' +
      '@media print { body > *:not(#printSheet) { display: none !important; }' +
      ' #printSheet { display: block !important; } #printSheet table { width: 100%; }' +
      ' #printSheet thead { display: table-header-group; } #printSheet tr { page-break-inside: avoid; } }';
    document.head.appendChild(st);
    App.toast(frames.length + ' sheet print ke liye taiyar', 2600);
    setTimeout(function () {
      window.print();
      setTimeout(function () {
        var w2 = document.getElementById('printSheet');
        if (w2) w2.remove();
        var st2 = document.getElementById('sheetzyMultiPrintStyle');
        if (st2) st2.remove();
      }, 800);
    }, 400);
  };


  // ---------------- v1.122.0: sheet me photo / logo ----------------
  var IMG_MAX_W = 900;

  function imgList() {
    var sh = App.sheet();
    if (!sh) return [];
    if (!sh.images) sh.images = [];
    return sh.images;
  }

  function imgLayer() {
    var sc = document.getElementById('scroller');
    if (!sc) return null;
    var lay = document.getElementById('imgLayer');
    if (!lay) {
      lay = document.createElement('div');
      lay.id = 'imgLayer';
      lay.style.cssText = 'position:absolute;left:0;top:0;width:0;height:0;z-index:3;pointer-events:none';
      sc.appendChild(lay);
    }
    return lay;
  }

  function imgPlace() {
    var sc = document.getElementById('scroller'), grid = document.getElementById('grid');
    var lay = imgLayer();
    if (!sc || !grid || !lay) return;
    if (!lay._hook) { lay._hook = 1; sc.addEventListener('scroll', function () { imgPlace(); }, { passive: true }); }
    var sh = App.sheet();
    var list = (sh && sh.images) || [];
    var have = {};
    list.forEach(function (im) {
      var el = document.getElementById('imgEl_' + im.id);
      if (!el) {
        el = document.createElement('img');
        el.id = 'imgEl_' + im.id;
        el.src = im.src;
        el.style.cssText = 'position:absolute;border:1px solid #0f766e;border-radius:4px;background:#fff;box-shadow:0 2px 6px rgba(0,0,0,.18);pointer-events:auto;cursor:pointer';
        el.title = 'Photo - chhedo to size / hatao';
        el.onclick = function (ev) { ev.stopPropagation(); T.imageMenu(im.id); };
        lay.appendChild(el);
      }
      have[im.id] = 1;
      var td = App.cellTd(im.r, im.c);
      var gRect = grid.getBoundingClientRect();
      var sRect = sc.getBoundingClientRect();
      var left = 0, top = 0;
      if (td) {
        var cRect = td.getBoundingClientRect();
        left = cRect.left - gRect.left;
        top = cRect.top - gRect.top;
      }
      el.style.left = Math.round(left + 2) + 'px';
      el.style.top = Math.round(top + 2) + 'px';
      el.style.width = (im.w || 240) + 'px';
      el.style.height = (im.h || 160) + 'px';
    });
    Array.prototype.slice.call(lay.children).forEach(function (el) {
      var id = el.id.replace('imgEl_', '');
      if (!have[id]) el.remove();
    });
  }
  T.renderImages = imgPlace;
  // v1.122.4: har grid rebuild (nayi sheet, sheet copy, delete) par photos dobara draw
  (function hookBuildGrid() {
    if (!App.buildGrid || App.buildGrid.__imgHooked) return;
    var orig = App.buildGrid;
    var wrapped = function () {
      var out = orig.apply(this, arguments);
      try { imgPlace(); } catch (e) { }
      return out;
    };
    wrapped.__imgHooked = 1;
    App.buildGrid = wrapped;
  })();

  // v1.122.3: row/column insert-delete par photo ka anchor bhi khiske (Excel jaisa)
  T.shiftImages = function (sh, isRow, at, n, isDelete) {
    if (!sh || !sh.images || !sh.images.length) return;
    var out = [];
    sh.images.forEach(function (im) {
      var v = isRow ? im.r : im.c;
      if (isDelete) {
        if (v >= at && v <= at + n - 1) return;      // jis row/col par photo thi wo hi delete
        if (v > at + n - 1) v = v - n;
      } else {
        if (v >= at) v = v + n;
      }
      if (isRow) im.r = v; else im.c = v;
      out.push(im);
    });
    sh.images = out;
  };
  // v1.122.1: page khulte hi (book load hone ke baad) photos dobara banao
  (function imgBoot() {
    var tries = 0;
    var t = setInterval(function () {
      tries++;
      if (window.App && App.book && document.getElementById('grid')) {
        try { imgPlace(); } catch (e) { }
        clearInterval(t);
      }
      if (tries > 60) clearInterval(t);
    }, 250);
    window.addEventListener('resize', function () { try { imgPlace(); } catch (e) { } });
    document.addEventListener('scroll', function () { try { imgPlace(); } catch (e) { } }, true);
  })();

  T.insertImage = function () {
    var inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = 'image/*';
    inp.style.display = 'none';
    document.body.appendChild(inp);
    inp.onchange = function () {
      var f = inp.files && inp.files[0];
      if (!f) { inp.remove(); return; }
      var fr = new FileReader();
      fr.onload = function () {
        var raw = String(fr.result || '');
        var img = new Image();
        img.onload = function () {
          var w = img.width, h = img.height;
          var src = raw;
          if (w > IMG_MAX_W) {
            var cv = document.createElement('canvas');
            var k = IMG_MAX_W / w;
            cv.width = IMG_MAX_W; cv.height = Math.round(h * k);
            cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
            try { src = cv.toDataURL('image/jpeg', 0.85); } catch (e) { src = raw; }
            w = cv.width; h = cv.height;
          }
          var sh = App.sheet();
          var rg = App.range();
          var maxW = 240, maxH = 160;
          var kk = Math.min(maxW / w, maxH / h, 1);
          var ww = Math.max(60, Math.round(w * kk)), hh = Math.max(40, Math.round(h * kk));
          App.pushUndo();
          imgList().push({ id: 'i' + Date.now() + Math.floor(Math.random() * 1000), r: rg.r1, c: rg.c1, w: ww, h: hh, src: src, name: f.name || '' });
          App.save();
          imgPlace();
          App.toast('Photo lag gayi - us par tap karke size badlo ya hatao', 3000);
        };
        img.onerror = function () { App.toast('Ye file photo nahi lagti'); };
        img.src = raw;
      };
      fr.readAsDataURL(f);
      inp.remove();
    };
    inp.click();
  };

  T.imageMenu = function (id) {
    var list = imgList();
    var im = null;
    list.forEach(function (x) { if (x.id === id) im = x; });
    if (!im) return;
    var wrap = App.el('div');
    wrap.appendChild(App.el('p', 'hint', 'Photo: ' + (im.name || 'chhavi') + ' - cell ' + Engine.refStr(im.c, im.r) + ' par lagi hai.'));
    wrap.appendChild(App.el('p', 'hint', 'Photo Excel (.xlsx) ke saath export aur import dono me jaati hai. Size ya jagah badalne par undo (peeche) se wapas ho jayegi.'));
    function sizeBtn(label, w, h) {
      var b = App.el('button', 'chip', label);
      b.style.marginRight = '6px';
      b.onclick = function () { App.pushUndo(); im.w = w; im.h = h; App.save(); imgPlace(); App.closeModal(); App.toast('Size: ' + label); };
      return b;
    }
    var row = App.el('div', 'chip-row');
    row.appendChild(sizeBtn('Chhoti', 140, 95));
    row.appendChild(sizeBtn('Madhyam', 240, 160));
    row.appendChild(sizeBtn('Badi', 360, 240));
    wrap.appendChild(row);
    var row2 = App.el('div', 'chip-row');
    row2.style.marginTop = '10px';
    var bMove = App.el('button', 'chip', 'Yahan le aao (chuna cell)');
    bMove.onclick = function () {
      App.pushUndo();
      var rg = App.range();
      im.r = rg.r1; im.c = rg.c1;
      App.save(); imgPlace(); App.closeModal(); App.toast('Photo ' + Engine.refStr(im.c, im.r) + ' par le aaya');
    };
    var bDel = App.el('button', 'chip', 'Hatao');
    bDel.onclick = function () {
      App.pushUndo();
      var sh = App.sheet();
      sh.images = list.filter(function (x) { return x.id !== id; });
      App.save(); imgPlace(); App.closeModal(); App.toast('Photo hata di');
    };
    row2.appendChild(bMove); row2.appendChild(bDel);
    wrap.appendChild(row2);
    App.modal({ title: 'Photo', body: wrap, buttons: [{ label: 'Band karo', kind: 'ghost' }] });
  };

  // ---------------- charts ----------------
  var PALETTE = ['#0f766e', '#f59e0b', '#2563eb', '#db2777', '#16a34a', '#7c3aed', '#dc2626', '#0891b2'];

  function chartData(rgIn) {
    var rg = rgIn || App.range();
    var r1 = rg.r1, r2 = rg.r2, c1 = rg.c1, c2 = rg.c2;
    if (r1 === r2 && c1 === c2) {
      // single cell -> use whole used range
      var u = T.usedRange();
      r1 = u.r1; r2 = u.r2; c1 = u.c1; c2 = u.c2;
    }
    var matrix = [];
    for (var r = r1; r <= r2; r++) {
      var row = [];
      for (var c = c1; c <= c2; c++) {
        var res = App.valueOf(r, c);
        row.push(res.kind === 'number' ? res.v : App.displayText(r, c));
      }
      matrix.push(row);
    }
    if (!matrix.length) return null;
    var firstColText = matrix.every(function (row) { return typeof row[0] !== 'number'; });
    var hasHeader = matrix.length > 1 && matrix[0].some(function (v, i) { return i > 0 && typeof v !== 'number' && v !== ''; });
    var labels = [], series = [], names = [];
    var startRow = 0;
    if (hasHeader) { startRow = 1; }
    if (firstColText) {
      var colStart = 1;
      for (var c2i = colStart; c2i < matrix[0].length; c2i++) {
        names.push(hasHeader && matrix[0][c2i] !== '' ? String(matrix[0][c2i]) : 'Series ' + (c2i - colStart + 1));
        series.push([]);
      }
      for (var ri = startRow; ri < matrix.length; ri++) {
        labels.push(String(matrix[ri][0] || ('Row ' + (r1 + ri))));
        for (var ci = 1; ci < matrix[ri].length; ci++) {
          var v = matrix[ri][ci];
          series[ci - 1].push(typeof v === 'number' ? v : 0);
        }
      }
    } else {
      for (var ci2 = 0; ci2 < matrix[0].length; ci2++) {
        names.push('Column ' + Engine.numToCol(c1 + ci2));
        series.push([]);
      }
      for (var ri2 = 0; ri2 < matrix.length; ri2++) {
        labels.push('Row ' + (r1 + ri2));
        for (var ci3 = 0; ci3 < matrix[ri2].length; ci3++) {
          var v2 = matrix[ri2][ci3];
          series[ci3].push(typeof v2 === 'number' ? v2 : 0);
        }
      }
    }
    if (!labels.length) return null;
    // v1.120.1: hasHeader bahar bhi bhejo - export isi se naam/data row tay kare
    return { labels: labels, series: series, names: names, hasHeader: !!hasHeader };
  }

  T.chartDialog = function () {
    var newRange = App.range();
    App.chartNewRange = newRange;
    var data = chartData(newRange);
    if (!data) { App.toast('Chart ke liye pehle data likho'); return; }
    var opts = App.sheet().chartOpts || {};
    var wrap = App.el('div');
    wrap.appendChild(App.el('p', 'hint',
      'Chart ' + data.labels.length + ' row aur ' + data.series.length + ' column se banega.'));
    var row = App.el('div', 'chip-row');
    [['bar', 'Bar (khada)', 'chart'], ['line', 'Line', 'line'], ['pie', 'Pie (gol)', 'pie'],
     ['hist', 'Histogram (bins)', 'chart'], ['waterfall', 'Waterfall (chadhta-girta)', 'chart'], ['funnel', 'Funnel (ghatta hua)', 'pie'],
     ['combo', 'Combo (bar+line)', 'chart'], ['scatter', 'Scatter (bindu)', 'chart'],
     ['area', 'Area (bharav)', 'line'], ['doughnut', 'Doughnut (gol chhed)', 'pie'],
     ['hbar', 'Bar (padha)', 'chart']].forEach(function (p) {
      var b = App.el('button', 'chip');
      b.innerHTML = ICON(p[2], 16) + ' ' + p[1];
      b.onclick = function () {
        var o = {
          title: (wrap.querySelector('#chTitle') || {}).value || '',
          xTitle: (wrap.querySelector('#chX') || {}).value || '',
          yTitle: (wrap.querySelector('#chY') || {}).value || '',
          labels: !!(wrap.querySelector('#chLabels') || {}).checked,
          trend: !!(wrap.querySelector('#chTrend') || {}).checked,
          yMin: (function () { var v = (wrap.querySelector('#chYMin') || {}).value; return (v === '' || v == null) ? null : Number(v); })(),
          yMax: (function () { var v = (wrap.querySelector('#chYMax') || {}).value; return (v === '' || v == null) ? null : Number(v); })(),
          legend: (wrap.querySelector('#chLegend') || {}).value || 'bottom',
          secAxis: (function () { var cb2 = wrap.querySelector('#chSec'); return cb2 ? !!cb2.checked : true; })(),
          y2Title: (wrap.querySelector('#chY2') || {}).value || '',
          colors: Array.prototype.slice.call(wrap.querySelectorAll('.chCol')).map(function (x) { return x.value; }),
          w: opts.w || 560, h: opts.h || 340, left: opts.left, top: opts.top,
          pal: curPal, rg: newRange
        };
        App.closeModal();
        showChart(p[0], data, o);
      };
      row.appendChild(b);
    });
    wrap.appendChild(row);
    // #233: chart ke rang chuno
    wrap.appendChild(App.el('p', 'hint', 'Rang (colour):'));
    var palRow = App.el('div', 'chip-row');
    var curPal = opts.pal || 'teal';
    [['teal', 'Hara'], ['bright', 'Chamakdar'], ['muted', 'Halka'], ['warm', 'Garam']].forEach(function (pl) {
      var b2 = App.el('button', 'chip', pl[1]);
      if (curPal === pl[0]) b2.classList.add('on');
      b2.onclick = function () {
        curPal = pl[0];
        App.sheet().chartOpts = App.sheet().chartOpts || {};
        App.sheet().chartOpts.pal = pl[0];
        Array.from(palRow.children).forEach(function (x) { x.classList.remove('on'); });
        b2.classList.add('on');
      };
      palRow.appendChild(b2);
    });
    wrap.appendChild(palRow);
    var trRow = App.el('label');
    trRow.style.cssText = 'display:flex;gap:8px;align-items:center;margin:8px 0;font-size:13.5px';
    var trCb = App.el('input'); trCb.type = 'checkbox'; trCb.id = 'chTrend'; trCb.checked = !!opts.trend;
    trRow.appendChild(trCb); trRow.appendChild(App.el('span', null, 'Trend line dikhao (seedhi line)'));
    wrap.appendChild(trRow);
    // v1.134.0: combo me line ko dayen (doosri) axis par le jao
    var secRow = App.el('label');
    secRow.style.cssText = 'display:flex;gap:8px;align-items:center;margin:8px 0;font-size:13.5px';
    var secCb = App.el('input'); secCb.type = 'checkbox'; secCb.id = 'chSec'; secCb.checked = opts.secAxis !== false;
    secRow.appendChild(secCb); secRow.appendChild(App.el('span', null, 'Combo me line ko dayen (doosri) axis par dikhao'));
    wrap.appendChild(secRow);
    function field(id, label, val) {
      var f = App.el('div', 'field');
      f.appendChild(App.el('label', null, label));
      var inp = App.el('input');
      inp.type = 'text';
      inp.id = id;
      inp.value = val || '';
      inp.style.cssText = 'width:100%;padding:8px;border:1px solid #d7e3e0;border-radius:9px;font-size:13.5px';
      f.appendChild(inp);
      wrap.appendChild(f);
      return inp;
    }
    field('chTitle', 'Chart ka title', opts.title);
    field('chX', 'X axis ka naam (neeche)', opts.xTitle);
    field('chY', 'Y axis ka naam (khade)', opts.yTitle);
    field('chY2', 'Doosri axis ka naam (combo, dayen)', opts.y2Title);
    // v1.96.0: axis scale + legend + series colour
    var scaleRow = App.el('div');
    scaleRow.style.cssText = 'display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:6px 0 10px';
    scaleRow.appendChild(App.el('span', null, 'Y axis:'));
    var yMinI = App.el('input'); yMinI.type = 'number'; yMinI.id = 'chYMin'; yMinI.placeholder = 'min (auto)';
    var yMaxI = App.el('input'); yMaxI.type = 'number'; yMaxI.id = 'chYMax'; yMaxI.placeholder = 'max (auto)';
    [yMinI, yMaxI].forEach(function (x) { x.style.cssText = 'width:110px;padding:7px;border:1px solid #d7e3e0;border-radius:9px;font-size:13px'; });
    if (opts.yMin != null) yMinI.value = String(opts.yMin);
    if (opts.yMax != null) yMaxI.value = String(opts.yMax);
    scaleRow.appendChild(yMinI);
    scaleRow.appendChild(App.el('span', null, 'se'));
    scaleRow.appendChild(yMaxI);
    scaleRow.appendChild(App.el('span', null, 'tak'));
    wrap.appendChild(scaleRow);
    var lgField = App.el('div', 'field');
    lgField.appendChild(App.el('label', null, 'Legend (naam wali patti) kahan?'));
    var lgSel = App.el('select'); lgSel.id = 'chLegend';
    [['bottom', 'Neeche (default)'], ['top', 'Upar'], ['right', 'Dayein'], ['left', 'Bayen'], ['none', 'Mat dikhao']].forEach(function (o3) {
      var op = App.el('option', null, o3[1]); op.value = o3[0];
      if ((opts.legend || 'bottom') === o3[0]) op.selected = true;
      lgSel.appendChild(op);
    });
    lgField.appendChild(lgSel); wrap.appendChild(lgField);
    var colRow = App.el('div');
    colRow.style.cssText = 'display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin:6px 0 10px';
    colRow.appendChild(App.el('span', null, 'Series ke rang:'));
    var _palNow = (PALETTES[opts.pal] || PALETTES.teal);
    var colInputs = [];
    for (var ci3 = 0; ci3 < 4; ci3++) {
      var cp = App.el('input'); cp.type = 'color'; cp.className = 'chCol'; cp.dataset.i = String(ci3);
      cp.value = (opts.colors && opts.colors[ci3]) ? opts.colors[ci3] : _palNow[ci3 % _palNow.length];
      cp.style.cssText = 'width:34px;height:28px;padding:0;border:1px solid #d7e3e0;border-radius:7px;background:#fff';
      colInputs.push(cp);
      colRow.appendChild(cp);
    }
    wrap.appendChild(colRow);
    var lrow = App.el('label');
    lrow.style.cssText = 'display:flex;gap:8px;align-items:center;margin:8px 0;font-size:13px';
    var cb = App.el('input');
    cb.type = 'checkbox';
    cb.id = 'chLabels';
    cb.checked = opts.labels !== false;
    lrow.appendChild(cb);
    lrow.appendChild(App.el('span', null, 'Har bar/point par value likho'));
    wrap.appendChild(lrow);
    wrap.appendChild(App.el('p', 'hint', 'Tip: pehla column naam, baaki column number. Scatter ke liye do number column chuno.'));
    App.modal({ title: 'Chart banao', body: wrap, buttons: [{ label: 'Band karo', kind: 'ghost' }] });
  };;

  // doosri files se chart banana (pivot chart ke liye)
  T._chartData = function (rg) { return chartData(rg); };
  T._showChart = function (type, data, opts) { return showChart(type, data, opts); };

  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]; }); }

  function renderChartTabs(panel) {
    var sh = App.sheet();
    sh.charts = sh.charts || [];
    var head = panel.querySelector('.cp-head');
    if (!head) return;
    var old = panel.querySelector('#cpTabs');
    if (old) old.remove();
    if (!sh.charts.length) return;
    var bar = document.createElement('div');
    bar.id = 'cpTabs';
    bar.style.cssText = 'display:flex;gap:6px;flex-wrap:wrap;padding:6px 8px 0';
    sh.charts.forEach(function (c, i) {
      var b = document.createElement('button');
      b.className = 'chip' + (i === App.chartIdx ? ' on' : '');
      b.textContent = 'Chart ' + (i + 1) + (c.opts && c.opts.title ? ': ' + c.opts.title : '');
      b.style.cssText = 'font-size:11px;padding:3px 8px';
      b.onclick = function () { T.restoreChart(i); };
      bar.appendChild(b);
    });
    var nb = document.createElement('button');
    nb.className = 'chip';
    nb.textContent = '+ Naya chart';
    nb.style.cssText = 'font-size:11px;padding:3px 8px;font-weight:700';
    nb.onclick = function () { App.chartIdx = null; T.chartDialog(); };
    bar.appendChild(nb);
    var svgWrap = panel.querySelector('#chartSvg');
    panel.insertBefore(bar, svgWrap || null);
  }

  T.restoreChart = function (idx) {
    var sh = App.sheet();
    if (!sh) return;
    sh.charts = sh.charts || [];
    if (!sh.charts.length && sh.chart) sh.charts.push(sh.chart); // purana format migrate
    if (!sh.charts.length) return;
    var i = (idx == null) ? sh.charts.length - 1 : idx;
    var ch = sh.charts[i];
    if (!ch || !ch.r) return;
    App.chartIdx = i;
    App.setSel(ch.r.r1, ch.r.c1, ch.r.r2, ch.r.c2, true);
    var d = chartData(ch.r);
    if (!d) return;
    var o = ch.opts ? JSON.parse(JSON.stringify(ch.opts)) : {};
    o.rg = ch.r;
    showChart(ch.type || 'bar', d, o);
  };

  var PALETTES = {
    teal: ['#0f766e', '#f59e0b', '#2563eb', '#db2777', '#16a34a', '#7c3aed', '#dc2626', '#0891b2'],
    bright: ['#2563eb', '#ef4444', '#22c55e', '#f59e0b', '#a855f7', '#06b6d4', '#ec4899', '#84cc16'],
    muted: ['#475569', '#94a3b8', '#0f766e', '#b08968', '#6b7280', '#7f9cf5', '#9a8c98', '#52796f'],
    warm: ['#b91c1c', '#ea580c', '#d97706', '#65a30d', '#0f766e', '#7c3aed', '#be185d', '#0369a1']
  };

  // v1.101.0: dark mode me chart ke akshar/axis labels halke (contrast 4.5:1 se upar)
  function chartTitleInk() {
    var dark = false;
    try {
      dark = document.body.classList.contains('dark') ||
        document.documentElement.getAttribute('data-dark') === '1' ||
        (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
    } catch (e) { }
    return dark ? '#e6f2ef' : '#0f172a';
  }
  function chartLabelInk() {
    var dark = false;
    try {
      dark = document.body.classList.contains('dark') ||
        document.documentElement.getAttribute('data-dark') === '1' ||
        (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
    } catch (e) { }
    return dark ? '#d7e9e5' : '#334';
  }
  function chartInk() {
    var dark = false;
    try {
      dark = document.body.classList.contains('dark') ||
        document.documentElement.getAttribute('data-dark') === '1' ||
        (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
    } catch (e) { }
    return dark ? '#a7c4be' : '#5f7a76';
  }

  // v1.119.0: legend ko top/bottom/right/left me lagao
  function chartLegendBox(legendHtml, svgHtml, pos) {
    if (!legendHtml) return svgHtml;
    if (pos === 'top') return legendHtml + svgHtml;
    if (pos === 'right') return '<div style="display:flex;gap:10px;align-items:flex-start">' + svgHtml + legendHtml + '</div>';
    if (pos === 'left') return '<div style="display:flex;gap:10px;align-items:flex-start">' + legendHtml + svgHtml + '</div>';
    return svgHtml + legendHtml;
  }

  function showChart(type, data, optsIn) {
    var panel = App.$('#chartPanel');
    var opts = optsIn || App.sheet().chartOpts || {};
    var PALETTE = (PALETTES[opts.pal] || PALETTES.teal).slice();
    if (opts.colors && opts.colors.length) {
      for (var _ci = 0; _ci < opts.colors.length && _ci < PALETTE.length; _ci++) {
        if (/^#[0-9a-fA-F]{6}$/.test(String(opts.colors[_ci]))) PALETTE[_ci] = opts.colors[_ci];
      }
    }
    App.sheet().chartOpts = opts;
    var W = opts.w || 560, H = opts.h || 340;
    var pad = { l: opts.yTitle ? 62 : 46, r: 16, t: opts.title ? 44 : 28, b: opts.xTitle ? 74 : 58 };
    // v1.134.0: combo me doosri series (line) apni dayen axis par - chhote-bade paimane saath dikhte hain
    var secOn = (type === 'combo') && opts.secAxis !== false;
    if (secOn) pad.r = 52;
    var svg = '';
    var allVals = [];
    data.series.forEach(function (s) { s.forEach(function (v) { allVals.push(v); }); });
    if (type === 'scatter') {
      // v1.136.0: multi-series scatter (ek X column, kai Y column) + trend line
      var xs = data.series[0] || [];
      var yList = data.series.length >= 2 ? data.series.slice(1) : [data.series[0] || []];
      var yNames = (data.names && data.names.length >= 2) ? data.names.slice(1) : [];
      var allY2 = [];
      yList.forEach(function (yy) { yy.forEach(function (v) { if (isFinite(Number(v))) allY2.push(Number(v)); }); });
      var allX2 = xs.map(Number).filter(function (v) { return isFinite(v); });
      var maxX = Math.max.apply(null, allX2.concat([1])), minX = Math.min.apply(null, allX2.concat([0]));
      var maxY = Math.max.apply(null, allY2.concat([1])), minY = Math.min.apply(null, allY2.concat([0]));
      if (maxX === minX) maxX = minX + 1;
      if (maxY === minY) maxY = minY + 1;
      var pw = W - pad.l - pad.r, ph = H - pad.t - pad.b;
      var px2 = function (v) { return pad.l + (v - minX) / (maxX - minX) * pw; };
      var py2 = function (v) { return pad.t + ph - (v - minY) / (maxY - minY) * ph; };
      svg += '<svg viewBox="0 0 ' + W + ' ' + H + '" xmlns="http://www.w3.org/2000/svg">';
      for (var gq = 0; gq <= 4; gq++) {
        var yv = minY + (maxY - minY) * gq / 4;
        var yy2 = py2(yv);
        svg += '<line x1="' + pad.l + '" y1="' + yy2.toFixed(1) + '" x2="' + (W - pad.r) + '" y2="' + yy2.toFixed(1) + '" stroke="#e6efee"/>';
        svg += '<text x="' + (pad.l - 6) + '" y="' + (yy2 + 4).toFixed(1) + '" text-anchor="end" font-size="10" fill="' + chartInk() + '">' + (Math.abs(yv) >= 1000 ? (Math.round(yv / 100) / 10) + 'k' : (Math.round(yv * 100) / 100)) + '</text>';
      }
      for (var gx = 0; gx <= 4; gx++) {
        var xv = minX + (maxX - minX) * gx / 4;
        svg += '<text x="' + px2(xv).toFixed(1) + '" y="' + (pad.t + ph + 14) + '" text-anchor="middle" font-size="10" fill="' + chartInk() + '">' + (Math.abs(xv) >= 1000 ? (Math.round(xv / 100) / 10) + 'k' : (Math.round(xv * 100) / 100)) + '</text>';
      }
      yList.forEach(function (ys, si3) {
        var col3 = PALETTE[si3 % PALETTE.length];
        xs.forEach(function (xv2, i2) {
          var xvv = Number(xv2), yvv = Number(ys[i2]);
          if (!isFinite(xvv) || !isFinite(yvv)) return;
          svg += '<circle cx="' + px2(xvv).toFixed(1) + '" cy="' + py2(yvv).toFixed(1) + '" r="4.5" fill="' + col3 + '" fill-opacity="0.8"><title>' + esc(String(data.labels[i2] || '') + ': ' + xvv + ', ' + yvv) + '</title></circle>';
          if (opts.labels) svg += '<text x="' + (px2(xvv) + 7).toFixed(1) + '" y="' + (py2(yvv) - 5).toFixed(1) + '" font-size="10" fill="' + chartLabelInk() + '">' + yvv + '</text>';
        });
        // trend line (least squares) - opts.trend
        if (opts.trend) {
          var pts = [];
          xs.forEach(function (xv3, i3) {
            var a3 = Number(xv3), b3 = Number(ys[i3]);
            if (isFinite(a3) && isFinite(b3)) pts.push([a3, b3]);
          });
          if (pts.length >= 2) {
            var sx = 0, sy = 0, sxy = 0, sxx = 0;
            pts.forEach(function (q) { sx += q[0]; sy += q[1]; sxy += q[0] * q[1]; sxx += q[0] * q[0]; });
            var nn = pts.length, den = nn * sxx - sx * sx;
            if (den) {
              var slope = (nn * sxy - sx * sy) / den, inter = (sy - slope * sx) / nn;
              var x1t = minX, x2t = maxX;
              svg += '<line x1="' + px2(x1t).toFixed(1) + '" y1="' + py2(slope * x1t + inter).toFixed(1) + '" x2="' + px2(x2t).toFixed(1) + '" y2="' + py2(slope * x2t + inter).toFixed(1) + '" stroke="' + col3 + '" stroke-width="1.8" stroke-dasharray="6 4"/>';
            }
          }
        }
      });
      svg += '<line x1="' + pad.l + '" y1="' + (pad.t + ph) + '" x2="' + (W - pad.r) + '" y2="' + (pad.t + ph) + '" stroke="#9fb5b1"/>';
      svg += '<line x1="' + pad.l + '" y1="' + pad.t + '" x2="' + pad.l + '" y2="' + (pad.t + ph) + '" stroke="#9fb5b1"/>';
      svg += chartTexts(W, H, pad, opts);
      svg += '</svg>';
      var lgS = '';
      if (yList.length > 1 || (yNames && yNames.length)) {
        lgS = '<div style="display:flex;flex-wrap:wrap;gap:10px;margin-top:6px">';
        yList.forEach(function (ys2, si4) {
          var nm = yNames[si4] || ('Series ' + (si4 + 1));
          lgS += '<span style="font-size:11.5px;display:inline-flex;align-items:center;gap:4px"><i style="width:10px;height:10px;border-radius:50%;background:' + PALETTE[si4 % PALETTE.length] + ';display:inline-block"></i>' + esc(nm) + '</span>';
        });
        if (opts.trend) lgS += '<span style="font-size:11.5px;color:#5f7a76">- - trend line</span>';
        lgS += '</div>';
      }
      panel.innerHTML = '<div class="cp-head"><b>' + esc(opts.title || 'Scatter chart') + '</b>' +
        '<button class="icon-btn" id="chartClose" style="background:#f1f5f4;color:#5f7a76"></button></div>' +
        '<div id="chartSvg" style="resize:both;overflow:auto">' + svg + '</div>' + lgS;
      finishChart(panel, type, opts);
      return;
    }
    if (type === 'hbar') {
      var maxH = Math.max.apply(null, allVals.concat([0]));
      var nC = data.labels.length, nsH = data.series.length;
      var padH = { l: 82, r: 36, t: 26, b: 26 };
      var plotW2 = W - padH.l - padH.r, plotH2 = H - padH.t - padH.b;
      var rowH = plotH2 / Math.max(1, nC);
      var barH = Math.max(3, (rowH * 0.72) / nsH);
      var xForH = function (v) { return padH.l + (maxH ? (v / maxH) * plotW2 : 0); };
      svg += '<svg viewBox="0 0 ' + W + ' ' + H + '" xmlns="http://www.w3.org/2000/svg">';
      data.series.forEach(function (s2, si2) {
        s2.forEach(function (v2, i2) {
          var y2 = padH.t + rowH * i2 + rowH * 0.14 + barH * si2;
          var w2 = Math.max(1, xForH(v2) - padH.l);
          svg += '<rect x="' + padH.l + '" y="' + y2.toFixed(1) + '" width="' + w2.toFixed(1) + '" height="' + barH.toFixed(1) + '" rx="2" fill="' + PALETTE[si2 % PALETTE.length] + '"><title>' + esc(String(data.labels[i2] || '')) + ': ' + v2 + '</title></rect>';
          if (opts.labels) {
            svg += '<text x="' + (padH.l + w2 + 4).toFixed(1) + '" y="' + (y2 + barH * 0.78).toFixed(1) + '" font-size="9.5" fill="' + chartLabelInk() + '">' + v2 + '</text>';
          }
        });
      });
      data.labels.forEach(function (lab2, i3) {
        var ty2 = padH.t + rowH * i3 + rowH / 2 + 3.5;
        svg += '<text x="' + (padH.l - 6) + '" y="' + ty2.toFixed(1) + '" text-anchor="end" font-size="10" fill="' + chartInk() + '">' + esc(String(lab2).slice(0, 18)) + '</text>';
      });
      svg += '<line x1="' + padH.l + '" y1="' + padH.t + '" x2="' + padH.l + '" y2="' + (padH.t + plotH2) + '" stroke="#9fb5b1"/>';
      svg += chartTexts(W, H, padH, opts);
      svg += '</svg>';
      panel.innerHTML = '<div class="cp-head"><b>' + esc(opts.title || 'Bar chart (padha)') + '</b>' +
        '<button class="icon-btn" id="chartClose" style="background:#f1f5f4;color:#5f7a76"></button></div>' +
        '<div id="chartSvg" style="resize:both;overflow:auto">' + svg + '</div>';
      finishChart(panel, type, opts);
      return;
    }
    if (type === 'hist' || type === 'waterfall' || type === 'funnel') {
      var sv = '<svg viewBox="0 0 ' + W + ' ' + H + '" xmlns="http://www.w3.org/2000/svg">';
      var padS = { l: 46, r: 18, t: 26, b: 46 };
      var pw = W - padS.l - padS.r, phh = H - padS.t - padS.b;
      var legs = '';
      if (type === 'hist') {
        var nums = [];
        data.series.forEach(function (s3) { s3.forEach(function (v) { var n = Number(v); if (isFinite(n)) nums.push(n); }); });
        if (!nums.length) { sv += '<text x="' + (W / 2) + '" y="' + (H / 2) + '" text-anchor="middle" font-size="12" fill="' + chartInk() + '">Number wala data chuno</text>'; }
        else {
          var mn = Math.min.apply(null, nums), mx = Math.max.apply(null, nums);
          var k = Math.max(3, Math.min(12, Math.ceil(Math.sqrt(nums.length))));
          if (mx === mn) mx = mn + 1;
          var step = (mx - mn) / k, bins = [];
          for (var bi = 0; bi < k; bi++) bins.push(0);
          nums.forEach(function (v) {
            var idx2 = Math.min(k - 1, Math.floor((v - mn) / step));
            if (idx2 < 0) idx2 = 0;
            bins[idx2]++;
          });
          var maxB = Math.max.apply(null, bins.concat([1]));
          var bw = pw / k;
          bins.forEach(function (cnt, i3) {
            var h3 = (cnt / maxB) * phh;
            var x3 = padS.l + i3 * bw;
            sv += '<rect x="' + (x3 + 2).toFixed(1) + '" y="' + (padS.t + phh - h3).toFixed(1) + '" width="' + Math.max(2, bw - 4).toFixed(1) + '" height="' + Math.max(1, h3).toFixed(1) + '" fill="' + PALETTE[i3 % PALETTE.length] + '"><title>' + (Math.round((mn + i3 * step) * 100) / 100) + ' - ' + (Math.round((mn + (i3 + 1) * step) * 100) / 100) + ': ' + cnt + '</title></rect>';
            if (opts.labels !== false && cnt) sv += '<text x="' + (x3 + bw / 2).toFixed(1) + '" y="' + (padS.t + phh - h3 - 4).toFixed(1) + '" text-anchor="middle" font-size="9.5" fill="' + chartLabelInk() + '">' + cnt + '</text>';
            sv += '<text x="' + (x3 + bw / 2).toFixed(1) + '" y="' + (padS.t + phh + 14) + '" text-anchor="middle" font-size="9" fill="' + chartInk() + '">' + (Math.round((mn + i3 * step) * 10) / 10) + '</text>';
          });
          sv += '<line x1="' + padS.l + '" y1="' + (padS.t + phh) + '" x2="' + (W - padS.r) + '" y2="' + (padS.t + phh) + '" stroke="#9fb5b1"/>';
          sv += '<text x="' + (W / 2) + '" y="' + (H - 8) + '" text-anchor="middle" font-size="10" fill="' + chartInk() + '">' + nums.length + ' number, ' + k + ' bin</text>';
        }
      } else if (type === 'waterfall') {
        var vals = data.series[0].map(function (v) { return Number(v) || 0; });
        var run = 0, maxV = 0, minV = 0;
        vals.forEach(function (v) { run += v; if (run > maxV) maxV = run; if (run < minV) minV = run; });
        var span = (maxV - minV) || 1;
        var yF = function (v) { return padS.t + phh - ((v - minV) / span) * phh; };
        var cw = pw / Math.max(1, vals.length);
        run = 0;
        vals.forEach(function (v, i4) {
          var from = run, to = run + v; run = to;
          var yTop = yF(Math.max(from, to)), yBot = yF(Math.min(from, to));
          var col = v >= 0 ? '#16a34a' : '#dc2626';
          sv += '<rect x="' + (padS.l + i4 * cw + cw * 0.15).toFixed(1) + '" y="' + yTop.toFixed(1) + '" width="' + (cw * 0.7).toFixed(1) + '" height="' + Math.max(1, yBot - yTop).toFixed(1) + '" fill="' + col + '" rx="2"><title>' + esc(String(data.labels[i4] || '')) + ': ' + v + ' (kul ' + to + ')</title></rect>';
          if (opts.labels !== false) sv += '<text x="' + (padS.l + i4 * cw + cw / 2).toFixed(1) + '" y="' + (yTop - 4).toFixed(1) + '" text-anchor="middle" font-size="9.5" fill="' + chartLabelInk() + '">' + v + '</text>';
          // v1.102.0: label poora dikhe (nested pivot me "Amit - Jodhpur"), bahut zyada ho to chhota font
          var lblN = (data.labels || []).length;
          var lblCut = lblN > 10 ? 12 : (lblN > 6 ? 15 : 20);
          var lblFs = lblN > 10 ? 7.5 : (lblN > 6 ? 8.5 : 9);
          sv += '<text x="' + (padS.l + i4 * cw + cw / 2).toFixed(1) + '" y="' + (padS.t + phh + 14) + '" text-anchor="middle" font-size="' + lblFs + '" fill="' + chartInk() + '">' + esc(String(data.labels[i4] || '')).slice(0, lblCut) + '</text>';
          if (i4 < vals.length - 1) sv += '<line x1="' + (padS.l + i4 * cw + cw / 2).toFixed(1) + '" y1="' + yF(to).toFixed(1) + '" x2="' + (padS.l + (i4 + 1) * cw + cw / 2).toFixed(1) + '" y2="' + yF(to).toFixed(1) + '" stroke="#9fb5b1" stroke-dasharray="3 3"/>';
        });
        sv += '<line x1="' + padS.l + '" y1="' + yF(0).toFixed(1) + '" x2="' + (W - padS.r) + '" y2="' + yF(0).toFixed(1) + '" stroke="#9fb5b1"/>';
      } else {
        var fv = data.series[0].map(function (v) { return Math.max(0, Number(v) || 0); });
        var pairs = data.labels.map(function (lab, i5) { return { lab: lab, v: fv[i5] }; }).sort(function (a2, b2) { return b2.v - a2.v; });
        var fmax = pairs.length ? pairs[0].v || 1 : 1;
        var rowHf = phh / Math.max(1, pairs.length);
        pairs.forEach(function (pr, i6) {
          var wTop = (pr.v / fmax) * pw, wBot = ((pairs[i6 + 1] ? pairs[i6 + 1].v : pr.v * 0.5) / fmax) * pw;
          var y0 = padS.t + i6 * rowHf;
          var cxT = padS.l + wTop, cxB = padS.l + wBot;
          sv += '<polygon points="' + padS.l + ',' + y0.toFixed(1) + ' ' + cxT.toFixed(1) + ',' + y0.toFixed(1) + ' ' + cxB.toFixed(1) + ',' + (y0 + rowHf).toFixed(1) + ' ' + padS.l + ',' + (y0 + rowHf).toFixed(1) + '" fill="' + PALETTE[i6 % PALETTE.length] + '" stroke="#fff"><title>' + esc(String(pr.lab)) + ': ' + pr.v + '</title></polygon>';
          sv += '<text x="' + (padS.l + 6) + '" y="' + (y0 + rowHf / 2 + 4).toFixed(1) + '" font-size="11" fill="#fff" font-weight="700">' + esc(String(pr.lab)).slice(0, 14) + '</text>';
          if (opts.labels !== false) sv += '<text x="' + (cxT + 6).toFixed(1) + '" y="' + (y0 + rowHf / 2 + 4).toFixed(1) + '" font-size="10.5" fill="' + chartLabelInk() + '">' + pr.v + '</text>';
        });
      }
      sv += chartTexts(W, H, { t: 8, b: 8, l: 8, r: 8 }, opts);
      sv += '</svg>';
      var typeNm = type === 'hist' ? 'Histogram' : (type === 'waterfall' ? 'Waterfall chart' : 'Funnel chart');
      panel.innerHTML = '<div class="cp-head"><b>' + esc(opts.title || typeNm) + '</b>' +
        '<button class="icon-btn" id="chartClose" style="background:#f1f5f4;color:#5f7a76"></button></div>' +
        '<div id="chartSvg" style="resize:both;overflow:auto">' + sv + '</div>' + legs;
      finishChart(panel, type, opts);
      return;
    }
    if (type === 'pie' || type === 'doughnut') {
      var total = data.series[0].reduce(function (a, b) { return a + Math.max(0, Number(b) || 0); }, 0);
      var cx = W / 2, cy = H / 2 - 6, rad = Math.min(W, H) / 2 - 52;
      var acc = -Math.PI / 2;
      svg += '<svg viewBox="0 0 ' + W + ' ' + H + '" xmlns="http://www.w3.org/2000/svg">';
      data.labels.forEach(function (lab, i) {
        var v = Math.max(0, Number(data.series[0][i]) || 0);
        if (!total || !v) return;
        var ang = v / total * Math.PI * 2;
        var x1 = cx + rad * Math.cos(acc), y1 = cy + rad * Math.sin(acc);
        var x2 = cx + rad * Math.cos(acc + ang), y2 = cy + rad * Math.sin(acc + ang);
        var large = ang > Math.PI ? 1 : 0;
        svg += '<path d="M' + cx + ' ' + cy + ' L' + x1.toFixed(1) + ' ' + y1.toFixed(1) +
          ' A' + rad + ' ' + rad + ' 0 ' + large + ' 1 ' + x2.toFixed(1) + ' ' + y2.toFixed(1) + ' Z" fill="' +
          PALETTE[i % PALETTE.length] + '" stroke="#fff" stroke-width="1.5"/>';
        var mid = acc + ang / 2;
        if (ang > 0.28) {
          var tx = cx + rad * 0.66 * Math.cos(mid), ty = cy + rad * 0.66 * Math.sin(mid);
          svg += '<text x="' + tx.toFixed(1) + '" y="' + ty.toFixed(1) + '" text-anchor="middle" font-size="12" fill="#fff" font-weight="700">' +
            Math.round(v / total * 100) + '%</text>';
        }
        acc += ang;
      });
      if (type === 'doughnut') {
        svg += '<circle cx="' + cx + '" cy="' + cy + '" r="' + (rad * 0.55).toFixed(1) + '" fill="#fff"/>';
        var totalTxt = Math.round(total * 100) / 100;
        svg += '<text x="' + cx + '" y="' + (cy + 2) + '" text-anchor="middle" font-size="15" font-weight="700" fill="#12433d">' + totalTxt + '</text>';
        svg += '<text x="' + cx + '" y="' + (cy + 18) + '" text-anchor="middle" font-size="10" fill="' + chartInk() + '">kul</text>';
      }
      svg += chartTexts(W, H, { t: 8, b: 8, l: 8, r: 8 }, opts);
      svg += '</svg>';
      var lgPosP = opts.legend || 'bottom';
      var lgDirP = (lgPosP === 'right' || lgPosP === 'left') ? 'column' : 'row';
      var legend = '<div style="display:flex;flex-wrap:wrap;flex-direction:' + lgDirP + ';gap:8px;margin-top:6px">';
      data.labels.forEach(function (lab, i) {
        legend += '<span style="font-size:11.5px;display:inline-flex;align-items:center;gap:4px">' +
          '<i style="width:10px;height:10px;border-radius:3px;background:' + PALETTE[i % PALETTE.length] + ';display:inline-block"></i>' +
          esc(lab) + ' (' + (data.series[0][i] || 0) + ')</span>';
      });
      legend += '</div>';
      if (opts.legend === 'none') legend = '';
      panel.innerHTML = '<div class="cp-head"><b>' + esc(opts.title || (type === 'doughnut' ? 'Doughnut chart' : 'Pie chart')) + '</b>' +
        '<button class="icon-btn" id="chartClose" style="background:#f1f5f4;color:#5f7a76"></button></div>' +
        chartLegendBox(legend, '<div id="chartSvg">' + svg + '</div>', lgPosP);
    } else {
      var maxV = Math.max.apply(null, allVals.concat([0]));
      var minV = Math.min.apply(null, allVals.concat([0]));
      if (opts.yMax != null && isFinite(opts.yMax)) maxV = opts.yMax;
      if (opts.yMin != null && isFinite(opts.yMin)) minV = opts.yMin;
      if (maxV === minV) maxV = minV + 1;
      var plotW = W - pad.l - pad.r, plotH = H - pad.t - pad.b;
      var yFor = function (v) { return pad.t + plotH - (v - minV) / (maxV - minV) * plotH; };
      svg += '<svg viewBox="0 0 ' + W + ' ' + H + '" xmlns="http://www.w3.org/2000/svg">';
      // grid + y labels
      for (var g = 0; g <= 4; g++) {
        var val = minV + (maxV - minV) * g / 4;
        var y = yFor(val);
        svg += '<line x1="' + pad.l + '" y1="' + y.toFixed(1) + '" x2="' + (W - pad.r) + '" y2="' + y.toFixed(1) + '" stroke="#e6efee"/>';
        svg += '<text x="' + (pad.l - 6) + '" y="' + (y + 4).toFixed(1) + '" text-anchor="end" font-size="10" fill="' + chartInk() + '">' +
          (Math.abs(val) >= 1000 ? (Math.round(val / 100) / 10) + 'k' : (Math.round(val * 100) / 100)) + '</text>';
      }
      var n = data.labels.length, ns = data.series.length;
      if (type === 'combo') {
        var gw = plotW / n;
        var bw = Math.max(4, (gw * 0.6) / 1);
        (data.series[0] || []).forEach(function (v, i3) {
          var x3 = pad.l + gw * i3 + gw * 0.2;
          var y3 = yFor(Math.max(v, 0));
          var h3 = Math.abs(yFor(v) - yFor(0));
          svg += '<rect x="' + x3.toFixed(1) + '" y="' + y3.toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + Math.max(1, h3).toFixed(1) + '" rx="2" fill="' + PALETTE[0] + '"/>';
          if (opts.labels) svg += '<text x="' + (x3 + bw / 2).toFixed(1) + '" y="' + (y3 - 5).toFixed(1) + '" text-anchor="middle" font-size="9.5" fill="' + chartLabelInk() + '">' + v + '</text>';
        });
        if (data.series[1]) {
          var secS = data.series[1];
          var secMin = Math.min.apply(null, secS.concat([0]));
          var secMax = Math.max.apply(null, secS.concat([0]));
          if (secMax === secMin) secMax = secMin + 1;
          var ySec = secOn ? function (v) { return pad.t + plotH - (v - secMin) / (secMax - secMin) * plotH; } : yFor;
          var d3 = '';
          secS.forEach(function (v, i4) {
            var x4 = pad.l + gw * i4 + gw * 0.5;
            d3 += (i4 === 0 ? 'M' : 'L') + x4.toFixed(1) + ' ' + ySec(v).toFixed(1) + ' ';
          });
          svg += '<path d="' + d3 + '" fill="none" stroke="' + PALETTE[1] + '" stroke-width="2.5"/>';
          secS.forEach(function (v, i5) {
            var x5 = pad.l + gw * i5 + gw * 0.5;
            svg += '<circle cx="' + x5.toFixed(1) + '" cy="' + ySec(v).toFixed(1) + '" r="3" fill="' + PALETTE[1] + '"><title>' + esc(String(data.labels[i5] || '')) + ': ' + v + '</title></circle>';
            if (opts.labels) svg += '<text x="' + x5.toFixed(1) + '" y="' + (ySec(v) - 7).toFixed(1) + '" text-anchor="middle" font-size="9.5" fill="' + PALETTE[1] + '">' + v + '</text>';
          });
          if (secOn) {
            // dayen axis: line ka apna paimana
            svg += '<line x1="' + (W - pad.r) + '" y1="' + pad.t + '" x2="' + (W - pad.r) + '" y2="' + (pad.t + plotH) + '" stroke="' + PALETTE[1] + '"/>';
            for (var g2 = 0; g2 <= 4; g2++) {
              var sv2 = secMin + (secMax - secMin) * g2 / 4;
              var sy2 = ySec(sv2);
              svg += '<text x="' + (W - pad.r + 6) + '" y="' + (sy2 + 4).toFixed(1) + '" font-size="10" fill="' + PALETTE[1] + '">' +
                (Math.abs(sv2) >= 1000 ? (Math.round(sv2 / 100) / 10) + 'k' : (Math.round(sv2 * 100) / 100)) + '</text>';
            }
            if (opts.y2Title) svg += '<text x="' + (W - 8) + '" y="' + (pad.t - 8) + '" text-anchor="end" font-size="10.5" fill="' + PALETTE[1] + '">' + esc(opts.y2Title) + '</text>';
          }
        }
        svg += '<line x1="' + pad.l + '" y1="' + yFor(0).toFixed(1) + '" x2="' + (W - pad.r) + '" y2="' + yFor(0).toFixed(1) + '" stroke="#9fb5b1"/>';
      } else if (type === 'bar') {
        var groupW = plotW / n;
        var barW = Math.max(4, (groupW * 0.72) / ns);
        data.series.forEach(function (s, si) {
          s.forEach(function (v, i) {
            var x = pad.l + groupW * i + groupW * 0.14 + barW * si;
            var y = yFor(Math.max(v, 0));
            var h = Math.abs(yFor(v) - yFor(0));
            svg += '<rect x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + barW.toFixed(1) + '" height="' + Math.max(1, h).toFixed(1) +
              '" rx="2" fill="' + PALETTE[si % PALETTE.length] + '"><title>' + esc(String(data.labels[i] || '')) + ': ' + v + '</title></rect>';
            if (opts.labels) {
              svg += '<text x="' + (x + barW / 2).toFixed(1) + '" y="' + (y - 4).toFixed(1) + '" text-anchor="middle" font-size="9.5" fill="' + chartLabelInk() + '">' + v + '</text>';
            }
          });
        });
        svg += '<line x1="' + pad.l + '" y1="' + yFor(0).toFixed(1) + '" x2="' + (W - pad.r) + '" y2="' + yFor(0).toFixed(1) + '" stroke="#9fb5b1"/>';
      } else {
        var isArea = (type === 'area');
        data.series.forEach(function (s, si) {
          var d = '';
          s.forEach(function (v, i) {
            var x = pad.l + (plotW / Math.max(1, n - 1)) * i + (n === 1 ? plotW / 2 : 0);
            var y = yFor(v);
            d += (i === 0 ? 'M' : 'L') + x.toFixed(1) + ' ' + y.toFixed(1) + ' ';
          });
          if (isArea) {
            var firstX = pad.l + (n === 1 ? plotW / 2 : 0);
            var lastX = pad.l + (plotW / Math.max(1, n - 1)) * (n - 1) + (n === 1 ? plotW / 2 : 0);
            var baseY = yFor(Math.max(minV, 0));
            svg += '<path d="' + d + 'L' + lastX.toFixed(1) + ' ' + baseY.toFixed(1) + ' L' + firstX.toFixed(1) + ' ' + baseY.toFixed(1) + ' Z" fill="' + PALETTE[si % PALETTE.length] + '" fill-opacity="0.22" stroke="none"/>';
          }
          svg += '<path d="' + d + '" fill="none" stroke="' + PALETTE[si % PALETTE.length] + '" stroke-width="2.5" stroke-linejoin="round"/>';
          s.forEach(function (v, i) {
            var x = pad.l + (plotW / Math.max(1, n - 1)) * i + (n === 1 ? plotW / 2 : 0);
            svg += '<circle cx="' + x.toFixed(1) + '" cy="' + yFor(v).toFixed(1) + '" r="3.2" fill="' + PALETTE[si % PALETTE.length] + '"/>';
            if (opts.labels) {
              svg += '<text x="' + x.toFixed(1) + '" y="' + (yFor(v) - 7).toFixed(1) + '" text-anchor="middle" font-size="9.5" fill="' + chartLabelInk() + '">' + v + '</text>';
            }
          });
        });
      }
      // trend line (seedha line - linear regression)
      if (opts.trend && data.series[0] && data.series[0].length > 1) {
        var ty = data.series[0], tn = ty.length, sxx = 0, sxy = 0, mxT = 0, myT = 0, ti;
        for (ti = 0; ti < tn; ti++) { mxT += ti; myT += (ty[ti] || 0); }
        mxT /= tn; myT /= tn;
        for (ti = 0; ti < tn; ti++) { sxx += (ti - mxT) * (ti - mxT); sxy += (ti - mxT) * ((ty[ti] || 0) - myT); }
        if (sxx) {
          var mT = sxy / sxx, bT = myT - mT * mxT;
          var xT1 = pad.l + (plotW / Math.max(1, n)) * 0.5, xT2 = pad.l + (plotW / Math.max(1, n)) * (n - 0.5);
          var yT1 = yFor(mT * 0 + bT), yT2 = yFor(mT * (tn - 1) + bT);
          svg += '<line x1="' + xT1.toFixed(1) + '" y1="' + yT1.toFixed(1) + '" x2="' + xT2.toFixed(1) + '" y2="' + yT2.toFixed(1) + '" stroke="#d9534f" stroke-width="2" stroke-dasharray="6 4"><title>Trend line</title></line>';
        }
      }
      // x labels
      var step = Math.ceil(n / 8);
      data.labels.forEach(function (lab, i) {
        if (i % step !== 0) return;
        var x = pad.l + (plotW / Math.max(1, n)) * (i + 0.5);
        var lblCut2 = n > 10 ? 11 : (n > 6 ? 14 : 18);
        var txt = String(lab).slice(0, lblCut2);
        svg += '<text x="' + x.toFixed(1) + '" y="' + (H - pad.b + 16) + '" text-anchor="middle" font-size="' + (n > 6 ? 9 : 10) + '" fill="' + chartInk() + '">' + esc(txt) + '</text>';
      });
      svg += chartTexts(W, H, pad, opts);
      svg += '</svg>';
      var lgPosB = opts.legend || 'bottom';
      var lgDirB = (lgPosB === 'right' || lgPosB === 'left') ? 'column' : 'row';
      var leg = '<div style="display:flex;flex-wrap:wrap;flex-direction:' + lgDirB + ';gap:10px;margin-top:6px">';
      data.names.forEach(function (nm, i) {
        leg += '<span style="font-size:11.5px;display:inline-flex;align-items:center;gap:4px">' +
          '<i style="width:10px;height:10px;border-radius:3px;background:' + PALETTE[i % PALETTE.length] + ';display:inline-block"></i>' + esc(nm) + '</span>';
      });
      leg += '</div>';
      var typeName = type === 'bar' ? 'Bar chart' : (type === 'line' ? 'Line chart' : (type === 'hbar' ? 'Bar chart (padha)' : 'Combo chart'));
      if (opts.legend === 'none') leg = '';
      panel.innerHTML = '<div class="cp-head"><b>' + esc(opts.title || typeName) + '</b>' +
        '<button class="icon-btn" id="chartClose" style="background:#f1f5f4;color:#5f7a76"></button></div>' +
        chartLegendBox(leg, '<div id="chartSvg" style="resize:both;overflow:auto">' + svg + '</div>', lgPosB);
    }
    finishChart(panel, type, opts);
  }

  function chartTexts(W, H, pad, opts) {
    var out = '';
    if (opts.title) out += '<text x="' + (W / 2) + '" y="20" text-anchor="middle" font-size="13" font-weight="700" fill="' + chartTitleInk() + '">' + esc(opts.title) + '</text>';
    if (opts.xTitle) out += '<text x="' + (W / 2) + '" y="' + (H - 8) + '" text-anchor="middle" font-size="11" fill="' + chartInk() + '">' + esc(opts.xTitle) + '</text>';
    if (opts.yTitle) out += '<text x="14" y="' + (pad.t + (H - pad.t - pad.b) / 2) + '" text-anchor="middle" font-size="11" fill="' + chartInk() + '" transform="rotate(-90 14 ' + (pad.t + (H - pad.t - pad.b) / 2) + ')">' + esc(opts.yTitle) + '</text>';
    return out;
  }

  function finishChart(panel, type, opts) {
    panel.classList.remove('hidden');
    App.chart = type;
    try {
      var sh0 = App.sheet();
      sh0.charts = sh0.charts || [];
      var rgUsed = opts.rg || App.range();
      // v1.119.1: chart kholte hi uski baaki settings (legend, axis scale, colors) ud jati thi -
      // ab poora opts copy hota hai, sirf rg alag rakhte hain
      var oKeep = {};
      try { oKeep = JSON.parse(JSON.stringify(opts || {})); } catch (eKeep) { oKeep = {}; }
      delete oKeep.rg;
      if (!oKeep.title) oKeep.title = opts.title || '';
      try {
        var dChk = chartData(rgUsed);
        if (dChk) oKeep.hdr = !!dChk.hasHeader;
      } catch (eH) { }
      if (!oKeep.pal) oKeep.pal = opts.pal || 'teal';
      var entry = { type: type, r: rgUsed, opts: oKeep };
      if (App.chartIdx == null || App.chartIdx < 0 || App.chartIdx >= sh0.charts.length) {
        sh0.charts.push(entry);
        App.chartIdx = sh0.charts.length - 1;
      } else {
        sh0.charts[App.chartIdx] = entry;
      }
      sh0.chart = entry;
      App.save();
      renderChartTabs(panel);
    } catch (e) { }
    var closeBtn = App.$('#chartClose');
    if (closeBtn) closeBtn.onclick = function () { panel.classList.add('hidden'); App.chart = null; };
    var headBar = panel.querySelector('.cp-head');
    if (headBar && !headBar.querySelector('#chartPng')) {
      var pngB = document.createElement('button');
      pngB.id = 'chartPng';
      pngB.className = 'icon-btn';
      pngB.textContent = 'PNG';
      pngB.title = 'Chart ko PNG file mein download karo';
      pngB.style.cssText = 'background:#f1f5f4;color:#12433d;font-size:10.5px;font-weight:700;margin-left:6px';
      pngB.onclick = function () { T.chartPng(panel); };
      headBar.insertBefore(pngB, closeBtn || null);
    }
    if (headBar && !headBar.querySelector('#chartPrint')) {
      var prB = document.createElement('button');
      prB.id = 'chartPrint';
      prB.className = 'icon-btn';
      prB.textContent = 'Print';
      prB.title = 'Sirf chart print karo';
      prB.style.cssText = 'background:#f1f5f4;color:#12433d;font-size:10.5px;font-weight:700;margin-left:6px';
      prB.onclick = function () { T.chartPrint(panel); };
      headBar.insertBefore(prB, closeBtn || null);
    }
    // drag to move by header
    var head = panel.querySelector('.cp-head');
    if (head && !head._dragBound) {
      head._dragBound = true;
      head.style.cursor = 'move';
      head.addEventListener('pointerdown', function (e) {
        if (e.target && e.target.id === 'chartClose') return;
        var rect = panel.getBoundingClientRect();
        var ox = e.clientX - rect.left, oy = e.clientY - rect.top;
        panel.style.right = 'auto'; panel.style.bottom = 'auto';
        function move(ev) {
          var x = Math.max(0, Math.min(window.innerWidth - 120, ev.clientX - ox));
          var y = Math.max(0, Math.min(window.innerHeight - 60, ev.clientY - oy));
          panel.style.left = x + 'px'; panel.style.top = y + 'px';
        }
        function up() {
          document.removeEventListener('pointermove', move);
          document.removeEventListener('pointerup', up);
          var st = App.sheet().chartOpts || {};
          st.left = parseInt(panel.style.left, 10) || 0;
          st.top = parseInt(panel.style.top, 10) || 0;
          App.sheet().chartOpts = st;
          App.save();
        }
        document.addEventListener('pointermove', move);
        document.addEventListener('pointerup', up);
      });
    }
    // size controls
    if (!panel.querySelector('#chBig')) {
      var bar = panel.querySelector('.cp-head');
      var big = document.createElement('button');
      big.id = 'chBig';
      big.className = 'icon-btn';
      big.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M9 4H4v5"/><path d="M15 20h5v-5"/><path d="M4 4l7 7"/><path d="M20 20l-7-7"/></svg>';
      big.title = 'Bada / chhota karo';
      big.style.cssText = 'background:#f1f5f4;color:#5f7a76;margin-left:auto';
      big.onclick = function () {
        var st = App.sheet().chartOpts || {};
        st.w = (st.w || 560) === 560 ? 820 : 560;
        st.h = (st.h || 340) === 340 ? 480 : 340;
        App.sheet().chartOpts = st;
        var d = chartData();
        if (d) showChart(App.chart || 'bar', d, st);
      };
      if (bar) bar.appendChild(big);
    }
    if (opts && opts.left != null) { panel.style.left = opts.left + 'px'; panel.style.top = (opts.top || 0) + 'px'; panel.style.right = 'auto'; panel.style.bottom = 'auto'; }
  }
})();

/* v1.10.0 - zoom controls + pinch (#321/#361) aur weekly backup reminder (#315) */
(function () {
  var ZKEY = 'sheetzyZoom';
  function clampZ(z) { return Math.min(2, Math.max(0.5, Math.round(z * 100) / 100)); }
  function applyZoom(z) {
    App.zoom = clampZ(z);
    var sc = document.getElementById('scroller');
    if (sc) sc.style.zoom = App.zoom;
    var lbl = document.getElementById('zoomPct');
    if (lbl) lbl.textContent = Math.round(App.zoom * 100) + '%';
    try { localStorage.setItem(ZKEY, String(App.zoom)); } catch (e) { }
  }
  App.applyZoom = applyZoom;

  function buildZoom() {
    var host = document.querySelector('.top-actions');
    if (!host || document.getElementById('zoomIn')) return;
    var grp = document.createElement('div');
    grp.className = 'zoom-grp';
    grp.innerHTML = '<button id="zoomOut" title="Chhota karo (zoom out)" aria-label="Zoom out">&minus;</button>' +
      '<span class="zp" id="zoomPct">100%</span>' +
      '<button id="zoomIn" title="Bada karo (zoom in)" aria-label="Zoom in">+</button>';
    host.insertBefore(grp, host.firstChild);
    document.getElementById('zoomIn').onclick = function () { applyZoom((App.zoom || 1) + 0.1); };
    document.getElementById('zoomOut').onclick = function () { applyZoom((App.zoom || 1) - 0.1); };
    document.getElementById('zoomPct').onclick = function () { applyZoom(1); };
  }

  // 1.76.0: app ka apna two-finger pinch hata diya. Viewport se user-scalable=no /
  // maximum-scale=1 bhi hata hai, isliye ab browser ka asli pinch zoom chalta hai
  // (double-zoom nahi hota). Zoom ke +/- button aur zoom % pe click waise hi kaam karte hain.
  function pinch() { /* browser ka pinch zoom - app apna zoom nahi lagata */ }

  setTimeout(function () {
    buildZoom(); pinch();
    var z = 1; try { z = parseFloat(localStorage.getItem(ZKEY)) || 1; } catch (e) { }
    applyZoom(z);
    // #315 - har hafte backup reminder
    try {
      var last = localStorage.getItem('sheetzyLastBackup');
      var b = App.book;
      var hasData = b && b.order && b.order.some(function (n) {
        var c = b.sheets[n] && b.sheets[n].cells;
        return c && Object.keys(c).length > 0;
      });
      if (hasData) {
        var days = last ? (Date.now() - Date.parse(last)) / 86400000 : 99;
        if (days >= 7) App.toast('7 din se backup nahi liya - "Bhejo" ya Save dabao, .szy file bachao', 5200);
      }
    } catch (e) { }
  }, 1800);
})();

/* ===== tools3.js ===== */
/* Sheetzy tools3 - named ranges, formula autosuggest, auditing, sheet lock (v1.20.0) */
(function () {
  'use strict';
  var T = window.Tools, App = window.App, Engine = window.Engine;

  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]; }); }

  // v1.114.2: naam ki range hamesha absolute ($) - warna Excel/LibreOffice me range shift ho jati hai
  function absCellRef(rf) {
    return String(rf).replace(/^([A-Za-z]+)(\d+)$/, function (m0, cl, rw) { return '$' + cl.toUpperCase() + '$' + rw; });
  }
  function absNameRange(v) {
    var str = String(v == null ? '' : v);
    var bang = str.lastIndexOf('!');
    var head = bang >= 0 ? str.slice(0, bang + 1) : '';
    var body = bang >= 0 ? str.slice(bang + 1) : str;
    body = body.replace(/([A-Za-z]{1,3})(\d+)/g, function (m0, cl, rw) { return '$' + cl.toUpperCase() + '$' + rw; });
    return head + body;
  }
  T.absNameRange = absNameRange;
  function rangeText() {
    var s = App.sel;
    var a = absCellRef(Engine.refStr(s.c, s.r)), b = absCellRef(Engine.refStr(s.c2, s.r2));
    var sh = App.book.activeSheet;
    var q = /[^A-Za-z0-9_]/.test(sh) ? "'" + sh + "'" : sh;
    return q + '!' + (a === b ? a : a + ':' + b);
  }

  // ---------------- named ranges ----------------
  T.namesDialog = function () {
    if (!App.book.names) App.book.names = {};
    var names = App.book.names;
    var wrap = App.el('div');
    wrap.appendChild(App.el('p', 'hint', 'Range ko naam do, phir formula mein naam se use karo - jaise =SUM(SalesData).'));

    var list = App.el('div');
    list.style.cssText = 'display:flex;flex-direction:column;gap:6px;margin:8px 0 12px';
    function paint() {
      list.innerHTML = '';
      var keys = Object.keys(names);
      if (!keys.length) list.appendChild(App.el('p', 'hint', 'Abhi koi naam nahi hai.'));
      keys.forEach(function (k) {
        var row = App.el('div');
        row.style.cssText = 'display:flex;align-items:center;gap:8px;border:1px solid #e2ecea;border-radius:9px;padding:6px 8px';
        var b = App.el('button', 'chip');
        b.textContent = k;
        b.title = 'Is range par jao';
        b.onclick = function () { App.closeModal(); T.gotoName(k); };
        var ref = App.el('span');
        ref.style.cssText = 'font-size:12.5px;color:#5f7a76';
        ref.textContent = names[k];
        var del = App.el('button', 'chip');
        del.textContent = 'Hatao';
        del.onclick = function () { delete names[k]; App.save(); paint(); App.recalc(); };
        row.appendChild(b); row.appendChild(ref);
        var sp = App.el('span'); sp.style.cssText = 'flex:1'; row.appendChild(sp);
        row.appendChild(del);
        list.appendChild(row);
      });
    }
    paint();
    wrap.appendChild(list);

    var f = App.el('div', 'field');
    f.appendChild(App.el('label', null, 'Naya naam (chuna hua range: ' + rangeText() + ')'));
    var inp = App.el('input');
    inp.type = 'text';
    inp.id = 'nmInput';
    inp.placeholder = 'jaise SalesData';
    inp.style.cssText = 'width:100%;padding:8px;border:1px solid #d7e3e0;border-radius:9px;font-size:13.5px';
    f.appendChild(inp);
    wrap.appendChild(f);

    App.modal({
      title: 'Naam wala range (named range)', body: wrap,
      buttons: [
        {
          label: 'Naam save karo', kind: 'primary', onClick: function () {
            var nm = (inp.value || '').trim();
            if (!nm) { App.toast('Naam likho'); return false; }
            if (!/^[A-Za-z_][A-Za-z0-9_.]*$/.test(nm)) { App.toast('Naam letter se shuru ho, sirf letter-number-underscore'); return false; }
            if (Engine.parseRef(nm)) { App.toast('Ye cell jaisa lagta hai (A1) - doosra naam chuno'); return false; }
            names[nm] = rangeText();
            App.save(); App.recalc();
            App.toast('Naam ban gaya: ' + nm + ' = ' + names[nm]);
            paint();
            inp.value = '';
            return false;
          }
        },
        { label: 'Band karo', kind: 'ghost' }
      ]
    });
  };

  T.gotoName = function (k) {
    var r = (App.book.names || {})[k];
    if (!r) return;
    var parts = r.split('!');
    var sheet = parts.length > 1 ? parts[0].replace(/^'|'$/g, '') : App.book.activeSheet;
    var rng = parts.length > 1 ? parts[1] : parts[0];
    if (App.book.sheets[sheet] && sheet !== App.book.activeSheet) App.setSheet(sheet);
    var ab = rng.split(':');
    var a = Engine.parseRef(ab[0]), b = Engine.parseRef(ab[1] || ab[0]);
    if (!a || !b) return;
    App.sel = { r: a.r, c: a.c, r2: b.r, c2: b.c };
    App.paintAll();
    App.toast(k + ' -> ' + r, 1500);
  };

  // ---------------- formula autosuggest ----------------
  var SUG = null;
  T.autosuggest = function (ed) {
    var v = ed.value || '';
    var box = document.getElementById('sugBox');
    if (v[0] !== '=') { if (box) box.remove(); SUG = null; return; }
    var m = /([A-Za-z][A-Za-z0-9.]*)$/.exec(v);
    if (!m) { if (box) box.remove(); SUG = null; return; }
    var word = m[1].toUpperCase();
    var all = Object.keys(Engine.FUNCS || {}).sort();
    var hits = all.filter(function (f) { return f.indexOf(word) === 0; });
    if (!hits.length || (hits.length === 1 && hits[0] === word)) { if (box) box.remove(); SUG = null; return; }
    hits = hits.slice(0, 12);
    if (!box) {
      box = App.el('div');
      box.id = 'sugBox';
      box.style.cssText = 'position:absolute;z-index:60;background:var(--surface);border:1px solid #d7e3e0;border-radius:10px;box-shadow:0 8px 24px rgba(16,64,58,.14);padding:4px;min-width:150px;max-height:220px;overflow-y:auto';
      document.body.appendChild(box);
    }
    var r = ed.getBoundingClientRect();
    box.style.left = r.left + 'px';
    box.style.top = (r.bottom + 4) + 'px';
    box.innerHTML = '';
    SUG = { word: word, hits: hits, ed: ed };
    hits.forEach(function (f) {
      var b = App.el('button');
      b.textContent = f;
      b.style.cssText = 'display:block;width:100%;text-align:left;background:var(--surface);border:0;padding:7px 10px;border-radius:7px;font-size:13px;color:#12433d;cursor:pointer';
      b.onmousedown = function (ev) {
        ev.preventDefault();
        var cur = ed.value;
        var mm = /([A-Za-z][A-Za-z0-9.]*)$/.exec(cur);
        var start = mm ? cur.length - mm[1].length : cur.length;
        ed.value = cur.slice(0, start) + f + '(';
        ed.focus();
        ed.setSelectionRange(ed.value.length, ed.value.length);
        App.$('#formulaInput').value = ed.value;
        if (box) box.remove();
        SUG = null;
      };
      box.appendChild(b);
    });
  };

  // ---------------- formula auditing ----------------
  function clearMarks() {
    var marks = document.querySelectorAll('.audit-mark');
    for (var i = 0; i < marks.length; i++) marks[i].classList.remove('audit-mark');
  }

  // v1.35.0 - audit: sirf asli references (string, function naam, LOG10 jaise naam chhodo)
  function refsIn(formula) {
    var out = [];
    var src = String(formula || '');
    var i = 0, n = src.length;
    function pushRef(txt) {
      var parts = txt.split(':');
      var a = Engine.parseRef(parts[0].replace(/\$/g, ''));
      var b = parts[1] ? Engine.parseRef(parts[1].replace(/\$/g, '')) : a;
      if (!a) return;
      if (!b) b = a;
      out.push({ r1: Math.min(a.r, b.r), c1: Math.min(a.c, b.c), r2: Math.max(a.r, b.r), c2: Math.max(a.c, b.c) });
    }
    while (i < n) {
      var ch = src[i];
      // string literal chhodo
      if (ch === '"') {
        var j = i + 1;
        while (j < n && src[j] !== '"') j++;
        i = j + 1; continue;
      }
      // quoted sheet name 'Sheet 1'!A1
      if (ch === "'") {
        var k = i + 1;
        while (k < n && src[k] !== "'") k++;
        var after = src.slice(k + 1);
        var sm = /^!\$?([A-Za-z]{1,3})\$?(\d{1,7})(?::\$?([A-Za-z]{1,3})\$?(\d{1,7}))?/.exec(after);
        if (sm) { pushRef(sm[1] + sm[2] + (sm[3] ? ':' + sm[3] + sm[4] : '')); i = k + 1 + sm[0].length; continue; }
        i = k + 1; continue;
      }
      // whole column A:A / whole row 1:1
      var ca = /^\$?([A-Za-z]{1,3}):\$?([A-Za-z]{1,3})(?![\w(])/.exec(src.slice(i));
      if (ca && !/[A-Za-z0-9_$]/.test(src[i - 1] || '')) {
        var c1 = Engine.colToNum(ca[1]), c2 = Engine.colToNum(ca[2]);
        out.push({ r1: 1, c1: Math.min(c1, c2), r2: App.sheet().rows, c2: Math.max(c1, c2) });
        i += ca[0].length; continue;
      }
      // named range
      var nm = /^[A-Za-z_][A-Za-z0-9_.]*/.exec(src.slice(i));
      if (nm) {
        var word = nm[0];
        var nxt = src.slice(i + word.length).replace(/^\s+/, '')[0];
        var names = App.book.names || {};
        if (nxt !== '(' && nxt !== '!' && names[word]) {
          var target = String(names[word]).split('!').pop();
          var tp = target.split(':');
          var ra = Engine.parseRef(tp[0].replace(/\$/g, '')), rb = tp[1] ? Engine.parseRef(tp[1].replace(/\$/g, '')) : ra;
          if (ra && rb) out.push({ r1: Math.min(ra.r, rb.r), c1: Math.min(ra.c, rb.c), r2: Math.max(ra.r, rb.r), c2: Math.max(ra.c, rb.c) });
          i += word.length; continue;
        }
      }
      // cell ref (aur range), function naam nahi
      var rm = /^(\$?[A-Za-z]{1,3}\$?[0-9]{1,7})(?::(\$?[A-Za-z]{1,3}\$?[0-9]{1,7}))?(?![\w(])/.exec(src.slice(i));
      if (rm && !/[A-Za-z0-9_$]/.test(src[i - 1] || '')) {
        var after2 = src.slice(i + rm[0].length).replace(/^\s+/, '');
        if (after2[0] !== '(') {
          pushRef(rm[0]);
          i += rm[0].length; continue;
        }
      }
      i++;
    }
    return out;
  }

  function mark(r1, c1, r2, c2, cls) {
    for (var r = r1; r <= r2; r++) {
      for (var c = c1; c <= c2; c++) {
        var td = App.cellTd(r, c);
        if (td) td.classList.add('audit-mark');
      }
    }
  }

  T.tracePrecedents = function () {
    clearMarks();
    var s = App.sel;
    var cell = App.getCell(s.r, s.c);
    if (!cell || String(cell.raw || '')[0] !== '=') { App.toast('Is cell mein formula nahi hai'); return; }
    var refs = refsIn(String(cell.raw).slice(1));
    if (!refs.length) { App.toast('Is formula mein koi cell reference nahi hai'); return; }
    refs.forEach(function (x) { mark(x.r1, x.c1, x.r2, x.c2); });
    App.toast(refs.length + ' range highlight - ye cells is formula mein aate hain', 2600);
  };

  T.traceDependents = function () {
    clearMarks();
    var s = App.sel;
    var me = Engine.refStr(s.c, s.r);
    var sh = App.sheet(), found = 0;
    for (var ref in sh.cells) {
      if (!Object.prototype.hasOwnProperty.call(sh.cells, ref)) continue;
      var raw = String((sh.cells[ref] || {}).raw || '');
      if (raw[0] !== '=') continue;
      var refs = refsIn(raw.slice(1));
      for (var i = 0; i < refs.length; i++) {
        var x = refs[i];
        var p = Engine.parseRef(ref);
        if (!p) continue;
        if (s.r >= x.r1 && s.r <= x.r2 && s.c >= x.c1 && s.c <= x.c2) {
          var td = App.cellTd(p.r, p.c);
          if (td) td.classList.add('audit-mark');
          found++;
          break;
        }
      }
    }
    App.toast(found ? (found + ' cell is cell par depend karte hain') : (me + ' par koi formula depend nahi karta'), 2600);
  };

  T.auditDialog = function () {
    var wrap = App.el('div');
    wrap.appendChild(App.el('p', 'hint', 'Formula kahan se aata hai aur kahan jaata hai - highlight karke dikhata hai.'));
    var row = App.el('div', 'chip-row');
    var b1 = App.el('button', 'chip');
    b1.textContent = 'Peeche wale cells (precedents)';
    b1.onclick = function () { App.closeModal(); T.tracePrecedents(); };
    var b2 = App.el('button', 'chip');
    b2.textContent = 'Aage wale cells (dependents)';
    b2.onclick = function () { App.closeModal(); T.traceDependents(); };
    var b3 = App.el('button', 'chip');
    b3.textContent = 'Highlight saaf karo';
    b3.onclick = function () { clearMarks(); App.closeModal(); };
    row.appendChild(b1); row.appendChild(b2); row.appendChild(b3);
    wrap.appendChild(row);
    App.modal({ title: 'Formula audit', body: wrap, buttons: [{ label: 'Band karo', kind: 'ghost' }] });
  };

  // ---------------- sheet lock (protect) ----------------
  // v1.114.0: Excel ka purana 16-bit password hash (wahi jo Excel sheet protection me likhta hai)
  function excelPwHash(pw) {
    pw = String(pw == null ? '' : pw);
    var h = 0, i;
    for (i = pw.length - 1; i >= 0; i--) {
      h = ((h >> 14) & 0x01) | ((h << 1) & 0x7fff);
      h ^= pw.charCodeAt(i);
    }
    h = ((h >> 14) & 0x01) | ((h << 1) & 0x7fff);
    h ^= pw.length;
    h ^= 0xCE4B;
    return h.toString(16).toUpperCase();
  }
  T.excelPwHash = excelPwHash;

  T.lockDialog = function () {
    var sh = App.sheet();
    var wrap = App.el('div');
    wrap.appendChild(App.el('p', 'hint', 'Sheet lock karne par sirf khule (unlocked) cell badal sakte ho. Password sirf isi file mein rehta hai.'));

    var on = App.el('label');
    on.style.cssText = 'display:flex;gap:8px;align-items:center;margin:8px 0;font-size:13.5px';
    var cb = App.el('input'); cb.type = 'checkbox'; cb.id = 'lkOn'; cb.checked = !!sh.protect;
    on.appendChild(cb); on.appendChild(App.el('span', null, 'Sheet lock (protect)'));
    wrap.appendChild(on);

    var on2 = App.el('label');
    on2.style.cssText = 'display:flex;gap:8px;align-items:center;margin:8px 0;font-size:13.5px';
    var cb2 = App.el('input'); cb2.type = 'checkbox'; cb2.id = 'lkOpen'; cb2.checked = sh.allowUnlocked !== false;
    on2.appendChild(cb2); on2.appendChild(App.el('span', null, 'Unlocked cell badalne do'));
    wrap.appendChild(on2);

    var f = App.el('div', 'field');
    f.appendChild(App.el('label', null, 'Password (khaali chhodo to bina password)'));
    var hadHash0 = sh.protectPwHash || (sh.protectPw ? excelPwHash(sh.protectPw) : '');
    var pw = App.el('input'); pw.type = 'password'; pw.id = 'lkPw'; pw.value = '';
    pw.placeholder = hadHash0 ? 'password laga hai - badalne ke liye naya likho' : 'khaali chhodo to bina password';
    pw.style.cssText = 'width:100%;padding:8px;border:1px solid #d7e3e0;border-radius:9px;font-size:13.5px';
    f.appendChild(pw);
    wrap.appendChild(f);

    var row = App.el('div', 'chip-row');
    var u1 = App.el('button', 'chip');
    u1.textContent = 'Chune hue cell kholo (unlock)';
    u1.onclick = function () { setLock(false); };
    var u2 = App.el('button', 'chip');
    u2.textContent = 'Chune hue cell lock karo';
    u2.onclick = function () { setLock(true); };
    row.appendChild(u1); row.appendChild(u2);
    wrap.appendChild(row);

    function setLock(v) {
      var s = App.sel, n = 0;
      for (var r = s.r; r <= s.r2; r++) {
        for (var c = s.c; c <= s.c2; c++) {
          var ref = Engine.refStr(c, r);
          var cell = App.sheet().cells[ref];
          if (!cell) { cell = App.sheet().cells[ref] = { raw: '', style: {} }; }
          cell.lock = v;
          n++;
        }
      }
      App.save();
      App.toast(v ? (n + ' cell lock ho gaye') : (n + ' cell khul gaye'));
    }

    App.modal({
      title: 'Sheet lock / cell lock', body: wrap,
      buttons: [
        {
          label: 'Lagao', kind: 'primary', onClick: function () {
            var entered = (pw.value || '').trim();
            var hadHash = sh.protectPwHash || (sh.protectPw ? excelPwHash(sh.protectPw) : '');
            // v1.114.0: password laga hai to bina sahi password ke lock nahi khulta/badalta
            if (hadHash && !entered) { App.toast('Pehle password daalo (lock kholne ya badalne ke liye)', 2600); return false; }
            if (hadHash && excelPwHash(entered) !== String(hadHash).toUpperCase()) { App.toast('Password galat hai', 2400); return false; }
            sh.protect = !!cb.checked;
            sh.allowUnlocked = !!cb2.checked;
            // v1.114.1: lock khul gaya to purana password bhi hata do (warna dobara lock karte waqt wahi purana password maangta rehta)
            if (!sh.protect) sh.protectPwHash = '';
            else if (entered) sh.protectPwHash = excelPwHash(entered);
            delete sh.protectPw;
            App.save(); App.paintAll();
            App.toast(sh.protect ? 'Sheet lock hai' + (sh.protectPwHash ? ' (password laga)' : '') : 'Lock khul gaya');
            return false;
          }
        },
        { label: 'Band karo', kind: 'ghost' }
      ]
    });
  };

  // ---------------- drawer entries ----------------
  var origDrawer = T.buildDrawer;
  T.buildDrawer = function () {
    if (typeof origDrawer === 'function') origDrawer();
    var body = App.$('#drawerBody');
    if (!body) return;
    var wrap = App.el('div', 'drawer-group');
    wrap.appendChild(App.el('h4', null, 'Formula aur suraksha'));
    [
      { ico: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h9"/><path d="M4 12h9"/><path d="M4 17h6"/><path d="M17 6v12"/><path d="M14 15l3 3 3-3"/></svg>', t: 'Naam wala range', s: 'Range ko naam do, formula mein use karo', fn: function () { T.namesDialog(); } },
      { ico: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M12 4v5"/><path d="M12 15v5"/><path d="M4 12h5"/><path d="M15 12h5"/></svg>', t: 'Formula audit', s: 'Kaun kis cell par depend karta hai', fn: function () { T.auditDialog(); } },
      { ico: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>', t: 'Sheet lock', s: 'Sirf khule cell badalne do', fn: function () { T.lockDialog(); } }
    ].forEach(function (it) {
      var b = App.el('button', 'dbtn');
      var diEl = App.el('span', 'di');
      diEl.innerHTML = it.ico;
      b.appendChild(diEl);
      var txt = App.el('span');
      txt.appendChild(App.el('b', null, it.t));
      txt.appendChild(App.el('small', null, it.s));
      b.appendChild(txt);
      b.onclick = function () { T.closeDrawer(); if (App.editing) App.commitEdit(); it.fn(); };
      wrap.appendChild(b);
    });
    body.appendChild(wrap);
  };
})();

/* ---- v1.23.0: strikethrough, style presets, clear formats, font +/-, freeze panes ---- */
(function () {
  'use strict';
  var T = window.Tools, App = window.App, Engine = window.Engine;

  function eachSel(fn) {
    var s = App.sel;
    for (var r = s.r; r <= s.r2; r++) for (var c = s.c; c <= s.c2; c++) fn(r, c);
  }

  T.toggleStrike = function () {
    App.pushUndo();
    var st = App.styleOf(App.sel.r, App.sel.c);
    var on = !st.st;
    eachSel(function (r, c) {
      var s = App.ensureStyle(r, c);
      if (on) s.st = true; else delete s.st;
    });
    App.paintAll(); App.save();
    App.toast('Kaat (strikethrough) ' + (on ? 'chalu' : 'band'));
  };

  var PRESETS = {
    heading: { b: true, fs: 15, bg: '#e6f5f2', fc: '#0b3b36', bd: 'all' },
    total: { b: true, bg: '#f1f5f4', bd: 'all' },
    note: { i: true, fc: '#5f7a76', fs: 12 },
    money: { fmt: 'currency', b: true },
    normal: null
  };

  T.presetDialog = function () {
    var wrap = App.el('div');
    wrap.appendChild(App.el('p', 'hint', 'Chune hue cell par ek click me ready style lagao.'));
    var row = App.el('div', 'chip-row');
    [['heading', 'Heading (bada, halka hara)'], ['total', 'Total (mota, grey)'], ['note', 'Note (chhota, tircha)'],
     ['money', 'Rupaye (mota)'], ['normal', 'Normal (style hatao)']].forEach(function (p) {
      var b = App.el('button', 'chip', p[1]);
      b.onclick = function () { App.closeModal(); T.applyPreset(p[0]); };
      row.appendChild(b);
    });
    wrap.appendChild(row);
    App.modal({ title: 'Style ready rakho', body: wrap, buttons: [{ label: 'Band karo', kind: 'ghost' }] });
  };

  T.applyPreset = function (key) {
    var p = PRESETS[key];
    App.pushUndo();
    eachSel(function (r, c) {
      var cell = App.getCell(r, c);
      if (key === 'normal') {
        if (cell) { cell.style = {}; if (!cell.raw) delete App.sheet().cells[Engine.refStr(c, r)]; }
        return;
      }
      var s = App.ensureStyle(r, c);
      Object.keys(p).forEach(function (k) { s[k] = p[k]; });
    });
    App.paintAll(); App.save();
    App.toast('Style lag gaya');
  };

  T.clearFormats = function () {
    App.pushUndo();
    var n = 0;
    eachSel(function (r, c) {
      var cell = App.getCell(r, c);
      if (!cell) return;
      cell.style = {};
      delete cell.fmt;
      n++;
      if (!cell.raw) delete App.sheet().cells[Engine.refStr(c, r)];
    });
    App.paintAll(); App.save();
    App.toast(n + ' cell ka format saaf ho gaya (value waise hi hai)');
  };

  T.bumpFont = function (dir) {
    App.pushUndo();
    var base = App.styleOf(App.sel.r, App.sel.c).fs || 13.5;
    var next = Math.max(8, Math.min(72, Math.round(base + (dir > 0 ? 1 : -1))));
    eachSel(function (r, c) { App.ensureStyle(r, c).fs = next; });
    App.paintAll(); App.save();
    App.toast('Font ' + next + 'px');
  };

  // ---------------- freeze panes (n rows / n cols) ----------------
  // (v1.108.1: purana cursor-wala freeze dialog hata diya - naya number wala neeche hai)



  // ---- v1.27.0: text autocomplete from column values ----
  T.textSuggest = function (ed) {
    var v = ed.value || '';
    var box = document.getElementById('sugBox');
    if (v[0] === '=' || v.length < 2) { if (box && box.dataset.kind === 'text') box.remove(); return; }
    var sh = App.sheet(), col = App.sel.c, seen = {}, hits = [];
    var low = v.toLowerCase();
    for (var ref in sh.cells) {
      var cell = sh.cells[ref];
      if (!cell || !cell.raw || String(cell.raw)[0] === '=') continue;
      var p2 = Engine.parseRef(ref);
      if (!p2 || p2.c !== col) continue;
      var val = String(cell.raw);
      if (val.length <= v.length) continue;
      if (val.toLowerCase().indexOf(low) !== 0) continue;
      if (seen[val.toLowerCase()]) continue;
      seen[val.toLowerCase()] = 1;
      hits.push(val);
      if (hits.length >= 5) break;
    }
    if (!hits.length) { if (box && box.dataset.kind === 'text') box.remove(); return; }
    if (!box || box.dataset.kind !== 'text') {
      if (box) box.remove();
      box = App.el('div');
      box.id = 'sugBox';
      box.dataset.kind = 'text';
      box.style.cssText = 'position:absolute;z-index:60;background:var(--surface);border:1px solid #d7e3e0;border-radius:10px;box-shadow:0 8px 24px rgba(16,64,58,.14);padding:4px;min-width:150px';
      document.body.appendChild(box);
    }
    var r2 = ed.getBoundingClientRect();
    box.style.left = r2.left + 'px';
    box.style.top = (r2.bottom + 4) + 'px';
    box.innerHTML = '';
    hits.forEach(function (val2) {
      var b = App.el('button');
      b.textContent = val2;
      b.style.cssText = 'display:block;width:100%;text-align:left;background:var(--surface);border:0;padding:7px 10px;border-radius:7px;font-size:13px;color:#12433d;cursor:pointer';
      b.onmousedown = function (ev) {
        ev.preventDefault();
        ed.value = val2;
        ed.focus();
        ed.setSelectionRange(ed.value.length, ed.value.length);
        App.$('#formulaInput').value = ed.value;
        if (box) box.remove();
      };
      box.appendChild(b);
    });
  };
  // toolbar ke chhote buttons: A- A+ , S (strike), presets, clear formats, freeze
  var origBuild = T.buildToolbar;
  T.buildToolbar = function () {
    if (typeof origBuild === 'function') origBuild();
    var bar = App.$('#toolbar');
    if (!bar) return;
    var extra = [
      { id: 'strike', txt: 'S', tip: 'Kaat (strikethrough)', fn: function () { T.toggleStrike(); } },
      { id: 'fsdown', txt: 'A-', tip: 'Font chhota', fn: function () { T.bumpFont(-1); } },
      { id: 'fsup', txt: 'A+', tip: 'Font bada', fn: function () { T.bumpFont(1); } },
      { id: 'preset', txt: 'Style', tip: 'Ready style: Heading / Total / Note', fn: function () { T.presetDialog(); } },
      { id: 'clrfmt', txt: 'Fmt saaf', tip: 'Format hatao, value rakho', fn: function () { T.clearFormats(); } },
      { id: 'freeze2', txt: 'Freeze', tip: 'Row/column fix karo', fn: function () { T.freezeDialog(); } }
    ];
    var sep = App.el('div', 'tool-sep');
    bar.appendChild(sep);
    extra.forEach(function (it) {
      var b = App.el('button', 'tool');
      b.id = 'tool-' + it.id;
      b.title = it.tip;
      var ico = App.el('span', 't-ico');
      ico.textContent = it.txt;
      ico.style.fontWeight = '600';
      b.appendChild(ico);
      b.appendChild(App.el('span', 't-lbl', it.txt));
      b.onclick = function () { if (App.editing) App.commitEdit(); it.fn(); };
      bar.appendChild(b);
    });
  };

  // aria-label har toolbar button par
  var origForAria = T.buildToolbar;
  T.buildToolbar = function () {
    if (typeof origForAria === 'function') origForAria();
    var btns = document.querySelectorAll('#toolbar .tool');
    for (var i = 0; i < btns.length; i++) {
      var b = btns[i];
      if (!b.getAttribute('aria-label')) {
        var lbl = b.querySelector('.t-lbl');
        b.setAttribute('aria-label', (b.title || (lbl ? lbl.textContent : 'Tool')));
      }
    }
  };

  // ---- v1.33.0: toolbar overflow - pehle 18 zaroori, baaki "Zyada" menu me ----
  var PRIORITY_TOOLS = 18;
  var origOverflow = T.buildToolbar;
  T.buildToolbar = function () {
    if (typeof origOverflow === 'function') origOverflow();
    var bar = App.$('#toolbar');
    if (!bar) return;
    var btns = Array.prototype.slice.call(bar.querySelectorAll('.tool'));
    if (btns.length <= PRIORITY_TOOLS) return;
    var hidden = btns.slice(PRIORITY_TOOLS);
    var needHide = (bar.scrollWidth > bar.clientWidth + 4) || hidden.length > 0;
    if (!needHide) return;
    hidden.forEach(function (b) { b.style.display = 'none'; });
    var more = App.el('button', 'tool');
    more.id = 'tool-more';
    more.title = 'Baaki saare tool';
    more.setAttribute('aria-label', 'Baaki saare tool');
    var ic = App.el('span', 't-ico');
    ic.textContent = '⋯';
    ic.style.fontWeight = '700';
    more.appendChild(ic);
    more.appendChild(App.el('span', 't-lbl', 'Zyada'));
    more.onclick = function () {
      var wrap = App.el('div');
      wrap.appendChild(App.el('p', 'hint', 'Baaki saare tool - jo chahiye us par dabao.'));
      var row = App.el('div', 'chip-row');
      row.style.flexWrap = 'wrap';
      hidden.forEach(function (b) {
        var chip = App.el('button', 'chip', b.querySelector('.t-lbl') ? b.querySelector('.t-lbl').textContent : 'Tool');
        chip.onclick = function () { App.closeModal(); b.click(); };
        row.appendChild(chip);
      });
      wrap.appendChild(row);
      App.modal({ title: 'Saare tool', body: wrap, buttons: [{ label: 'Band karo', kind: 'ghost' }] });
    };
    bar.appendChild(more);
  };
  // ---------------- #327: page layout view ----------------
  // ---------------- v1.118.0: manual page breaks ----------------
  // v1.120.3: row/col insert-delete par page break shift ho (aur delete se break khatam)
  function shiftBreaks(sh, isRow, at, n, isDelete) {
    var key = isRow ? 'rowBreaks' : 'colBreaks';
    var list = sh[key];
    if (!list || !list.length) return;
    var out = [];
    list.forEach(function (b) {
      if (isDelete) {
        if (b >= at && b <= at + n - 1) return;      // break wali row/col hi delete ho gayi
        out.push(b > at + n - 1 ? b - n : b);
      } else {
        out.push(b >= at ? b + n : b);
      }
    });
    sh[key] = out;
  }
  T.shiftBreaks = shiftBreaks;

  T.pageBreakDialog = function () {
    var sh = App.sheet();
    sh.rowBreaks = sh.rowBreaks || [];
    sh.colBreaks = sh.colBreaks || [];
    var rg = App.range();
    var wrap = App.el('div');
    wrap.appendChild(App.el('p', 'hint', 'Page break = print/PDF me naya page yahin se shuru. Grid me dashed line dikhti hai.'));
    var info = App.el('p', 'hint', 'Abhi: ' + (sh.rowBreaks.length + sh.colBreaks.length) + ' break (row ' + sh.rowBreaks.join(', ') + ' | col ' + sh.colBreaks.join(', ') + ')');
    wrap.appendChild(info);
    function redraw() {
      App.renderWindow && App.renderWindow();
      App.save();
      info.textContent = 'Abhi: ' + (sh.rowBreaks.length + sh.colBreaks.length) + ' break (row ' + sh.rowBreaks.join(', ') + ' | col ' + sh.colBreaks.join(', ') + ')';
    }
    var row = App.el('div', 'chip-row');
    var b1 = App.el('button', 'chip'); b1.textContent = 'Row ' + rg.r1 + ' se pehle break';
    b1.onclick = function () {
      if (rg.r1 <= 1) { App.toast('Row 1 se pehle break nahi lagta'); return; }
      if (sh.rowBreaks.indexOf(rg.r1) < 0) { App.pushUndo(); sh.rowBreaks.push(rg.r1); }
      sh.rowBreaks.sort(function (a, b) { return a - b; });
      redraw(); App.toast('Page break row ' + rg.r1 + ' se pehle');
    };
    var b2 = App.el('button', 'chip'); b2.textContent = 'Column ' + Engine.numToCol(rg.c1) + ' se pehle break';
    b2.onclick = function () {
      if (rg.c1 <= 1) { App.toast('Column A se pehle break nahi lagta'); return; }
      if (sh.colBreaks.indexOf(rg.c1) < 0) { App.pushUndo(); sh.colBreaks.push(rg.c1); }
      sh.colBreaks.sort(function (a, b) { return a - b; });
      redraw(); App.toast('Page break column ' + Engine.numToCol(rg.c1) + ' se pehle');
    };
    row.appendChild(b1); row.appendChild(b2);
    wrap.appendChild(row);
    var row2 = App.el('div', 'chip-row');
    var b3 = App.el('button', 'chip'); b3.textContent = 'Saare break hatao';
    b3.onclick = function () {
      if (!(sh.rowBreaks || []).length && !(sh.colBreaks || []).length) { App.toast('Koi break nahi hai'); return; }
      App.pushUndo();
      sh.rowBreaks = []; sh.colBreaks = [];
      redraw(); App.toast('Saare page break hat gaye');
    };
    row2.appendChild(b3);
    wrap.appendChild(row2);
    App.modal({ title: 'Page break', body: wrap, buttons: [{ label: 'Band karo', kind: 'ghost' }] });
  };

  T.pageLayoutToggle = function () {
    var on = !document.body.classList.contains('pagelayout');
    document.body.classList.toggle('pagelayout', on);
    try { localStorage.setItem('szy_pagelayout', on ? '1' : '0'); } catch (e) { }
    App.toast(on ? 'Page layout view: page ki seema dikh rahi hai (A4 jaisa)' : 'Normal view', 2800);
  };

  // ---------------- #204: rows group / outline ----------------
  T.groupRows = function () {
    var sh = App.sheet(), rg = App.range();
    if (rg.r2 - rg.r1 < 1) { App.toast('Kam se kam 2 row chuno (group banane ke liye)', 3000); return; }
    sh.groups = sh.groups || [];
    sh.groups.push({ r1: rg.r1, r2: rg.r2, collapsed: false });
    App.buildGrid(); App.save();
    App.toast('Rows ' + rg.r1 + '-' + rg.r2 + ' ka group ban gaya - row number par + / - se band-kholo');
  };

  T.toggleGroup = function (gi) {
    var sh = App.sheet(), g = (sh.groups || [])[gi];
    if (!g) return;
    g.collapsed = !g.collapsed;
    for (var r = g.r1 + 1; r <= g.r2; r++) {
      if (g.collapsed) sh.hiddenRows[r] = true; else delete sh.hiddenRows[r];
    }
    App.buildGrid(); App.save();
    App.toast(g.collapsed ? 'Group band (chhup gaya)' : 'Group khul gaya');
  };

  // ---------------- #269: drag karke cells move ----------------
  T.moveSelection = function (from, dr, dc) {
    var sh = App.sheet();
    var cells = [];
    for (var r = from.r1; r <= from.r2; r++) {
      for (var c = from.c1; c <= from.c2; c++) {
        var cl = App.getCell(r, c);
        if (cl) cells.push({ r: r, c: c, raw: cl.raw, style: JSON.parse(JSON.stringify(cl.style || {})) });
      }
    }
    if (!cells.length) { App.toast('Yahan koi data nahi hai'); return; }
    App.pushUndo();
    cells.forEach(function (x) { App.setRaw(x.r, x.c, ''); });
    cells.forEach(function (x) {
      var nr = x.r + dr, nc = x.c + dc;
      if (nr < 1 || nc < 1 || nr > sh.rows || nc > sh.cols) return;
      App.setRaw(nr, nc, x.raw);
      var st = App.ensureStyle(nr, nc);
      Object.keys(st).forEach(function (k) { delete st[k]; });
      Object.keys(x.style || {}).forEach(function (k) { st[k] = x.style[k]; });
    });
    App.setSel(from.r1 + dr, from.c1 + dc, from.r2 + dr, from.c2 + dc);
    App.recalc(); App.paintAll(); App.save();
    App.toast('Cells move ho gaye (' + (dr > 0 ? 'neeche ' + dr : dr < 0 ? 'upar ' + (-dr) : '') + (dc > 0 ? ' daayein ' + dc : dc < 0 ? ' baayein ' + (-dc) : '') + ')');
  };

  // ---------------- #209: CSV / JSON import + safai (transform) ----------------
  T.dataImportDialog = function () {
    var wrap = App.el('div');
    wrap.appendChild(App.el('p', 'hint', 'CSV ya JSON ka data chipkao (ya file chuno). Phir safai ke option chuno - data cursor wali jagah se aayega.'));
    var ta = App.el('textarea');
    ta.id = 'impText';
    ta.placeholder = 'Naam,Rakam\nRam,100\nShyam,200\n\nYa JSON: [{"naam":"Ram","rakam":100}]';
    ta.style.cssText = 'width:100%;height:110px;padding:8px;border:1px solid var(--line);border-radius:9px;font-family:ui-monospace,monospace;font-size:12.5px';
    wrap.appendChild(ta);
    var fbtn = App.el('button', 'btn ghost', 'Ya file chuno (.csv / .json)');
    fbtn.style.marginTop = '6px';
    var finp = document.createElement('input');
    finp.type = 'file'; finp.accept = '.csv,.json,.txt'; finp.style.display = 'none';
    finp.onchange = function () {
      var f = finp.files && finp.files[0];
      if (!f) return;
      var fr = new FileReader();
      fr.onload = function () { ta.value = String(fr.result || ''); };
      fr.readAsText(f, 'utf-8');
    };
    fbtn.onclick = function () { finp.click(); };
    wrap.appendChild(fbtn); wrap.appendChild(finp);

    var optRow = App.el('div', 'chip-row');
    optRow.style.marginTop = '8px';
    var opts = { trim: true, dropEmpty: true, dedupe: false, caseMode: 'none', find: '', repl: '' };
    [['trim', 'Aage-peeche ki jagah hatao'], ['dropEmpty', 'Khaali row hatao'], ['dedupe', 'Duplicate row hatao']].forEach(function (o) {
      var b = App.el('button', 'chip' + (opts[o[0]] ? ' on' : ''), o[1]);
      b.onclick = function () { opts[o[0]] = !opts[o[0]]; b.classList.toggle('on', opts[o[0]]); };
      optRow.appendChild(b);
    });
    wrap.appendChild(optRow);

    var f1 = App.el('div', 'field');
    f1.appendChild(App.el('label', null, 'Akshar ka roop'));
    var selCase = App.el('select');
    [['none', 'Jaise hai waisa'], ['upper', 'SAB BADA'], ['lower', 'sab chhota'], ['title', 'Pehla Akshar Bada']].forEach(function (c) {
      var o = App.el('option', null, c[1]); o.value = c[0]; selCase.appendChild(o);
    });
    selCase.onchange = function () { opts.caseMode = selCase.value; };
    f1.appendChild(selCase); wrap.appendChild(f1);

    var f2 = App.el('div', 'field');
    f2.appendChild(App.el('label', null, 'Dhoondo aur badlo (optional)'));
    var rowFR = App.el('div');
    rowFR.style.cssText = 'display:flex;gap:6px';
    var inFind = App.el('input'); inFind.placeholder = 'dhoondo'; inFind.style.cssText = 'flex:1;padding:7px;border:1px solid var(--line);border-radius:8px';
    var inRepl = App.el('input'); inRepl.placeholder = 'badlo'; inRepl.style.cssText = 'flex:1;padding:7px;border:1px solid var(--line);border-radius:8px';
    rowFR.appendChild(inFind); rowFR.appendChild(inRepl);
    f2.appendChild(rowFR); wrap.appendChild(f2);

    function parseAny(txt) {
      var s2 = String(txt || '').trim();
      if (!s2) return [];
      if (s2.charAt(0) === '[' || s2.charAt(0) === '{') {
        var j = JSON.parse(s2);
        if (!Array.isArray(j)) j = [j];
        var keys = [];
        j.forEach(function (o) { if (o && typeof o === 'object' && !Array.isArray(o)) Object.keys(o).forEach(function (k) { if (keys.indexOf(k) < 0) keys.push(k); }); });
        if (keys.length) {
          var rowsJ = [keys];
          j.forEach(function (o) { rowsJ.push(keys.map(function (k) { return o && o[k] != null ? o[k] : ''; })); });
          return rowsJ;
        }
        return j.map(function (r) { return Array.isArray(r) ? r : [r]; });
      }
      return T._parseCSV ? T._parseCSV(s2) : s2.split(/\r?\n/).map(function (l) { return l.split(','); });
    }

    function transform(rows) {
      var out = rows.map(function (r) { return r.slice(); });
      if (opts.trim) out = out.map(function (r) { return r.map(function (v) { return typeof v === 'string' ? v.trim() : v; }); });
      if (opts.dropEmpty) out = out.filter(function (r) { return r.some(function (v) { return v !== '' && v != null; }); });
      if (opts.caseMode !== 'none') {
        out = out.map(function (r) {
          return r.map(function (v) {
            if (typeof v !== 'string') return v;
            if (opts.caseMode === 'upper') return v.toUpperCase();
            if (opts.caseMode === 'lower') return v.toLowerCase();
            return v.replace(/\w\S*/g, function (w2) { return w2.charAt(0).toUpperCase() + w2.slice(1).toLowerCase(); });
          });
        });
      }
      if (inFind.value) {
        var fnd = inFind.value, rep = inRepl.value;
        out = out.map(function (r) { return r.map(function (v) { return typeof v === 'string' ? v.split(fnd).join(rep) : v; }); });
      }
      if (opts.dedupe) {
        var seen = {};
        out = out.filter(function (r) {
          var k = r.join('|');
          if (seen[k]) return false;
          seen[k] = 1; return true;
        });
      }
      return out;
    }

    App.modal({
      title: 'Data import + safai (CSV / JSON)', body: wrap,
      buttons: [
        { label: 'Band karo', kind: 'ghost' },
        {
          label: 'Data daalo', kind: 'primary', onClick: function () {
            var rows;
            try { rows = parseAny(ta.value); } catch (e) { App.toast('Data padha nahi ja saka: ' + e.message, 3400); return false; }
            if (!rows || !rows.length) { App.toast('Pehle data chipkao ya file chuno'); return false; }
            rows = transform(rows);
            if (!rows.length) { App.toast('Safai ke baad kuch nahi bacha'); return false; }
            App.pushUndo();
            var s0 = App.sel, sh = App.sheet();
            var needR = s0.r + rows.length + 2, needC = s0.c + (rows[0] ? rows[0].length : 1) + 2;
            if (needR > sh.rows) sh.rows = needR + 10;
            if (needC > sh.cols) sh.cols = needC + 5;
            rows.forEach(function (row, ri) {
              row.forEach(function (v, ci) {
                var r2 = s0.r + ri, c2 = s0.c + ci;
                if (v === '' || v == null) return;
                App.setRaw(r2, c2, typeof v === 'number' ? v : String(v));
              });
            });
            App.buildGrid(); App.recalc(true); App.paintAll(); App.save();
            App.toast(rows.length + ' row aa gayi (' + (rows[0] ? rows[0].length : 0) + ' column)');
          }
        }
      ]
    });
  };

  // ---------------- #203: Goal Seek (target value wala solver) ----------------
  T.goalSeek = function () {
    var s = App.sel;
    var wrap = App.el('div');
    wrap.appendChild(App.el('p', 'hint', 'Goal Seek: ek cell ka value badal ke doosre cell ko target par pahunchao. Jaise "kis kisht par loan 5000 ho jaye".'));
    function field(id, label, val) {
      var f = App.el('div', 'field');
      f.appendChild(App.el('label', null, label));
      var inp = App.el('input');
      inp.type = 'text'; inp.id = id; inp.value = val || '';
      inp.style.cssText = 'width:100%;padding:8px;border:1px solid var(--line);border-radius:9px;font-size:13.5px';
      f.appendChild(inp); wrap.appendChild(f);
      return inp;
    }
    var inCell = field('gsInput', 'Kaunsi cell badalni hai? (yahan number aayega)', Engine.refStr(s.c, s.r));
    var tCell = field('gsTarget', 'Kaunsi cell target par aani chahiye? (formula wali)', '');
    var tVal = field('gsValue', 'Target value kya chahiye?', '0');
    App.modal({
      title: 'Goal Seek', body: wrap,
      buttons: [
        { label: 'Band karo', kind: 'ghost' },
        {
          label: 'Dhoondo', kind: 'primary', onClick: function () {
            var a1 = String(inCell.value || '').trim().toUpperCase();
            var a2 = String(tCell.value || '').trim().toUpperCase();
            var goal = Number(String(tVal.value || '').replace(/[₹,%\s]/g, ''));
            var m1 = a1.match(/^([A-Z]+)(\d+)$/), m2 = a2.match(/^([A-Z]+)(\d+)$/);
            if (!m1 || !m2) { App.toast('Cell ka address aisa likho: A1 ya B20'); return false; }
            if (!isFinite(goal)) { App.toast('Target value number honi chahiye'); return false; }
            var ic = colNum(m1[1]), ir = +m1[2], tc = colNum(m2[1]), tr = +m2[2];
            App.closeModal();
            T.runGoalSeek(ir, ic, tr, tc, goal);
          }
        }
      ]
    });
  };

  function colNum(s2) { var n = 0; for (var i = 0; i < s2.length; i++) n = n * 26 + (s2.charCodeAt(i) - 64); return n; }

  T.runGoalSeek = function (ir, ic, tr, tc, goal) {
    var sh = App.sheet();
    var cell = App.getCell(ir, ic);
    var orig = cell ? cell.raw : '';
    App.pushUndo();
    var maxIter = 80, tol = 0.0001;
    function f(x) {
      App.setRaw(ir, ic, x);
      App.recalc(true);
      var v = App.valueOf(tr, tc);
      if (!v || v.kind !== 'number') return NaN;
      return v.v;
    }
    var x0 = Number(orig);
    if (!isFinite(x0)) x0 = 1;
    var y0 = f(x0);
    if (!isFinite(y0)) { App.setRaw(ir, ic, orig); App.recalc(true); App.paintAll(); App.toast('Target cell me number nahi aata - formula check karo', 3400); return; }
    var err0 = Math.abs(y0 - goal);
    var x1 = x0 === 0 ? 1 : x0 * 1.05;
    var y1 = f(x1);
    var ok = err0 <= tol, it = 0;
    var best = { x: x0, err: err0 };
    while (!ok && it < maxIter && isFinite(y1)) {
      it++;
      var den = (y1 - y0);
      if (Math.abs(den) < 1e-12) break;
      var x2 = x1 - (y1 - goal) * (x1 - x0) / den;
      if (!isFinite(x2)) break;
      var y2 = f(x2);
      if (!isFinite(y2)) break;
      var e2 = Math.abs(y2 - goal);
      if (e2 < best.err) best = { x: x2, err: e2 };
      if (e2 <= tol) { ok = true; x1 = x2; y1 = y2; break; }
      x0 = x1; y0 = y1; x1 = x2; y1 = y2;
    }
    if (ok) {
      App.setRaw(ir, ic, Math.round(x1 * 1e6) / 1e6);
      App.recalc(true); App.paintAll(); App.save();
      App.toast('Mil gaya! ' + Engine.refStr(ic, ir) + ' = ' + (Math.round(x1 * 1000) / 1000) + ' (' + it + ' try me)', 4200);
    } else {
      App.setRaw(ir, ic, orig);
      App.recalc(true); App.paintAll();
      App.toast('Theek se nahi mila - sabse kareeb ' + Engine.refStr(ic, ir) + ' = ' + (Math.round(best.x * 1000) / 1000) + ' (error ' + (Math.round(best.err * 1000) / 1000) + '). Purana value wapas rakh diya.', 5200);
    }
  };

  // ---------------- #211: pivot / range se chart ----------------
  T.makeChartFromRange = function (rg, type, opts) {
    App.setSel(rg.r1, rg.c1, rg.r2, rg.c2);
    var d = T._chartData(rg);
    if (!d) { App.toast('Chart ke liye data nahi mila'); return; }
    App.chartIdx = null;
    var o = opts || {};
    o.rg = rg;
    T._showChart(type || 'bar', d, o);
  };

  // ---------------- #352: calculation manual / auto ----------------
  T.calcModeDialog = function () {
    var wrap = App.el('div');
    wrap.appendChild(App.el('p', 'hint', 'Auto: har badlaav par formula apne aap calculate hota hai. Manual: sirf F9 dabane par (bade file me tez rehta hai).'));
    var row = App.el('div', 'chip-row');
    ['auto', 'manual'].forEach(function (m) {
      var b = App.el('button', 'chip', m === 'auto' ? 'Auto (default)' : 'Manual (F9 se calculate)');
      if ((App.book.calcMode || 'auto') === m) b.classList.add('on');
      b.onclick = function () {
        App.book.calcMode = m;
        App.recalc(true); App.paintAll(); App.save(); App.closeModal();
        App.toast(m === 'auto' ? 'Calculation auto hai' : 'Calculation manual - F9 dabao to calculate hoga');
      };
      row.appendChild(b);
    });
    wrap.appendChild(row);
    var go = App.el('button', 'btn ghost', 'Abhi calculate karo (F9)');
    go.style.marginTop = '10px';
    go.onclick = function () { App.recalc(true); App.paintAll(); App.closeModal(); App.toast('Calculate ho gaya'); };
    wrap.appendChild(go);
    App.modal({ title: 'Calculation: auto ya manual', body: wrap, buttons: [{ label: 'Band karo', kind: 'ghost' }] });
  };

  // ---------------- #61: formula argument hint ----------------
  T.ARG_HINTS = {
    SUM: 'SUM(number1, [number2], ...) - sab numbers jodo',
    SUMIF: 'SUMIF(range, criteria, [sum_range])',
    SUMIFS: 'SUMIFS(sum_range, criteria_range1, criteria1, ...)',
    COUNT: 'COUNT(value1, [value2], ...) - sirf number gino',
    COUNTA: 'COUNTA(value1, ...) - khaali chhod ke sab gino',
    COUNTIF: 'COUNTIF(range, criteria)',
    COUNTIFS: 'COUNTIFS(range1, criteria1, ...)',
    AVERAGE: 'AVERAGE(number1, [number2], ...)',
    IF: 'IF(condition, agar_sach, agar_jhooth)',
    IFS: 'IFS(condition1, value1, condition2, value2, ...)',
    IFERROR: 'IFERROR(value, agar_error)',
    VLOOKUP: 'VLOOKUP(kya_dhoondo, kahan_dhoondo, kaunsa_column, [0 = exact])',
    HLOOKUP: 'HLOOKUP(kya_dhoondo, kahan, row_number, [0 = exact])',
    XLOOKUP: 'XLOOKUP(kya_dhoondo, kahan_dhoondo, kya_laao, [agar_na_mile])',
    MATCH: 'MATCH(kya_dhoondo, kahan, [0 = exact / 1 = bada / -1 = chhota])',
    INDEX: 'INDEX(range, row_number, [column_number])',
    ROUND: 'ROUND(number, kitne_dasamlav)',
    TEXT: 'TEXT(value, "format") - jaise TEXT(A1,"dd/mm/yyyy")',
    DATE: 'DATE(saal, mahina, din)',
    TODAY: 'TODAY() - aaj ki tareekh',
    NOW: 'NOW() - aaj ki tareekh aur time',
    LEN: 'LEN(text) - kitne akshar',
    LEFT: 'LEFT(text, [kitne_akshar])',
    RIGHT: 'RIGHT(text, [kitne_akshar])',
    MID: 'MID(text, kahan_se, kitne_akshar)',
    CONCAT: 'CONCAT(text1, [text2], ...)',
    TEXTJOIN: 'TEXTJOIN(separator, khaali_chhodo, text1, ...)',
    SUBTOTAL: 'SUBTOTAL(function_number, range) - 9 = SUM',
    PMT: 'PMT(byaaj_rate, kitni_kisht, loan_rakam)',
    STDEV: 'STDEV(number1, ...)',
    SORT: 'SORT(range, [column], [1 = chadhta / -1 = utarta])',
    FILTER: 'FILTER(range, condition)',
    UNIQUE: 'UNIQUE(range)',
    SEQUENCE: 'SEQUENCE(rows, [columns], [start], [step])'
  };

  T.updateFnHint = function (txt) {
    var el = document.getElementById('fnHint');
    if (!el) return;
    var s = String(txt || '');
    if (s.charAt(0) !== '=') { el.classList.add('hidden'); return; }
    var open = 0, last = -1;
    for (var i = 0; i < s.length; i++) {
      var ch = s.charAt(i);
      if (ch === '(') { open++; last = i; }
      else if (ch === ')') { open--; if (open < 0) { el.classList.add('hidden'); return; } }
    }
    if (open <= 0 || last < 0) { el.classList.add('hidden'); return; }
    var m = s.slice(0, last).match(/([A-Za-z][A-Za-z0-9._]*)\s*$/);
    if (!m) { el.classList.add('hidden'); return; }
    var name = m[1].toUpperCase().replace(/^_XLFN\./, '');
    var hint = T.ARG_HINTS[name];
    if (!hint) { el.classList.add('hidden'); return; }
    // kitne argument ab tak type hue (comma count at depth)
    var depth = 0, argc = 1;
    for (var j = last + 1; j < s.length; j++) {
      var cj = s.charAt(j);
      if (cj === '(') depth++;
      else if (cj === ')') depth--;
      else if (cj === ',' && depth === 0) argc++;
    }
    var parts = hint.match(/^([^(]+)\((.*)\)/);
    var html = '<b>' + name + '</b>(';
    if (parts) {
      var args = parts[2].split(/,\s*(?![^\[\]]*\])/);
      html += args.map(function (a2, i2) { return (i2 + 1 === argc) ? '<u>' + a2 + '</u>' : a2; }).join(', ');
    } else html += hint;
    html += ')';
    el.innerHTML = html;
    el.classList.remove('hidden');
  };

  // ---------------- #205: group-wise subtotal insert ----------------
  T.subtotalInsert = function () {
    var sh = App.sheet(), rg = App.range();
    if (rg.r2 - rg.r1 < 1) { App.toast('Pehle data chuno - pehli row header, neeche data', 3000); return; }
    App.pushUndo();
    var rows = [];
    for (var r = rg.r1 + 1; r <= rg.r2; r++) {
      var arr = [];
      for (var c = rg.c1; c <= rg.c2; c++) {
        var cell = App.getCell(r, c);
        arr.push(cell && cell.raw != null ? cell.raw : '');
      }
      rows.push({ raw: arr, key: App.displayText(r, rg.c1) });
    }
    var groups = [], curKey = null, startIdx = 0;
    rows.forEach(function (row, i) {
      if (row.key !== curKey) {
        if (curKey !== null) groups.push({ key: curKey, from: startIdx, to: i - 1 });
        curKey = row.key; startIdx = i;
      }
    });
    if (curKey !== null) groups.push({ key: curKey, from: startIdx, to: rows.length - 1 });
    if (groups.length < 2) { App.toast('Sirf ek group mila - column me kai group hone chahiye', 3200); return; }
    for (var rr = rg.r1 + 1; rr <= rg.r2; rr++) for (var cc = rg.c1; cc <= rg.c2; cc++) App.setRaw(rr, cc, '');
    var need = rg.r1 + rows.length + groups.length + 2;
    if (need > sh.rows) sh.rows = need + 5;
    var w = rg.r1 + 1, made = 0;
    groups.forEach(function (g) {
      var gStart = w;
      for (var i = g.from; i <= g.to; i++) {
        for (var c3 = 0; c3 < rows[i].raw.length; c3++) App.setRaw(w, rg.c1 + c3, rows[i].raw[c3]);
        w++;
      }
      var gEnd = w - 1;
      App.setRaw(w, rg.c1, 'Jod: ' + g.key);
      var st = App.ensureStyle(w, rg.c1); st.b = true;
      for (var c4 = rg.c1 + 1; c4 <= rg.c2; c4++) {
        var anyNum = false;
        for (var gi = g.from; gi <= g.to; gi++) {
          var rv = rows[gi].raw[c4 - rg.c1];
          if (typeof rv === 'number') { anyNum = true; break; }
          var rs = String(rv == null ? '' : rv).replace(/[,\s₹%]/g, '').trim();
          if (rs !== '' && isFinite(Number(rs))) { anyNum = true; break; }
        }
        if (anyNum) {
          App.setRaw(w, c4, '=SUM(' + Engine.refStr(c4, gStart) + ':' + Engine.refStr(c4, gEnd) + ')');
          var st2 = App.ensureStyle(w, c4); st2.b = true;
        }
      }
      w++; made++;
    });
    App.buildGrid(); App.recalc(); App.paintAll(); App.save();
    App.toast(made + ' group ke jod (subtotal) lag gaye');
  };

})();


/* ===== tour.js ===== */
/* Sheetzy - chhota guided tour (Hinglish). 1.89.0: kam steps, Skip + Peeche, saaf highlight */
(function () {
  'use strict';
  var App = window.App;
  var Tour = window.Tour = {};

  var STEPS = [
    {
      title: '1/4 - Cell me likho',
      text: 'Kisi bhi cell par <b>tap</b> karo aur seedha likho. <b>Enter</b> dabao to neeche wale cell par chala jayega.',
      sel: '#gridBody tr:nth-child(1) td:nth-child(2)',
      tip: 'Yahan likho'
    },
    {
      title: '2/4 - Jod nikalo',
      text: 'Upar <b>fx</b> box me <b>=SUM(A1:A10)</b> likho - A1 se A10 ka total turant aa jayega.',
      sel: '.formula-bar',
      tip: 'Formula yahan'
    },
    {
      title: '3/4 - Mota, rang, rupaya',
      text: 'Yahan se ek tap me <b>mota</b>, <b>rang</b> ya <b>₹ rupaya</b> laga do. Jo chuno, wahi cell par lagta hai.',
      sel: '#toolbar',
      tip: 'Ek tap me rang-roop'
    },
    {
      title: '4/4 - Save karo',
      text: 'Kaam apne aap save hota hai. <b>Menu</b> se <b>Save (.szy)</b> karke file phone me rakh lo; <b>Excel</b> se .xlsx ban jati hai.',
      sel: '#menuBtn',
      tip: 'Save yahan se'
    }
  ];

  var idx = 0, layer = null;

  Tour.start = function () {
    layer = App.$('#tourLayer');
    layer.classList.remove('hidden');
    layer.innerHTML = '';
    idx = 0;
    App.book.tourDone = true;
    App.save();
    render();
  };

  Tour.stop = function () {
    if (layer) { layer.classList.add('hidden'); layer.innerHTML = ''; }
  };

  function render() {
    if (!layer) return;
    var st = STEPS[idx];
    var target = st.sel ? document.querySelector(st.sel) : null;
    layer.innerHTML = '';
    var spot = App.el('div', 'spot');
    var r = target ? target.getBoundingClientRect() : null;
    if (r && r.width) {
      var pad = 6;
      spot.style.left = Math.max(2, r.left - pad) + 'px';
      spot.style.top = Math.max(2, r.top - pad) + 'px';
      spot.style.width = Math.min(window.innerWidth - 4, r.width + pad * 2) + 'px';
      spot.style.height = Math.min(window.innerHeight - 4, r.height + pad * 2) + 'px';
    } else {
      spot.style.left = '10%'; spot.style.top = '30%'; spot.style.width = '80%'; spot.style.height = '18%';
    }
    layer.appendChild(spot);

    var sTop = parseFloat(spot.style.top) || 0, sH = parseFloat(spot.style.height) || 0, sLeft = parseFloat(spot.style.left) || 0;
    var tip = App.el('div', 'tour-tip', st.tip || 'Yahan');
    // 1.89.1: spot screen ke upar wale hisse me ho to label uske NEECHE rakho, warna header/logo dhak jata hai
    var tipAbove = (sTop >= window.innerHeight * 0.25);
    tip.style.top = (tipAbove ? (sTop - 32) : (sTop + sH + 8)) + 'px';
    tip.style.left = Math.min(Math.max(6, sLeft), Math.max(6, window.innerWidth - 180)) + 'px';
    layer.appendChild(tip);

    var card = App.el('div', 'tour-card');
    card.appendChild(App.el('h3', null, st.title));
    var p = App.el('p'); p.innerHTML = st.text; card.appendChild(p);
    if ((sTop + sH / 2) > window.innerHeight * 0.55) { card.style.top = '14px'; card.style.bottom = 'auto'; }

    var nav = App.el('div', 'tour-nav');
    var dots = App.el('div', 'tour-dots');
    STEPS.forEach(function (_, i) { dots.appendChild(App.el('i', i === idx ? 'on' : '')); });
    nav.appendChild(dots);

    var btns = App.el('div'); btns.style.display = 'flex'; btns.style.gap = '6px';
    var skip = App.el('button', 'btn ghost', 'Skip');
    skip.onclick = function () { Tour.stop(); };
    btns.appendChild(skip);
    if (idx > 0) {
      var back = App.el('button', 'btn ghost', 'Peeche');
      back.onclick = function () { idx--; render(); };
      btns.appendChild(back);
    }
    var next = App.el('button', 'btn primary', idx === STEPS.length - 1 ? 'Ho gaya' : 'Aage');
    next.onclick = function () {
      if (idx === STEPS.length - 1) { Tour.stop(); App.toast('Tour poora - ab shuru karo!'); return; }
      idx++; render();
    };
    btns.appendChild(next);
    nav.appendChild(btns);
    card.appendChild(nav);
    layer.appendChild(card);
  }

  window.addEventListener('resize', function () { if (layer && !layer.classList.contains('hidden')) render(); });
})();
