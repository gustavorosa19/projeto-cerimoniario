import { sheetsFromEnv } from './sheets.mjs';
import { parseAccounts, hashPassword, hashPattern } from './accounts.mjs';

try {
  const sheets = sheetsFromEnv();
  const accounts = parseAccounts(await sheets.accounts());
  const data = [];
  for (const account of accounts.flatMap(person=>person.secondary ? [person,person.secondary] : [person])){
    if (!account.password || hashPattern.test(account.password)) continue;
    data.push({range:`'${account.sheet}'!C${account.row}`,values:[[await hashPassword(account.password)]]});
  }
  await sheets.prepareStateSheet();
  await sheets.writeAccountCells(data);
  console.log(`${accounts.length} contas validadas. ${data.length} senhas substituídas por hashes na planilha.`);
} catch (error) {
  console.error(error.response ? `Falha na API do Google (${error.response.status}). Confira o acesso à planilha.` : error.message);
  process.exitCode=1;
}
