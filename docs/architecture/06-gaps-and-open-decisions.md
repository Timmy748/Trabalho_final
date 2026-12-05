# 06 - Decisões Técnicas Resolvidas

Todas as lacunas técnicas foram definidas pelo usuário e são **obrigatórias** para todos os subagentes:

1. **Runtime, Node.js e Tooling**:
   - Node.js `v24.11.1` via `/home/timmy/nvm/versions/node/v24.11.1/bin` (suporta `node:sqlite` `DatabaseSync` e `crypto.argon2` nativamente).
   - `devDependencies` autorizadas em `backend/package.json`: `typescript`, `@types/node`, `eslint`, `@eslint/js`, `typescript-eslint`, `eslint-plugin-functional`.
   - **Dependências de runtime**: Zero, **exceto** bibliotecas externas autorizadas exclusivamente para **JWT** (`jose`) e **FFmpeg** (`fluent-ffmpeg` sobre `/usr/bin/ffmpeg` / `ffprobe`).
   - Pacote ESM (`"type": "module"`, `"module": "NodeNext"`, `"moduleResolution": "NodeNext"`, `"erasableSyntaxOnly": true`, `"allowImportingTsExtensions": true`, `"rewriteRelativeImportExtensions": true`).
   - Execução e testes nativos em `.ts` diretamente no Node 24 (`node src/main.ts`, `node --test tests/*.test.ts`), sem `dist-test/`. Build opcional de produção compila apenas para `backend/dist/` (`npm run build`).

2. **IDs e Timestamps no SQLite**:
   - **IDs**: Numéricos (`INTEGER PRIMARY KEY AUTOINCREMENT`) em todas as tabelas; FKs como `INTEGER` e params de rota validados/coagidos para inteiro positivo.
   - **Timestamps**: String ISO-8601 no fuso **`America/Sao_Paulo`** (`YYYY-MM-DDTHH:mm:ss.sss-03:00`), gerada por helper puro (`nowSaoPauloIso()` / `toSaoPauloIso(date)`). Permite ordenação e comparação lexicográfica direta no SQLite (`expires_at > ?`).

3. **Variáveis de Ambiente e Configuração**:
   - Tudo que for sigiloso ou configuração externa deve vir de variáveis de ambiente (`.env` / `process.env`) com `.env.example` documentado e loader tipado/validado em `src/config/env.ts` (ex: `PORT`, `HOST`, `DB_PATH`, `STORAGE_PATH`, `PASSWORD_PEPPER`, `JWT_SECRET`, `ACCESS_TOKEN_TTL_SECONDS`, `REFRESH_TOKEN_TTL_SECONDS`, `COOKIE_SECURE`, `COOKIE_SAME_SITE`, `CORS_ORIGIN`, `ADMIN_EMAIL`, `ADMIN_USERNAME`, `ADMIN_PASSWORD`, `MAX_VIDEO_UPLOAD_BYTES`, `FFMPEG_PATH`, `FFPROBE_PATH`).

4. **Autenticação, Cookies HttpOnly, JWT e Navegador Anônimo**:
   - **Cookies HttpOnly**: `POST /auth/login` e `POST /auth/refresh` retornam tokens no JSON **e** setam cookies `HttpOnly` (`access_token` e `refresh_token`) com `Path=/`, `SameSite=Lax` (padrão configurável via env para funcionar em navegador anônimo mesmo em HTTP local sem bloqueio de third-party cookies), `Secure` configurável via `COOKIE_SECURE` (`false` em HTTP local, `true` em produção HTTPS) e `Max-Age`.
   - **Leitura de Auth**: Middleware de autenticação lê o `access_token` do cookie `HttpOnly` **ou** do header `Authorization: Bearer <token>` (compatível tanto com browser anônimo / `<video>` / `hls.js` quanto com clientes REST/testes).
   - **CORS**: Suporte configurável para `Access-Control-Allow-Credentials: true` e `Access-Control-Allow-Origin` explícito (nunca `*` quando credentials = true).
   - **JWT**: Algoritmo **`HS256`** via `node:crypto` (`createHmac('sha256', secret)`).
   - **Refresh Token**: **Rotação obrigatória** no `POST /auth/refresh` (revoga o token antigo no banco e emite novo par `access_token` + `refresh_token`). `POST /auth/logout` revoga o token e limpa os cookies (`Max-Age=0`).

5. **Content Blocks e `reading_duration`**:
   - `Lessons.Content_blocks`: JSON validado pelo Schema como array de blocos (ou bloco único conforme padrão — padronizar como `arrayOf(contentBlockSchema)` onde cada item é um objeto contendo `title` (`string`), `body` (`string`), `cite` (`string` opcional/nullable) e `image` (`string` opcional/nullable)).
   - `Lessons.Reading_duration`: enviado diretamente pelo admin (`reading_duration` inteiro em segundos, default `0`) ao criar/atualizar aula — **não** calcular automaticamente no servidor.

6. **Upload de Vídeo (`multipart/form-data`), HLS 720p/1080p e Assets**:
   - `POST /lessons/:lesson_id/video`: recebe **`multipart/form-data`** com parser nativo escrito em TypeScript puro sobre stream `node:http` (respeitando `MAX_VIDEO_UPLOAD_BYTES`).
   - **HLS ABR (720p e 1080p)**: Worker transcodifica em 2 variantes (`720p` e `1080p`) com `master.m3u8` referenciando `720p.m3u8` e `1080p.m3u8` e segmentos no mesmo diretório plano `/storage/videos/{lesson_id}/` (ex: `720p_000.ts`, `1080p_000.ts`), compatível com a rota única `GET /lessons/:slug/stream/:file`.
   - `thumbnail_url` e `profile_picture`: permanecem como **strings de path/URL** enviadas nos payloads (`POST`/`PATCH`) no MVP.

7. **Regras de Negócio Definidas**:
   - `DELETE /users/me`: **Soft delete** (`active = 0`, atualiza `updated_at`, revoga todos os `refresh_token` do usuário e limpa cookies).
   - **Categorias no Curso**: `POST /courses` e `PATCH /courses/:course_id` aceitam `category_ids?: readonly number[]` para gerenciar vínculos em `categories_courses`.
   - **Publicação em Lote** (`PATCH /courses/:course_id/lessons/publish` e `PATCH /lessons/bulk-publish`): quando `published = true` e **qualquer** aula alvo tiver `video_status` em `'processing'` ou `'failed'`, **recusar o lote inteiro** (`409 Conflict`) via rollback transacional.
   - **Aulas Gratuitas** (`is_free = 1` e `published = 1`): `GET /lessons/:slug` e `GET /lessons/:slug/stream/:file` são acessíveis **sem login** (visitantes anônimos permitidos).
