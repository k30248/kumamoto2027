// Just enough of Google's services to run Code.gs on a computer.
import vm from 'node:vm';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
export function load({ standalone = false } = {}) {
  const rows = [], p = {}, c = {};
  const S = {
    getLastRow: () => rows.length, getLastColumn: () => Math.max(0, ...rows.map((r) => r.length)),
    appendRow: (r) => { if (r.some((x) => String(x).length > 50000)) throw Error('cell too long'); rows.push(r); },
    deleteRows: (a, n) => rows.splice(a - 1, n),
    getRange: (a, b, h, w) => ({ getValues: () => { if (h < 1 || w < 1) throw Error('range'); return rows.slice(a - 1, a - 1 + h).map((r) => Array.from({ length: w }, (_, i) => r[b - 1 + i] ?? '')); } }),
  };
  const made = [], book = { getSheetByName: () => S, getId: () => 'bk' };
  const P = { getProperty: (k) => p[k] ?? null, setProperty: (k, v) => { if (String(v).length > 9000) throw Error('prop too long'); p[k] = String(v); }, setProperties: (o) => Object.assign(p, o) };
  const g = {
    console, SpreadsheetApp: { getActiveSpreadsheet: () => (standalone ? null : book), create: () => { made.push(1); return book; }, openById: (id) => { if (id !== 'bk') throw Error('id'); return book; }, flush() {} },
    PropertiesService: { getScriptProperties: () => P },
    CacheService: { getScriptCache: () => ({ get: (k) => c[k] ?? null, put: (k, v) => { if (v.length > 100000) throw Error('big'); c[k] = v; }, remove: (k) => delete c[k] }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    ContentService: { MimeType: { JSON: 1 }, createTextOutput: (t) => ({ t, setMimeType() { return this; } }) },
    Utilities: { DigestAlgorithm: {}, Charset: {}, getUuid: randomUUID, computeDigest: (_, s) => createHash('sha256').update(s).digest(), base64Encode: (b) => b.toString('base64') },
  };
  vm.createContext(g);
  vm.runInContext(readFileSync(new URL('../apps-script/Code.gs', import.meta.url), 'utf8'), g);
  const post = (o) => JSON.parse(g.doPost({ postData: { contents: typeof o === 'string' ? o : JSON.stringify(o) } }).t);
  return { post, made, rows, props: p, cache: c };
}
