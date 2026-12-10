import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { hashPassword, verifyPassword } from '../server/accounts.mjs';

const headings = ['Nome', 'WhatsApp com DDD', 'Senha inicial'];
const admin = ['Coord Teste', '11912345678', '0420'];
const member = ['Servidor Teste', '', await hashPassword('Escala-123')];
const sheets = new Map([['Página1', []]]);
const properties = new Map([['APP_PERIOD', '2099-01']]);
let locked = false;
let activeSpreadsheet;

const spreadsheet = {
  getId: () => 'demo',
  insertSheet(name) {
    sheets.set(name, []);
    return this.getSheetByName(name);
  },
  getSheetByName(name) {
    const rows = sheets.get(name);
    if (!rows) return null;
    return {
      getMaxRows: () => 1000,
      getLastRow: () => rows.length,
      hideSheet() {},
      getRange(row, column, count = 1, width = 1) {
        function values() {
          return Array.from({ length: count }, (_, index) => Array.from({ length: width },
            (_, offset) => rows[row + index - 1]?.[column + offset - 1] ?? ''));
        }
        return {
          getValues: values,
          getDisplayValues: values,
          setNumberFormat() { return this; },
          setValue(value) { this.setValues([[value]]); },
          setValues(next) {
            assert.equal(locked, true);
            next.forEach((items, index) => {
              const target = rows[row + index - 1] ??= [];
              items.forEach((item, offset) => { target[column + offset - 1] = item; });
            });
          }
        };
      }
    };
  }
};

const environment = {
  console,
  ContentService: {
    MimeType: { JSON: 'json' },
    createTextOutput: text => ({ setMimeType: () => text })
  },
  Utilities: {
    getUuid: randomUUID,
    newBlob: text => ({ getBytes: () => Buffer.from(text) }),
    DigestAlgorithm: { SHA_256: 'sha256' },
    computeDigest: (algorithm, text) => createHash(algorithm).update(text).digest(),
    base64EncodeWebSafe: bytes => Buffer.from(bytes).toString('base64url'),
    formatDate: () => '2098 12 30 12 00'
  },
  Session: { getTemporaryActiveUserKey: () => 'visitor' },
  PropertiesService: {
    getScriptProperties: () => ({
      getProperty: key => properties.get(key),
      setProperty: (key, value) => properties.set(key, value)
    })
  },
  SpreadsheetApp: {
    getActiveSpreadsheet: () => activeSpreadsheet,
    openById(id) {
      assert.equal(id, 'demo');
      return spreadsheet;
    },
    flush() {}
  },
  LockService: {
    getScriptLock: () => ({
      tryLock() {
        assert.equal(locked, false);
        locked = true;
        return true;
      },
      releaseLock() { locked = false; }
    })
  }
};

const server = await readFile(new URL('dist/Code.gs', import.meta.url), 'utf8');
runInNewContext(server, environment);
assert.equal(JSON.parse(environment.doGet()).service, 'cerimoniais');
assert.equal(JSON.parse(environment.doPost({ postData: { contents: '{' } })).status, 400);
const solicitar = (path, token, body) => JSON.parse(environment.doPost({
  postData: { contents: JSON.stringify({ path, token, body:path==='/action' ? {...body,payload:{periodId:'2099-01',...body.payload}} : body }) }
}));
assert.equal(solicitar('/state', '', null).status, 503);
assert.throws(() => environment.prepararPlanilha(), /Abra o Apps Script/);
activeSpreadsheet = spreadsheet;
environment.prepararPlanilha();
for (const name of ['Coordenadores', 'Cerimoniários']) {
  assert.deepEqual(Array.from(sheets.get(name)[0]), headings);
}
assert.ok(sheets.has('_App'));
assert.deepEqual(sheets.get('Página1'), []);
sheets.get('Coordenadores').push(admin);
sheets.get('Cerimoniários').push(member);
environment.prepararPlanilha();
assert.equal(await verifyPassword('0420', admin[2]), true);
const hash = admin[2];
environment.prepararPlanilha();
assert.equal(admin[2], hash);
assert.equal(locked, false);

assert.equal(solicitar('/state', '', null).status, 401);
assert.equal(solicitar('/login', '', { name: member[0], password: 'incorreta' }).status, 401);
const login = solicitar('/login', '', { name: member[0], password: 'Escala-123' }).data;
assert.equal(login.account.admin, false);
assert.match(login.token, /^[\w-]{43}$/);
assert.equal(login.period.label, 'janeiro de 2099');
const id = login.period.masses[0].id;
const coordinator = solicitar('/login', '', { name: admin[0], password: '0420' }).data;
assert.equal(solicitar('/action', login.token, { action: 'join-mass', payload: { id } }).status,409);
assert.ok(solicitar('/action',coordinator.token,{action:'signup-window',payload:{start:'2098-12-30'}}).data);
assert.equal(solicitar('/action', login.token, { action: 'assign', payload: {} }).status, 403);
const action = solicitar('/action', login.token, { action: 'join-mass', payload: { id } });
assert.equal(action.data.state.assignments[id][0], member[0]);
const registration={action:'register',payload:{name:'Novo Servidor',role:'Cerimoniários',phone:'',password:'01234'}};
assert.equal(solicitar('/action',login.token,registration).status,403);
assert.ok(solicitar('/action',coordinator.token,registration).data);
assert.equal(solicitar('/action',coordinator.token,registration).status,409);
assert.ok(solicitar('/login','',{name:'Novo Servidor',password:'01234'}).data);
assert.equal(solicitar('/state',coordinator.token,null).data.state.assignments[id][0], member[0]);
assert.ok(coordinator.state.contacts[admin[0]]);
assert.equal(login.state.contacts[admin[0]], undefined);
assert.ok(solicitar('/logout', login.token, null).data);
assert.equal(solicitar('/state', login.token, null).status, 401);
assert.equal(locked, false);

const html = await readFile(new URL('../docs/index.html', import.meta.url), 'utf8');
const script = await readFile(new URL('../docs/live.js', import.meta.url), 'utf8');
const api = 'https://script.google.com/macros/s/test/exec';
const initialScript = html.match(/<script>([\s\S]*?)<\/script>/)[1];
const client = {
  window: { CERIMONIAIS_API: api },
  AbortSignal,
  async fetch(url, options) {
    assert.equal(url, api);
    assert.equal(options.method, 'POST');
    assert.equal(options.credentials, 'omit');
    assert.equal(options.headers['Content-Type'], 'text/plain;charset=UTF-8');
    return { ok: true, json: async () => JSON.parse(environment.doPost({
      postData: { contents: options.body }
    })) };
  },
  document: {
    querySelector: () => ({ innerHTML: '', addEventListener() {} }),
    addEventListener() {}
  },
  setInterval() {}
};
runInNewContext(initialScript + '\n' + script, client);
const response = await runInNewContext('request("/login", {name: "Servidor Teste", password: "Escala-123"})', client);
assert.equal(response.account.name, member[0]);
console.log('Apps Script: preparação, autenticação, papéis, ações, persistência e integração da interface validados.');
