import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const read = path => readFile(new URL(path, root), 'utf8');
const [app, accounts, entry, adapter, manifest] = await Promise.all([
  'server/app.mjs', 'server/accounts.mjs',
  'apps-script/entry.js', 'apps-script/adapter.js', 'apps-script/appsscript.json'
].map(read));

function replace(source, before, after) {
  if (typeof before === 'string' ? !source.includes(before) : !before.test(source)) {
    throw new Error('Trecho esperado ausente: ' + before);
  }
  return source.replace(before, after);
}

// SpreadsheetApp é síncrono. O app Node conserva a fila assíncrona.
// No Apps Script, o ponto de entrada mantém um ScriptLock durante toda a operação.
const stripModules = source => source.replace(/^import .*\r?\n/gm, '').replace(/^export /gm, '');
const synchronous = source => source.replace(/\basync\s*(?=function\b|\()/g, '').replace(/\bawait /g, '');
let core = stripModules(app);
core = replace(core, /  let lock=Promise\.resolve\(\);[\s\S]*?  const assigned=/,
  '  const runExclusive = callback => callback();\n  const assigned=');
core = replace(core, /  function throttle\(key,limit\)\{[\s\S]*?\n  \}/, '');
core = replace(core, 'attempts.delete(`account|${key}`);', 'clearThrottle(`account|${key}`);');
core = replace(core, 'structuredClone(database)', 'JSON.parse(JSON.stringify(database))');
core = replace(core, /const label = new Intl[^;]+;/, 'const label = monthLabel(year, month);');
core = replace(core, /  const pieces=new Intl[^\n]+\n  const parts=[^\n]+/,
  '  const parts = clockParts(timestamp, timezone);');
core = replace(core, "randomBytes(32).toString('base64url')", 'newSessionToken()');

let auth = stripModules(accounts);
auth = replace(auth, 'const derive = promisify(scrypt);', '');
auth = replace(auth, /const digest = [^\n]+/, 'const digest = value => bytesToHex(sha256(utf8(value)));');
auth = replace(auth, "randomBytes(16).toString('hex')", "Utilities.getUuid().replace(/-/g, '')");
auth = replace(auth, 'randomBytes(16)', 'Utilities.getUuid().replace(/-/g, \'\')');
auth = replace(auth, "salt.toString('hex')", 'salt');
auth = replace(auth, /await derive\(value,salt,32,options\)/, 'deriveKey(value, salt)');
auth = replace(auth, "key.toString('hex')", 'bytesToHex(key)');
auth = replace(auth, /await derive\(value,Buffer\.from\(salt,'hex'\),32,options\)/, 'deriveKey(value, salt)');
auth = replace(auth, "timingSafeEqual(computed,Buffer.from(key,'hex'))", 'sameKey(computed, hexToBytes(key))');

const endpoints = `
function doGet() {
  return respostaJson_({ ok: true, service: 'cerimoniais' });
}
function doPost(evento) {
  return respostaJson_(cerimoniais.handlePost(evento));
}
function respostaJson_(value) {
  return ContentService.createTextOutput(JSON.stringify(value))
    .setMimeType(ContentService.MimeType.JSON);
}
function prepararPlanilha() {
  return cerimoniais.prepare();
}
`;
const { outputFiles: [bundle] } = await build({
  stdin: {
    contents: [adapter, synchronous(auth), synchronous(core), entry].join('\n'),
    resolveDir: fileURLToPath(root)
  },
  bundle: true,
  write: false,
  format: 'iife',
  globalName: 'cerimoniais',
  target: 'es2020',
  footer: { js: endpoints }
});
const output = new URL('apps-script/dist/', root);
await mkdir(output, { recursive: true });
await Promise.all([
  ['Code.gs', bundle.text], ['appsscript.json', manifest]
].map(([file, content]) => writeFile(new URL(file, output), content)));
console.log('Arquivos do Apps Script gerados em apps-script/dist.');
