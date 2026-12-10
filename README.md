# Escala dos servidores

## Primeiro acesso e recuperação

No cadastro pelo painel, informe o nome completo e entregue o código de ativação gerado em particular. O painel salva uma cópia na coluna E, **Código de ativação (primeiro acesso)**, na linha do servidor na aba da pastoral. A pessoa entra com o nome e a senha inicial **1234**, informa o código e escolhe a senha pessoal. O código de ativação perde a validade assim que a conta é ativada. Servidores e coordenadores seguem o mesmo fluxo.

Quem já recebeu uma senha individual usa o nome e a senha antigos na primeira entrada. O nome completo confirmado passa a ser o nome de login, preservando o vínculo da pessoa com a escala e a pastoral.

Ao salvar a senha, guarde o código de recuperação em local privado. Use **Esqueci minha senha** com o nome completo e esse código, ou **Alterar senha** com a senha atual. Cada troca encerra as sessões anteriores e gera outro código de recuperação.

Para um cadastro direto na planilha, deixe a coluna C vazia e reserve a coluna E para o código de ativação. Execute a preparação e entregue o código da coluna E à pessoa. Se alguém perder a senha e o código, ou se a senha antiga já era **1234**, a coordenação pode conferir sua identidade, limpar a célula C da conta principal e executar a preparação para emitir outro código. Nesse caso a ativação começa pelo nome original da coluna A.

## Escala mensal e disponibilidade

O calendário abre no mês vigente pelo horário de Brasília. Antes do início do projeto, mostra o primeiro mês configurado, por padrão janeiro de 2027. A virada mantém os registros de cada mês separados.

Em **Coordenação → Resumo**, escolha o primeiro dos quatro dias de inscrição e clique em **Salvar prazo**. Para preparar a próxima escala com antecedência, use o botão do próximo mês antes de salvar o prazo. Os servidores também podem alternar entre os dois meses. A abertura ocorre à meia-noite do primeiro dia e o encerramento à meia-noite após o quarto dia. Enquanto o mês aguarda a definição das datas ou está fora do prazo, o calendário continua disponível para consulta e a presença segue seus horários habituais.

## Publicar com Google Apps Script

O GitHub Pages publica a interface em `docs/`. O Google Apps Script fornece a API de login e escala e acessa a planilha vinculada.

1. Abra a planilha nativa do Google que vai guardar os cadastros e a escala. Ela pode estar vazia.
2. No projeto local, execute `npm ci` e `npm run build:apps-script`. Na planilha, abra **Extensões → Apps Script** e substitua o conteúdo de `Code.gs` pelo arquivo gerado em `apps-script/dist/Code.gs`.
3. Nas **Configurações do projeto**, habilite a exibição do manifesto `appsscript.json` e copie o manifesto gerado. Em **Propriedades do script**, defina `APP_PERIOD` como o primeiro mês do projeto no formato `AAAA-MM`. Na ausência da propriedade, o aplicativo usa `2027-01`.
4. No editor, selecione `prepararPlanilha` ao lado de **Executar** e autorize o acesso com a conta que administra a planilha. O script cria as abas `Coordenadores`, `Cerimoniários`, `Guardiãs` e `Coroinhas/Acólitos` com os cabeçalhos `Nome`, `WhatsApp com DDD` e `Senha inicial`, prepara a aba oculta `_App` e registra o vínculo com a planilha. Se a planilha estiver vazia, volte a ela, cadastre pelo menos um coordenador e execute `prepararPlanilha` novamente. A preparação habilita os cadastros para o primeiro acesso.
5. Use **Implantar → Nova implantação → App da Web** ou edite a implantação existente e selecione **Nova versão**. Execute como a conta que implanta e escolha **Qualquer pessoa**, incluindo quem não entrou no Google. A API autentica as contas do aplicativo. Abra o endereço terminado em `/exec` para conferir se responde com o JSON de funcionamento.
6. Coloque o endereço `/exec` em `docs/config.js` e publique a pasta `/docs` da branch `main` no GitHub Pages. Abra o endereço do GitHub Pages e teste o login com os dois papéis.

