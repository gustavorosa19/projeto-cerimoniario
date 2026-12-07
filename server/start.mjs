import { createApp } from './app.mjs';
import { createHttpServer } from './http.mjs';
import { sheetsFromEnv } from './sheets.mjs';

try {
  const origin=new URL(process.env.APP_ORIGIN || '');
  if (origin.href!==`${origin.origin}/` || !['https:','http:'].includes(origin.protocol)) throw new Error('APP_ORIGIN deve conter apenas a origem do GitHub Pages, sem o caminho do repositório.');
  const app=createApp({store:sheetsFromEnv(),periodId:process.env.APP_PERIOD || '2027-01'});
  const server=createHttpServer(app,origin.origin);
  server.listen(Number(process.env.PORT || 10000),'0.0.0.0',()=>console.log('API da Escala dos Cerimoniais pronta.'));
} catch {
  console.error('Configuração inválida. Confira SHEET_ID, GOOGLE_SERVICE_ACCOUNT_JSON, APP_ORIGIN e APP_PERIOD.');
  process.exitCode=1;
}
