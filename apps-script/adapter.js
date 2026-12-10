import { scrypt } from '@noble/hashes/scrypt.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js';

function utf8(value) {
  return Uint8Array.from(Utilities.newBlob(value).getBytes());
}

function deriveKey(password, salt) {
  return scrypt(utf8(password), hexToBytes(salt), { ...options, dkLen: 32 });
}

function sameKey(left, right) {
  let difference = 0;
  for (let index = 0; index < left.length; index++) difference |= left[index] ^ right[index];
  return difference === 0;
}

function newSessionToken() {
  const bytes = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid() + Utilities.getUuid()
  );
  return Utilities.base64EncodeWebSafe(bytes).replace(/=+$/, '');
}

function monthLabel(year, month) {
  const names = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
    'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  return names[month - 1] + ' de ' + year;
}

function clockParts(timestamp, timezone) {
  const [year, month, day, hour, minute] = Utilities
    .formatDate(new Date(timestamp), timezone, 'yyyy MM dd HH mm').split(' ').map(Number);
  return { year, month, day, hour, minute };
}

function throttle(key, limit) {
  const properties = PropertiesService.getScriptProperties();
  const now = Date.now();
  const records = JSON.parse(properties.getProperty('LOGIN_ATTEMPTS') || '{}');
  for (const id of Object.keys(records)) {
    if (records[id][1] <= now) delete records[id];
  }
  const id = digest(key);
  const record = records[id] || [0, now + 15 * 60 * 1000];
  if (record[0] >= limit || Object.keys(records).length >= 90) {
    throw new UserError('Muitas tentativas. Tente novamente em 15 minutos.', 429);
  }
  record[0]++;
  records[id] = record;
  properties.setProperty('LOGIN_ATTEMPTS', JSON.stringify(records));
}

function clearThrottle(key) {
  const properties = PropertiesService.getScriptProperties();
  const records = JSON.parse(properties.getProperty('LOGIN_ATTEMPTS') || '{}');
  delete records[digest(key)];
  properties.setProperty('LOGIN_ATTEMPTS', JSON.stringify(records));
}

function spreadsheetStore(spreadsheet) {
  function sheet(name) {
    const tab = spreadsheet.getSheetByName(name);
    if (!tab) throw new Error('A aba ' + name + ' não existe.');
    return tab;
  }

  return {
    prepareAccountSheets() {
      for (const name of accountSheets) {
        const tab = spreadsheet.getSheetByName(name) || spreadsheet.insertSheet(name);
        if (tab.getLastRow() !== 0) {
          const heading=tab.getRange(1,5);
          if (!heading.getDisplayValues()[0][0]) heading.setValue(activationHeading);
          continue;
        }
        const headers=registrationHeadings(name);
        tab.getRange(1, 1, 1, headers.length).setValues([headers]);
        tab.getRange(2, 2, tab.getMaxRows() - 1, 2).setNumberFormat('@');
      }
    },
    accounts() {
      return accountSheets.map(name => {
        const tab = sheet(name);
        return tab.getRange(1, 1, Math.max(1, tab.getLastRow()), name===accountSheets[3] ? 4 : 3).getDisplayValues();
      });
    },
    prepareStateSheet() {
      const tab = spreadsheet.getSheetByName('_App') || spreadsheet.insertSheet('_App');
      const rows = tab.getMaxRows();
      if (rows < 501) tab.insertRowsAfter(rows, 501 - rows);
      tab.hideSheet();
    },
    readState() {
      const chunks = sheet('_App').getRange(2, 1, 500, 1).getValues().flat().filter(Boolean);
      if (!chunks.length) return null;
      return JSON.parse((chunks[0].startsWith('~') ? chunks.map(chunk => chunk.slice(1)) : chunks).join(''));
    },
    writeState(state) {
      const chunks = JSON.stringify(state).match(/[\s\S]{1,12000}/gu);
      if (chunks.length > 500) throw new Error('Limite de armazenamento da aba _App excedido.');
      const values = Array.from({ length: 500 }, (_, index) => [
        index < chunks.length ? '~' + chunks[index] : ''
      ]);
      sheet('_App').getRange(2, 1, 500, 1).setValues(values);
    },
    appendAccount(name,row,headers){
      const tab=sheet(name);
      const last=tab.getLastRow();
      const values=last ? [row] : [headers,row];
      if (last && !tab.getRange(1,5).getDisplayValues()[0][0]) tab.getRange(1,5).setValue(activationHeading);
      tab.getRange(last ? last+1 : 2,5).setNumberFormat('@');
      tab.getRange(last+1,1,values.length,row.length).setValues(values);
    },
    writePhone(name, row, phone) {
      sheet(name).getRange(row, 2).setNumberFormat('@').setValue(phone);
    },
    writePassword(name, row, hash) {
      sheet(name).getRange(row, 3).setValue(hash);
    }
  };
}
