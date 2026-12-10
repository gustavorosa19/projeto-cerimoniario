import { sheetsFromEnv } from './sheets.mjs';
import { accountSheets, activationHeading, parseAccounts, hashPassword, preparedCredential, digest, secretCode } from './accounts.mjs';

try {
  const sheets = sheetsFromEnv();
  const tabs=await sheets.accounts(true);
  const accounts = parseAccounts(tabs);
  const data = [];
  for (const [index,rows] of tabs.entries()){
    if (rows[0]?.[0] && !rows[0][4]) data.push({range:"'"+accountSheets[index]+"'!E1",values:[[activationHeading]]});
  }
  for (const account of accounts.flatMap(person=>person.secondary ? [person,person.secondary] : [person])){
    if ((!account.password || account.password==='1234') && account.key){
      const code=secretCode();
      data.push({range:"'"+account.sheet+"'!E"+account.row,values:[[code]]},
        {range:"'"+account.sheet+"'!C"+account.row,values:[['activate$'+digest(code)]]});
      continue;
    }
    if (!account.password || preparedCredential(account.password)) continue;
    data.push({range:`'${account.sheet}'!C${account.row}`,values:[[await hashPassword(account.password)]]});
  }
  await sheets.prepareStateSheet();
  await sheets.writeAccountCells(data);
  console.log(`${accounts.length} contas validadas.`);
} catch (error) {
  console.error(error.response ? `Falha na API do Google (${error.response.status}). Confira o acesso à planilha.` : error.message);
  process.exitCode=1;
}
