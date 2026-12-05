# Plataforma de Cursos — Backend MVP

API RESTful escrita em **TypeScript funcional estrito**, executada diretamente no **Node.js 24+** (`node:http`, `node:sqlite`, `node:crypto`, `node:worker_threads`), com suporte a streaming **HLS (720p / 1080p)** via FFmpeg, autenticação JWT (`HS256`) + cookies `HttpOnly` e rotação de refresh tokens.

---

## Pré-requisitos

- **Node.js `v24.11.1+`** (execução nativa de arquivos `.ts`, `node:sqlite` e `node:crypto` `scrypt`)
- **npm**
- **FFmpeg e FFprobe** instalados no sistema (`/usr/bin/ffmpeg` e `/usr/bin/ffprobe`)

---

## Configuração de Ambiente (`.env`)

O projeto já possui um modelo em `.env.example` e carrega automaticamente o `.env` via `--env-file-if-exists=.env` nativo do Node 24.

Caso precise criar ou regenerar o `.env`:

```bash
cd backend
cp .env.example .env
```

### Variáveis Principais

| Variável | Descrição | Padrão |
|---|---|---|
| `NODE_ENV` | Ambiente (`development` \| `production`) | `development` |
| `HOST` | Host de bind do servidor HTTP | `0.0.0.0` |
| `PORT` | Porta HTTP | `3000` |
| `DB_PATH` | Caminho do arquivo SQLite | `./storage/database.sqlite` |
| `STORAGE_PATH` | Diretório base para `videos/`, `assets/` e `tmp/` | `./storage` |
| `MAX_VIDEO_UPLOAD_BYTES` | Limite de tamanho de upload de vídeo (bytes) | `536870912` (512 MB) |
| `PASSWORD_PEPPER` | Pepper secreto para derivação `scrypt` | *Obrigatório em prod* |
| `JWT_SECRET` | Segredo HMAC-SHA256 (`HS256`) para JWT | *Obrigatório em prod* |
| `ACCESS_TOKEN_TTL_SECONDS` | Expiração do access token em segundos | `900` (15 min) |
| `REFRESH_TOKEN_TTL_SECONDS` | Expiração do refresh token em segundos | `604800` (7 dias) |
| `COOKIE_SECURE` | Flag `Secure` nos cookies (`true` em HTTPS) | `false` |
| `COOKIE_SAME_SITE` | `SameSite` dos cookies (`Lax` \| `Strict` \| `None`) | `Lax` |
| `CORS_ORIGIN` | Origem permitida para CORS com credenciais | `http://localhost:5173` |
| `FFMPEG_PATH` / `FFPROBE_PATH` | Caminhos dos binários FFmpeg/FFprobe | `/usr/bin/ffmpeg` / `/usr/bin/ffprobe` |
| `ADMIN_EMAIL` / `ADMIN_USERNAME` / `ADMIN_PASSWORD` | Credenciais do admin inicial (seed idempotente) | Veja `.env.example` |

> **Nota sobre navegador anônimo**: Por padrão, os cookies `HttpOnly` usam `SameSite=Lax` e `Path=/` com suporte a `Authorization: Bearer <token>` como fallback, garantindo funcionamento tanto em abas anônimas quanto em clientes REST.

---

## Como Rodar

Dentro da pasta `backend/`:

```bash
# 1. Instalar dependências (TypeScript, ESLint, jose, fluent-ffmpeg)
npm install

# 2. (Opcional) Rodar migrations e seed manualmente
#    Obs.: O servidor já executa migrations e seed idempotente automaticamente na inicialização!
npm run migrate
npm run seed

# 3. Iniciar em modo desenvolvimento (watch mode direto em src/main.ts)
npm run dev

# 4. Iniciar em modo padrão (execução direta em .ts via Node 24)
npm run start
```

---

## Scripts de Qualidade, Testes e Build

```bash
# Checagem estrita de tipos TypeScript (tsc --noEmit)
npm run typecheck

# Linter funcional estrito (ESLint)
npm run lint

# Suíte completa de testes unitários, integração e E2E (executa .ts direto no Node 24)
npm run test

# Build opcional para JavaScript em backend/dist/
npm run build
npm run start:dist
```

---

## Estrutura de Pastas (`backend/`)

- `src/main.ts` / `src/app.ts`: Bootstrap do servidor HTTP e registro das rotas
- `src/config/env.ts`: Carregamento e validação de variáveis de ambiente
- `src/core/`: Radix Tree, Router HTTP, parser nativo `multipart/form-data` e validador funcional `Schema`
- `src/infra/db/`: Conexão `node:sqlite`, engine de migrations, `withUoW`, registry de repositórios e seed admin
- `src/adapters/`: `PasswordHasherAdapter`, `TokenAdapter` + cookies, `StorageAdapter`, `VideoTranscoderAdapter`, `HlsDispatcher`
- `src/workers/`: Worker `node:worker_threads` para transcodificação FFmpeg HLS (720p / 1080p)
- `src/modules/`: Domínios `auth`, `users`, `plans`, `categories`, `courses`, `modules`, `lessons` e `progress`
- `migrations/`: Migrations SQLite (`001` a `011`)
- `tests/`: Suíte de testes unitários, integração HTTP/SQLite e E2E
