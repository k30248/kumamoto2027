// Talks to the Google Sheet through Apps Script. The preview build swaps this file out.
import { API } from './config.js';
export const demo = false;
let token = '';
export const setToken = (t) => { token = t || ''; };
export async function call(path, body = {}) {
  const fail = (code, data) => Object.assign(new Error(code), { code, data });
  if (!API) throw fail('config');
  let data;
  try {
    // text/plain avoids a CORS preflight, which Apps Script cannot answer.
    const r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ ...body, path, token }) });
    data = await r.json();
  } catch { throw fail('net'); }
  if (data.error) throw fail(data.error, data);
  return data;
}
