import { createServer } from 'node:http';
import { UserError } from './app.mjs';

const send = (res,status,data)=>{
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
  res.end(JSON.stringify(data));
};

async function readJson(req){
  let size=0;
  const chunks=[];
  for await (const chunk of req){
    size+=chunk.length;
    if (size>16000) throw new UserError('Solicitação muito grande.',413);
    chunks.push(chunk);
  }
  try {
    const result=JSON.parse(Buffer.concat(chunks));
    if (!result || typeof result!=='object' || Array.isArray(result)) throw new Error();
    return result;
  } catch { throw new UserError('Solicitação inválida.'); }
}

export function createHttpServer(app,allowedOrigin){
  return createServer(async(req,res)=>{
    if (req.url==='/health' && req.method==='GET') return send(res,200,{ok:true});
    if (req.headers.origin!==allowedOrigin) return send(res,403,{error:'Origem não autorizada.'});
    res.setHeader('Access-Control-Allow-Origin',allowedOrigin);
    res.setHeader('Vary','Origin');
    if (req.method==='OPTIONS'){
      res.writeHead(204,{'Access-Control-Allow-Methods':'GET, POST, OPTIONS','Access-Control-Allow-Headers':'Content-Type, Authorization','Access-Control-Max-Age':'600'});
      return res.end();
    }
    const token=req.headers.authorization?.match(/^Bearer ([\w-]+)$/)?.[1];
    try {
      let output;
      if (req.method==='POST' && req.url==='/login') output=await app.login(await readJson(req),req.socket.remoteAddress || 'unknown');
      else if (req.method==='POST' && req.url==='/password') output=await app.password(await readJson(req),req.socket.remoteAddress || 'unknown');
      else if (req.method==='GET' && /^\/state(?:\/20\d\d-(?:0[1-9]|1[0-2]))?$/.test(req.url)) output=await app.get(token,req.url.split('/')[2]);
      else if (req.method==='POST' && req.url==='/logout') output=await app.logout(token);
      else if (req.method==='POST' && req.url==='/action'){
        const body=await readJson(req);
        if (!body.payload || typeof body.payload!=='object' || Array.isArray(body.payload)) throw new UserError('Solicitação inválida.');
        output=await app.change(token,body.action,body.payload);
      } else throw new UserError('Caminho não encontrado.',404);
      return send(res,200,output);
    } catch (error) {
      if (error instanceof UserError) return send(res,error.status,{error:error.message});
      // Google errors can contain authorization headers and sheet data. Log only the status.
      console.error('Falha interna da API.',error.response?.status || error.name);
      return send(res,503,{error:'A planilha está indisponível agora. Tente novamente.'});
    }
  });
}
