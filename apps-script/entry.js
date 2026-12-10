function withSheetLock(callback) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) throw new UserError('O aplicativo está ocupado. Tente novamente.', 503);
  try {
    return callback();
  } finally {
    try {
      SpreadsheetApp.flush();
    } finally {
      lock.releaseLock();
    }
  }
}

export function prepare() {
  // O Apps Script só disponibiliza a planilha ativa em execuções vinculadas ao editor.
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  if (!spreadsheet) throw new Error('Abra o Apps Script a partir da planilha de cadastro.');
  return withSheetLock(() => {
    const properties = PropertiesService.getScriptProperties();
    createPeriod(properties.getProperty('APP_PERIOD') || '2027-01');
    const store = spreadsheetStore(spreadsheet);
    store.prepareAccountSheets();
    const accounts = parseAccounts(store.accounts(), { requireCoordinator: false });
    store.prepareStateSheet();
    for (const account of accounts.flatMap(person=>person.secondary ? [person,person.secondary] : [person])) {
      if ((!account.password || account.password==='1234') && account.key){
        const code=secretCode();
        spreadsheet.getSheetByName(account.sheet).getRange(account.row,5).setNumberFormat('@').setValue(code);
        store.writePassword(account.sheet,account.row,'activate$'+digest(code));
      } else if (account.password && !preparedCredential(account.password)) {
        store.writePassword(account.sheet, account.row, hashPassword(account.password));
      }
    }
    SpreadsheetApp.flush();
    properties.setProperty('SHEET_ID', spreadsheet.getId());
    if (accounts.some(account => account.admin)) {
      console.log(accounts.length + ' contas validadas.');
    } else {
      console.log('Abas e cabeçalhos prontos. Cadastre um coordenador e execute prepararPlanilha novamente.');
    }
  });
}

export function handlePost(event) {
  const raw = event?.postData?.contents;
  if (typeof raw !== 'string' || raw.length > 16000) {
    return { status: 400, error: 'Solicitação inválida.' };
  }
  let input;
  try {
    input = JSON.parse(raw);
  } catch {
    return { status: 400, error: 'Solicitação inválida.' };
  }
  if (!input || typeof input.path !== 'string' || typeof input.token !== 'string') {
    return { status: 400, error: 'Solicitação inválida.' };
  }
  return request(input.path, input.token, input.body);
}

function request(path, token, body) {
  try {
    return withSheetLock(() => {
      const properties = PropertiesService.getScriptProperties();
      const sheetId = properties.getProperty('SHEET_ID');
      if (!sheetId) throw new UserError('A planilha ainda precisa ser preparada pela coordenação.', 503);
      const store = spreadsheetStore(SpreadsheetApp.openById(sheetId));
      const app = createApp({ store, periodId: properties.getProperty('APP_PERIOD') || '2027-01' });
      const validObject = value => value && typeof value === 'object' && !Array.isArray(value);
      if (path === '/password' || path === '/login' || path === '/action') {
        if (!validObject(body)) {
          throw new UserError('Solicitação inválida.');
        }
      }
      if (/^\/state\/20\d\d-(?:0[1-9]|1[0-2])$/.test(path)) return { data: app.get(token,path.split('/')[2]) };
      switch (path) {
        case '/password':
          return { data: app.password(body, Session.getTemporaryActiveUserKey() || 'unknown') };
        case '/login':
          return { data: app.login(body, Session.getTemporaryActiveUserKey() || 'unknown') };
        case '/state':
          return { data: app.get(token) };
        case '/logout':
          return { data: app.logout(token) };
        case '/action':
          if (!validObject(body.payload)) throw new UserError('Solicitação inválida.');
          return { data: app.change(token, body.action, body.payload) };
        default:
          throw new UserError('Caminho não encontrado.', 404);
      }
    });
  } catch (error) {
    if (error instanceof UserError) return { status: error.status, error: error.message };
    console.error('Falha interna do Apps Script.', error.name);
    return { status: 503, error: 'A planilha está indisponível agora. Tente novamente.' };
  }
}