Mantenha a planilha restrita à coordenação. Os participantes entram pelo endereço do GitHub Pages com a conta cadastrada no aplicativo.

## Publicar com Node.js e GitHub Pages

A interface em `docs/` é uma página estática para GitHub Pages. A API em `server/` lê e grava em uma única planilha privada no Google Planilhas. As quatro abas de cadastro identificam os coordenadores e os servidores. A aba **_App**, criada pela preparação, guarda disponibilidades, escalas, presenças, justificativas, avisos, histórico da coordenação e sessões. A coordenação também pode usar **Área de servidor** para servir com a mesma conta.

## Preparar a planilha

1. Abra no Google Planilhas o Excel preenchido e salve como uma planilha nativa. Preserve os nomes das quatro abas e os cabeçalhos `Nome`, `WhatsApp com DDD` e `Senha inicial`. Na aba Coroinhas/Acólitos, acrescente a coluna D, Função, e preencha cada cadastro com Coroinha ou Acólito. O WhatsApp pode ser o do responsável. Coordenadores que também servem usam a senha da aba Coordenadores. Deixe o WhatsApp vazio quando ainda não tiver o contato.
2. No Google Cloud, habilite a **Google Sheets API**, crie uma conta de serviço para o app e compartilhe somente essa planilha com o e-mail da conta como editora. Mantenha a planilha privada. O ID aparece depois de `/d/` na URL.
3. Em uma cópia local, execute `npm install` com Node.js 22 ou posterior. Crie um `.env` local a partir de `.env.example`. Em `GOOGLE_SERVICE_ACCOUNT_JSON`, use o JSON da conta de serviço em uma linha, entre aspas simples. Guarde o arquivo e a chave fora do repositório e do site.
4. Execute `node --env-file=.env server/prepare.mjs`. O comando valida as abas, cria **_App** e prepara as credenciais de acesso.
5. Para adicionar alguém, inclua a pessoa diretamente na aba correta, mantenha o WhatsApp como texto, deixe a coluna C vazia e execute a preparação novamente. Entregue o código gerado na coluna E à pessoa. Use nomes únicos e mantenha a grafia depois que a pessoa começar a usar a escala, pois os registros desta versão usam o nome cadastrado como identificador.

## Publicar

1. A API precisa de um serviço Node HTTPS, como um **Web Service** no Render. Use `npm ci` se houver lockfile, ou `npm install`, e `npm start`. Configure as variáveis da `.env.example` na área de segredos do serviço. Defina `APP_ORIGIN` com a origem exata do GitHub Pages, por exemplo `https://seu-usuario.github.io`. Defina `APP_PERIOD` com o primeiro mês do projeto, no formato `2027-01`. A presença usa o horário de Brasília e abre 90 minutos após o início, por 45 minutos.
2. Mantenha **um único processo gravando** na planilha. A fila de gravação é serializada dentro desse processo. Evite múltiplas instâncias ou sobreposição de versões durante a troca da API. Limites do Google Sheets devem ser monitorados conforme o grupo crescer.
3. Em `docs/config.js`, preencha `CERIMONIAIS_API` com a URL HTTPS da API, sem credenciais. No repositório, configure **Settings → Pages → Deploy from a branch**, escolha a branch e a pasta `/docs`. A página inicial tem somente arquivos públicos. Os cadastros são carregados depois da autenticação com a API.
4. Teste com um coordenador e um cerimoniário em dispositivos separados antes de compartilhar o endereço com o grupo. Teste o primeiro acesso, a troca de senha e a recuperação. Em **Coordenação → WhatsApp**, o envio continua manual.

`npm test` verifica o login, a separação de acesso, o limite de vagas, a gravação compartilhada e a janela de presença com uma planilha simulada. A implantação real requer a planilha no Google Planilhas, as credenciais no ambiente do servidor e a configuração do repositório.
