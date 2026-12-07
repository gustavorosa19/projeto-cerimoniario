# Escala dos Cerimoniais

A interface em `docs/` é uma página estática para GitHub Pages. A API em `server/` lê e grava em uma única planilha privada no Google Planilhas. As abas **Coordenadores** e **Cerimoniários** são o cadastro. A aba **_App**, criada pela preparação, guarda disponibilidades, escalas, presenças, justificativas, avisos, histórico da coordenação e sessões. A coordenação também pode usar **Área de servidor** para servir com a mesma conta.

## Preparar a planilha

1. Abra no Google Planilhas o Excel preenchido e salve como uma planilha nativa. Preserve os nomes das duas abas e os cabeçalhos `Nome`, `WhatsApp com DDD` e `Senha inicial`. Cada pessoa entra uma única vez. Deixe o WhatsApp vazio quando ainda não tiver o contato.
2. No Google Cloud, habilite a **Google Sheets API**, crie uma conta de serviço para o app e compartilhe somente essa planilha com o e-mail da conta como editora. Mantenha a planilha privada. O ID aparece depois de `/d/` na URL.
3. Em uma cópia local, execute `npm install` com Node.js 22 ou posterior. Crie um `.env` local a partir de `.env.example`. Em `GOOGLE_SERVICE_ACCOUNT_JSON`, use o JSON da conta de serviço em uma linha, entre aspas simples. Guarde o arquivo e a chave fora do repositório e do site.
4. Execute `node --env-file=.env server/prepare.mjs`. O comando valida as abas, cria **_App** e substitui as senhas iniciais por hashes com sal. O login continua aceitando a senha inicial que a pessoa recebeu. O cadastro aceita senhas de 4 a 128 caracteres para acomodar os PINs iniciais. Para o uso regular, prefira senhas longas e exclusivas. Encaminhe cada senha somente ao participante correspondente. O histórico de versões da planilha pode conservar valores antigos. Mantenha o acesso à planilha limitado à coordenação que precisa administrá-la.
5. Para adicionar alguém, inclua a pessoa diretamente na aba correta, mantenha o WhatsApp como texto, defina a senha inicial e execute a preparação novamente. A conta só aceita login após a conversão da senha em hash. Use nomes únicos e mantenha a grafia depois que a pessoa começar a usar a escala, pois os registros desta versão usam o nome cadastrado como identificador.

## Publicar

1. A API precisa de um serviço Node HTTPS, como um **Web Service** no Render. Use `npm ci` se houver lockfile, ou `npm install`, e `npm start`. Configure as variáveis da `.env.example` na área de segredos do serviço. Defina `APP_ORIGIN` com a origem exata do GitHub Pages, por exemplo `https://seu-usuario.github.io`. Defina `APP_PERIOD` com o mês da escala, no formato `2027-01`. A presença usa o horário de Brasília e abre 90 minutos após o início, por 45 minutos.
2. Mantenha **um único processo gravando** na planilha. A fila de gravação é serializada dentro desse processo. Evite múltiplas instâncias ou sobreposição de versões durante a troca da API. Limites do Google Sheets devem ser monitorados conforme o grupo crescer.
3. Em `docs/config.js`, preencha `CERIMONIAIS_API` com a URL HTTPS da API, sem credenciais. No repositório, configure **Settings → Pages → Deploy from a branch**, escolha a branch e a pasta `/docs`. A página inicial tem somente arquivos públicos. Os cadastros são carregados depois da autenticação com a API.
4. Teste com um coordenador e um cerimoniário em dispositivos separados antes de compartilhar o endereço com o grupo. Cada pessoa entra com seu nome cadastrado e sua senha inicial. Em **Coordenação → WhatsApp**, o envio continua manual.

`npm test` verifica o login, a separação de acesso, o limite de vagas, a gravação compartilhada e a janela de presença com uma planilha simulada. A implantação real requer a planilha no Google Planilhas, as credenciais no ambiente do servidor e a configuração do repositório.
