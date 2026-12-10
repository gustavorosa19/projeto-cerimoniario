import { randomBytes, scrypt, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';

const derive = promisify(scrypt);
const options = {N:32768,r:8,p:3,maxmem:64*1024*1024};
export const hashPattern = /^scrypt\$([\da-f]{32})\$([\da-f]{64})$/;
export const activationPattern = /^activate\$[a-f0-9]{64}$/;
export const personalPattern = /^(scrypt\$[a-f0-9]{32}\$[a-f0-9]{64})\$recover\$([a-f0-9]{64})$/;
export const preparedCredential = value => hashPattern.test(value) || activationPattern.test(value) || personalPattern.test(String(value).split('|')[0]);
export const secretCode = () => randomBytes(16).toString('hex');
const dummy = `scrypt${'$'}${'0'.repeat(32)}${'$'}${'0'.repeat(64)}`;
export const normalize = name => String(name ?? '').trim().normalize('NFC').toLocaleLowerCase('pt-BR');
export const digest = value => createHash('sha256').update(value).digest('hex');
export const validPassword = value => typeof value === 'string' && value.length >= 4 && value.length <= 128;
export function whatsappNumber(value){
  const cleaned = String(value ?? '').trim();
  if (!/^[+\d()\s-]+$/.test(cleaned)) return '';
  const digits = cleaned.replace(/\D/g,'');
  const national = digits.length > 11 || cleaned.startsWith('+') ? (digits.startsWith('55') ? digits.slice(2) : '') : digits;
  return /^[1-9]\d[2-9]\d{7,8}$/.test(national) ? `55${national}` : '';
}
export async function hashPassword(value){
  const salt = randomBytes(16);
  const key = await derive(value,salt,32,options);
  return `scrypt$${salt.toString('hex')}$${key.toString('hex')}`;
}
export async function verifyPassword(value,hash){
  if (!validPassword(value)) return false;
  const provided = hashPattern.exec(hash || '');
  const [,salt,key] = provided || hashPattern.exec(dummy);
  const computed = await derive(value,Buffer.from(salt,'hex'),32,options);
  return timingSafeEqual(computed,Buffer.from(key,'hex')) && Boolean(provided);
}
export const accountSheets = ['Coordenadores','Cerimoniários','Guardiãs','Coroinhas/Acólitos'];
export const accountHeadings = ['Nome', 'WhatsApp com DDD', 'Senha inicial'];
export const activationHeading = 'Código de ativação (primeiro acesso)';
export const registrationHeadings = sheet => [...accountHeadings,sheet===accountSheets[3] ? 'Função' : '',activationHeading];

export const limits={'Cerimoniários':2,'Guardiãs':2,'Coroinhas':4,'Acólitos':4};
// Keys come from the coordinators sheet, including names used before full-name login.
const coordinatorNames=new Map([
  ['gustavo rosa','gustavo da silva rosa'],
  ['gabriel mendes','gabriel mendes teixeira'],
  ['eric','eric bruno de figueredo lisboa'],
  ['sarah maria','sarah maria de sousa'],
  ['mayara dos santos','mayara dos santos rodrigues']
]);
function coordinatorProfile(key){
  const name=coordinatorNames.get(key) || key;
  const generalAdmin=name==='gustavo da silva rosa';
  const guardian=['sarah maria de sousa','mayara dos santos rodrigues'].includes(name);
  const eric=name==='eric bruno de figueredo lisboa';
  const ceremonies=generalAdmin || eric || ['gabriel mendes teixeira','victor gabriel paulo gomes'].includes(name);
  const manages=eric || ['kelly','naielly alves'].includes(name) ? ['Coroinhas','Acólitos'] : guardian ? ['Guardiãs'] : ['Cerimoniários'];
  return {generalAdmin,manages,role:guardian ? 'Guardiãs' : ceremonies ? 'Cerimoniários' : null};
}
export function validAccountName(name){
  return /^[\p{L}\p{M}\p{N}][\p{L}\p{M}\p{N} .’'\-]{0,98}$/u.test(name) && !['admin','constructor','prototype'].includes(normalize(name));
}
export function parseAccounts(tabs,{requireCoordinator=true}={}){
  const accounts = [];
  const seen = new Set();
  for (const [index,rows] of tabs.entries()){
    const sheet = accountSheets[index];
    if (index>=2 && !rows.some(row=>row.some(Boolean))) continue;
    if (accountHeadings.some((heading,column)=>rows[0]?.[column]!==heading)) throw new Error(`Confira os três cabeçalhos da aba ${sheet}.`);
    for (let i=1;i<rows.length;i++){
      const [rawName='',rawPhone='',password=''] = rows[i].map(String);
      const name = rawName.trim().normalize('NFC');
      if (!name && !rawPhone && !password) continue;
      const key = normalize(name);
      const location = `${sheet}, linha ${i+1}`;
      if (!validAccountName(name)) throw new Error(`Nome inválido em ${location}.`);
      const profile=index===0 ? coordinatorProfile(key) : {generalAdmin:false,manages:[],role:sheet};
      let role=profile.role;
      if (index===3){
        const value=normalize(rows[i][3]);
        if (!['coroinha','coroinhas','acólito','acolito','acólitos','acolitos'].includes(value)) throw new Error('Informe Coroinha ou Acólito na coluna D de '+location);
        role=value.startsWith('c') ? 'Coroinhas' : 'Acólitos';
      }
      const coordinator=accounts.find(person=>person.admin && person.key===key);
      if (index && coordinator && !coordinator.secondary){
        coordinator.secondary={sheet,row:i+1,password};
        if (!coordinator.phone && rawPhone){
          coordinator.phone=whatsappNumber(rawPhone);
          coordinator.contactSheet=sheet;
          coordinator.contactRow=i+1;
        }
        continue;
      }
      if (seen.has(key)) throw new Error(`Nome duplicado em ${location}.`);
      seen.add(key);
      const phone = whatsappNumber(rawPhone);
      if (rawPhone.trim() && !phone) throw new Error(`WhatsApp inválido em ${location}.`);
      if (password && !preparedCredential(password) && !validPassword(password)) throw new Error(`Use uma senha inicial de 4 a 128 caracteres em ${location}.`);
      const [credential,loginName=name]=personalPattern.test(password.split('|')[0]) ? password.split('|') : [password];
      if (loginName!==name && (!personalPattern.test(credential) || !validAccountName(loginName))) throw new Error('Nome de acesso inválido em '+location);
      accounts.push({name,key,loginName,phone,password:credential,...profile,role,admin:index===0,sheet,row:i+1});
    }
  }
  if (new Set(accounts.map(person=>normalize(person.loginName))).size!==accounts.length) throw new Error("Há nomes de acesso duplicados na planilha.");
  if (requireCoordinator && !accounts.some(account=>account.admin)) throw new Error('Cadastre pelo menos um coordenador.');
  return accounts;
}
