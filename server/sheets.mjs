import { accountSheets } from './accounts.mjs';
import { GoogleAuth } from 'google-auth-library';

export function sheetsFromEnv(env = process.env) {
  if (!/^[\w-]+$/.test(env.SHEET_ID || '')) throw new Error('Configure SHEET_ID.');
  if (!env.GOOGLE_SERVICE_ACCOUNT_JSON) throw new Error('Configure GOOGLE_SERVICE_ACCOUNT_JSON.');
  const auth = new GoogleAuth({credentials:JSON.parse(env.GOOGLE_SERVICE_ACCOUNT_JSON),scopes:['https://www.googleapis.com/auth/spreadsheets']});
  const base = `https://sheets.googleapis.com/v4/spreadsheets/${env.SHEET_ID}`;
  const request = async (path = '', method = 'GET', data) => {
    const client = await auth.getClient();
    return (await client.request({url:base+path,method,data,timeout:20000,retry:false})).data;
  };
  return {
    async accounts(includeActivation=false){
      const query = new URLSearchParams();
      for (const name of accountSheets) query.append('ranges',`'${name}'!A:${includeActivation ? 'E' : 'D'}`);
      const data = await request(`/values:batchGet?${query}`);
      return data.valueRanges.map(item=>item.values || []);
    },
    async readState(){
      const {values=[]} = await request(`/values/${encodeURIComponent("'_App'!A2:A")}`);
      return values.length ? JSON.parse(values.flat().join('')) : null;
    },
    async writeState(state){
      // A single update replaces the complete document. Blank padding erases old trailing chunks.
      const raw = JSON.stringify(state);
      const chunks = raw.match(/[\s\S]{1,12000}/gu) || [];
      if (chunks.length > 500) throw new Error('Limite de armazenamento da aba _App excedido.');
      const values = Array.from({length:500},(_,index)=>[chunks[index] || '']);
      await request(`/values/${encodeURIComponent("'_App'!A2:A501")}?valueInputOption=RAW`,'PUT',{values});
    },
    async prepareStateSheet(){
      const {sheets} = await request('?fields=sheets.properties(title)');
      if (!sheets.some(item=>item.properties.title==='_App')) {
        await request(':batchUpdate','POST',{requests:[{addSheet:{properties:{title:'_App',gridProperties:{rowCount:510,columnCount:1},hidden:true}}}]});
      }
    },
    async writeAccountCells(data){
      if (data.length) await request('/values:batchUpdate','POST',{valueInputOption:'RAW',data});
    },
    async appendAccount(sheet,row,headers){
      const range=encodeURIComponent("'"+sheet+"'!A:E");
      const first=await request('/values/'+encodeURIComponent("'"+sheet+"'!A1:E1"));
      if (first.values?.length && !first.values[0][4]) {
        await this.writeAccountCells([{range:"'"+sheet+"'!E1",values:[[headers[4]]]}]);
      }
      const values=first.values?.length ? [row] : [headers,row];
      await request('/values/'+range+':append?valueInputOption=RAW&insertDataOption=INSERT_ROWS','POST',{values});
    },
    async writePassword(sheet,row,credential){
      await this.writeAccountCells([{range:"'"+sheet+"'!C"+row,values:[[credential]]}]);
    },
    async writePhone(sheet,row,phone){
      await request(`/values/${encodeURIComponent(`'${sheet}'!B${row}`)}?valueInputOption=RAW`,'PUT',{values:[[phone]]});
    }
  };
}
