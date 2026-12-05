# AmigoOculto

Organize um amigo oculto sem papelzinho: quem organiza cria o grupo, cada pessoa entra por um link de convite e o sorteio é enviado por e-mail. Cada participante só descobre quem tirou. **Nem quem organiza vê os pares.**

## Como funciona

1. **Quem organiza cria uma conta e o grupo**, com as regras do presente (ex.: "Livro + mimo", valor, data da troca) e as perguntas que cada participante responde (ex.: "3 livros que quero ganhar").
2. **Cada pessoa entra pelo link de convite** com nome, e-mail e as respostas. Participantes não precisam de conta.
3. **Quem organiza sorteia.** Ninguém tira a si mesmo. Cada pessoa recebe por e-mail quem tirou, as regras do presente e as respostas da pessoa sorteada.

Em **Meus grupos**, quem organiza vê todos os grupos que criou. Na administração de cada grupo, pode adicionar ou remover pessoas, editar o grupo e reenviar e-mails, sem nunca ver quem tirou quem.

## Tecnologias

- **Node.js 22+**, servidor HTTP próprio, sem framework.
- **Firebase Firestore** como banco (plano gratuito Spark), acessado só pelo servidor com `firebase-admin`.
- **Firebase Authentication** para o login de quem organiza (e-mail e senha).
- **Brevo** para o envio de e-mails transacionais (plano gratuito).
- Front-end em HTML, CSS e JavaScript puros, sem etapa de build.

Não usa Cloud Functions nem Cloud Run.

## Estrutura

| Arquivo | O que faz |
| --- | --- |
| `server.js` | Servidor: entrega o site, expõe a API, faz o sorteio e envia os e-mails |
| `store.js` | Leitura e gravação no Firestore e validação do login |
| `email-template.js` | Modelo do e-mail (HTML e texto) |
| `public/index.html` | Página inicial e criação de grupo |
| `public/meus-grupos.html` | Painel com os grupos de quem organiza |
| `public/grupo.html` | Administração de um grupo |
| `public/entrar.html` | Página de convite para participantes |
| `public/shared.js` | Funções comuns às páginas, incluindo o login |

## Rodando localmente

```sh
npm install
cp .env.example .env   # preencha as variáveis (veja abaixo)
npm start              # http://localhost:3000
```

No Windows PowerShell, se aparecer erro de "execução de scripts", use `npm.cmd start`.

## Configuração

Todas as variáveis estão descritas em [`.env.example`](.env.example). O `.env` nunca deve ir para o git, e ele já está no `.gitignore`.

### Firebase

1. Crie um projeto no [console do Firebase](https://console.firebase.google.com).
2. **Firestore Database → Criar banco de dados** (modo produção). As regras podem bloquear tudo, porque só o servidor acessa o banco.
3. **Authentication → Método de login**: ative **E-mail/senha**.
4. **Configurações do projeto → Contas de serviço → Gerar nova chave privada**. Salve o JSON fora do git e aponte `FIREBASE_SERVICE_ACCOUNT_FILE` para ele, ou cole o conteúdo em `FIREBASE_SERVICE_ACCOUNT_JSON`. Essa chave é **secreta**.
5. **Configurações do projeto → Seus apps → app Web**: copie o `firebaseConfig` para `FIREBASE_WEB_CONFIG`. Esse valor é **público**, porque só identifica o projeto.
6. Ao publicar, inclua o domínio do site em **Authentication → Configurações → Domínios autorizados**.

### Brevo (e-mails)

1. Em **SMTP & API → API Keys**, gere uma chave (começa com `xkeysib-`) e coloque em `BREVO_API_KEY`.
2. Em **Senders**, cadastre e verifique o remetente e coloque o endereço em `MAIL_FROM_EMAIL`.

Remetentes de Gmail ou Hotmail funcionam para uso pessoal, mas podem cair no spam. Para mais volume, use um domínio próprio autenticado na Brevo.

## Publicação no Render

1. No Render, **New → Blueprint** e escolha este repositório. O [`render.yaml`](render.yaml) já define o serviço.
2. Preencha `BREVO_API_KEY`, `MAIL_FROM_EMAIL`, `FIREBASE_SERVICE_ACCOUNT_JSON` e `FIREBASE_WEB_CONFIG`. Opcional: `SITE_URL` com o endereço público, usado nas prévias de link e no sitemap.
3. Adicione o domínio `*.onrender.com` do serviço aos domínios autorizados do Firebase Authentication.

No plano gratuito, o serviço "dorme" sem uso, e o primeiro acesso depois disso demora cerca de um minuto.

Para mantê-lo acordado, configure um monitor gratuito (por exemplo, [UptimeRobot](https://uptimerobot.com)) para acessar `/healthz` a cada 5 minutos. Essa rota responde `ok` sem consultar o banco. As 750 horas mensais gratuitas do Render cobrem um serviço ligado o mês inteiro.

## Privacidade e segurança

- Os pares do sorteio nunca são enviados ao navegador de quem organiza. Só o e-mail de cada participante traz o próprio resultado.
- Quem tem acesso ao console do Firebase consegue ver os pares: em `groups/{id}`, o `recipientId` de cada participante aponta para quem a pessoa tirou.
- O servidor limita a criação de grupos, as entradas por convite e os reenvios, para não ser usado para enviar spam.

## Contribuindo

Site: https://amigooculto-3d1h.onrender.com

Sugestões e correções são bem-vindas. Abra uma issue ou um pull request.

## Licença

[MIT](LICENSE)
