import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { hashPassword, verifyPassword } from '../server/accounts.mjs';

const headings = ['Nome', 'WhatsApp com DDD', 'Senha inicial'];
const admin = ['Gustavo da Silva Rosa', '11912345678', '0420'];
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
  assert.deepEqual(Array.from(sheets.get(name)[0]), [...headings,'','Código de ativação (primeiro acesso)']);
}
assert.ok(sheets.has('_App'));
assert.deepEqual(sheets.get('Página1'), []);
sheets.get('Coordenadores').push(admin);
sheets.get('Coordenadores').push(['Outro Coordenador','','']);
sheets.get('Cerimoniários').push(member);
environment.prepararPlanilha();
assert.equal(await verifyPassword('0420', admin[2]), true);
const sheetAccount=sheets.get('Coordenadores')[2];
const sheetCode=sheetAccount[4];
assert.ok(sheetCode);
const hash = admin[2];
environment.prepararPlanilha();
assert.equal(admin[2], hash);
assert.equal(locked, false);

assert.equal(solicitar('/state', '', null).status, 401);
assert.equal(solicitar('/login', '', { name: member[0], password: 'incorreta' }).status, 401);
assert.deepEqual(solicitar('/login','',{name:member[0],password:'Escala-123'}).data,{setup:true,activation:false});
const update=(name,mode,extra)=>solicitar('/password','',{name,mode,...extra});
assert.ok(update(member[0],'setup',{password:'Escala-123',newPassword:'Minha-escala'}).data.recoveryCode);
assert.ok(update(admin[0],'setup',{password:'0420',newPassword:'Minha-coordenação'}).data.recoveryCode);
const login = solicitar('/login', '', { name: member[0], password: 'Minha-escala' }).data;
assert.equal(login.account.admin, false);
assert.match(login.token, /^[\w-]{43}$/);
assert.equal(login.period.label, 'janeiro de 2099');
const id = login.period.masses[0].id;
const coordinator = solicitar('/login', '', { name: admin[0], password: 'Minha-coordenação' }).data;
assert.equal(solicitar('/action', login.token, { action: 'join-mass', payload: { id } }).status,409);
assert.ok(solicitar('/action',coordinator.token,{action:'signup-window',payload:{start:'2098-12-30'}}).data);
assert.equal(solicitar('/action', login.token, { action: 'assign', payload: {} }).status, 403);
const action = solicitar('/action', login.token, { action: 'join-mass', payload: { id } });
assert.equal(action.data.state.assignments[id][0], member[0]);
const registration={action:'register',payload:{name:'Novo Servidor',role:'Cerimoniários',phone:'',password:'01234'}};
assert.equal(solicitar('/action',login.token,registration).status,403);
const activationCode=solicitar('/action',coordinator.token,registration).data.activationCode;
assert.ok(activationCode);
assert.equal(sheets.get('Cerimoniários').find(row=>row[0]==='Novo Servidor')[4],activationCode);
assert.equal(solicitar('/action',coordinator.token,registration).status,409);
assert.equal(sheetCode,sheetAccount[4]);
assert.ok(update(sheetAccount[0],'setup',{password:'1234',code:sheetCode,newPassword:'Senha coordenação'}).data.recoveryCode);
const newName='Novo Servidor';
assert.deepEqual(solicitar('/login','',{name:newName,password:'1234'}).data,{setup:true,activation:true});
const setup={password:'1234',newPassword:'Senha pessoal',fullName:'Nome Completo'};
assert.equal(update(newName,'setup',{...setup,code:'errado'}).status,403);
const recovery=update(newName,'setup',{...setup,code:activationCode}).data.recoveryCode;
assert.ok(!JSON.stringify([...sheets.values()]).includes(recovery));
const full=setup.fullName;
const signed=solicitar('/login','',{name:full,password:setup.newPassword}).data.token;
assert.ok(signed);
assert.equal(solicitar('/login','',{name:newName,password:setup.newPassword}).status,401);
const rotated=update(full,'recover',{code:recovery,newPassword:'Senha recuperada'}).data.recoveryCode;
assert.ok(rotated && rotated!==recovery);
assert.equal(solicitar('/state',signed,null).status,401);
assert.equal(update(full,'recover',{code:recovery,newPassword:'Inválida'}).status,403);
assert.ok(update(full,'change',{password:'Senha recuperada',newPassword:'Nova senha pessoal'}).data.recoveryCode);
environment.prepararPlanilha();
assert.ok(solicitar('/login','',{name:full,password:'Nova senha pessoal'}).data.token);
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
const response = await runInNewContext('request("/login", {name: "Servidor Teste", password: "Minha-escala"})', client);
assert.equal(response.account.name, member[0]);
console.log('Apps Script: preparação, autenticação, papéis, ações, persistência e integração da interface validados.');
