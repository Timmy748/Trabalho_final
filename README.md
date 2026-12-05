# Plataforma de Cursos

Aplicação full-stack de plataforma de cursos em vídeo (HLS adaptativo) e conteúdo em texto, com área do aluno e painel administrativo completo. O projeto é dividido em dois pacotes TypeScript independentes: **`backend/`** (Node.js 24+ nativo) e **`frontend/`** (Vue 3 + Vite).

---

## Pré-requisitos

- **Node.js `v24.11.1+`** (executa arquivos `.ts` diretamente no Node, com `node:sqlite`, `node:crypto` e `node:worker_threads`)
- **npm**
- **FFmpeg e FFprobe** instalados no sistema (`/usr/bin/ffmpeg` e `/usr/bin/ffprobe`) para transcodificação de vídeo em HLS

---

## Como Rodar o Projeto

### 1. Configurar variáveis de ambiente

No **`backend/`**:

```bash
cd backend
cp .env.example .env
```

> Em desenvolvimento local, o `backend/.env.example` já vem configurado com `CORS_ORIGIN=http://localhost:5173`, porta `3000`, `COOKIE_SECURE=false`, `COOKIE_SAME_SITE=Lax` e as credenciais iniciais do administrador:
> - **E-mail:** `admin@gmail.com`
> - **Senha:** `senha123`

No **`frontend/`**:

```bash
cd frontend
cp .env.example .env
```

> Por padrão, `VITE_API_BASE_URL` aponta para `http://localhost:3000`.

### 2. Instalar dependências e iniciar os servidores

Abra **dois terminais** (um para a API e outro para o frontend):

**Terminal 1 — Backend (`http://localhost:3000`)**

```bash
cd backend
npm install

# (Opcional) Executar migrations e seed manualmente;
# o servidor também roda ambos de forma idempotente ao iniciar
npm run migrate
npm run seed

# Iniciar em modo desenvolvimento
npm run dev
```

> Caso exista um vídeo MP4 em `backend/storage/seed/pexels-sample.mp4`, o seed (`seedCatalogIfEmpty`) transcodifica e disponibiliza automaticamente playlists HLS (`master.m3u8`, `720p` e `1080p`) para as aulas iniciais do catálogo.

**Terminal 2 — Frontend (`http://localhost:5173`)**

```bash
cd frontend
npm install
npm run dev
```

Acesse **`http://localhost:5173`** no navegador. Para testar o fluxo completo rapidamente, entre em **`/entrar`** com `admin@gmail.com` / `senha123` (ou cadastre uma nova conta na aba `criar conta`).

### 3. Scripts de Verificação e Build

Execute dentro de `backend/` ou `frontend/`:

| Comando | Backend (`backend/`) | Frontend (`frontend/`) |
|---|---|---|
| `npm run typecheck` | `tsc --noEmit` | `vue-tsc --noEmit` |
| `npm run lint` | `eslint` (TypeScript funcional estrito) | `eslint` (Vue 3 + TypeScript estrito) |
| `npm run test` | `node --test tests/*.test.ts` | `vitest run` |
| `npm run build` | Compila `.ts` para `dist/` | `vue-tsc --noEmit && vite build` |
| `npm run migrate` | Executa migrations pendentes no SQLite | — |
| `npm run seed` | Cria/atualiza admin e catálogo seed | — |

---

## Arquitetura do Backend (`backend/`)

O backend segue **TypeScript funcional estrito** sobre módulos nativos do Node.js (`node:http`, `node:sqlite`, `node:crypto`, `node:worker_threads`), organizado por domínios em `backend/src/modules/` (`auth`, `users`, `plans`, `categories`, `courses`, `modules`, `lessons`, `progress` e `assets`).

### Separação em `routes`, `use-cases` e `repositories` com DTOs imutáveis

Cada módulo de domínio isola responsabilidades em três camadas principais que conversam por meio de **DTOs imutáveis (`readonly` / `Object.freeze`)** definidos em `dtos.ts`:

1. **`routes.ts`**: registra endpoints, aplica middlewares (`requireAuth`, `requireAdmin`, `optionalAuth`), valida entradas (`params`, `query`, `body`) via schemas e serializa a resposta HTTP sem conter regra de negócio.
2. **`use-cases/`**: orquestra regras de negócio puras e controle de acesso dentro de transações explícitas (`withUoW`), recebendo e devolvendo DTOs imutáveis.
3. **`repository.ts`**: encapsula queries parametrizadas no `node:sqlite` e mapeia linhas do banco diretamente para DTOs congelados, impedindo vazamento de detalhes SQL ou mutação acidental entre camadas.

### Núcleo Próprio (`backend/src/core/`)

Em vez de depender de frameworks HTTP/validação externos, o projeto implementa seu próprio núcleo em `src/core/`:

- **Schema Validator tipado com inferência (`src/core/schema/`)**: permite construir parsers declarativos (`schema`, `stringField`, `numberField`, `booleanField`, `arrayOf`, `optional`, `nullable`, `refine`, `discriminatedUnion`) que validam objetos desconhecidos em runtime e entregam objetos estritamente tipados em compile-time usando `Infer<TSchema>`.
- **Router por Radix Tree (`src/core/router/radix-tree.ts` e `router.ts`)**: implementa uma árvore de prefixos (Radix Tree) separando nós estáticos e parametrizados (`:slug`, `:course_id`, etc.) para resolução de rotas rápida e determinística sem dependências externas.
- **Processamento paralelo com Node Worker Threads (`src/adapters/hls-dispatcher.ts` e `src/workers/`)**: uploads de vídeo (`POST /lessons/:lesson_id/video`) gravam o arquivo em área temporária via stream (`Core` `multipart` + `StorageAdapter`) e despacham a transcodificação FFmpeg HLS (720p / 1080p) para um `Worker` de `node:worker_threads` (`hls-worker.ts` / `hls-worker-runner.ts`). A API responde `202 Accepted` de imediato em um processo paralelo, evitando travar o event loop para demais uploads (como imagens em `modules/assets/`), streaming HLS com `Range` (`206 Partial Content`) e requisições dos alunos.

### Hash de Senha (`scrypt` + `salt` + `pepper` em formato PHC)

Implementado em `src/adapters/password-hasher.ts` usando exclusivamente `node:crypto`:

- **Derivação com `scrypt`, `salt` e `pepper`**: a senha é normalizada (`NFKC`), combinada a um **pepper** secreto do servidor via HMAC-SHA256 (`applyPepper`) e derivada com **`scrypt`** usando um **salt aleatório de 16 bytes** por senha e comparação em tempo constante (`timingSafeEqual`).
- **Formato PHC estilo Argon2id**: parâmetros de custo (`ln`, `r`, `p`), versão, `salt` e `hash` são concatenados na string padronizada PHC:
  ```text
  $scrypt$v=1$ln=14,r=8,p=1$<salt_base64>$<hash_base64>
  ```
  O projeto não utilizou Argon2id diretamente — apesar de ser o padrão ideal em muitas stacks — para evitar a necessidade de dependência nativa/externa adicional, mantendo segurança equivalente com `scrypt` + `salt` + `pepper` nativos do Node.

### Autenticação JWT Stateless com Cookies `HttpOnly`

Implementada em `src/adapters/token.ts` e `src/adapters/cookies.ts`:

- O Access Token é um **JWT (`HS256`) stateless** armazenado em cookie **`HttpOnly`** (impedindo acesso via JavaScript/XSS e mitigando roubo de sessão em `localStorage`), acompanhado de Refresh Token em cookie `HttpOnly` com rotação e revogação no banco (`refresh_token`).
- Também aceita `Authorization: Bearer <token>` como fallback para clientes REST e testes automatizados.

### Sistema de Migrations Inspirado no Alembic (`src/infra/db/migrator.ts`)

Baseado no modelo de grafo de revisões do **Alembic** (Python), porém escrito de forma idiomática para JavaScript/TypeScript com **callbacks tipados** em vez de scripts imperativos externos:

- Cada migration em `backend/migrations/` (`001` a `011`) usa `migrate({ id, dependsOn, upgrade: (db) => { ... }, down: (db) => { ... } })`.
- O executor (`orderMigrations`) valida unicidade de IDs, detecta ciclos, ordena topologicamente por `dependsOn` e aplica/reverte revisões transacionalmente no SQLite.

---

## Arquitetura do Frontend (`frontend/`)

Aplicação SPA em **Vue 3 (`<script setup lang="ts">`) + Vue Router + TypeScript estrito**.

### Design Atômico Estrito

Os componentes em `frontend/src/components/` seguem separação rígida por responsabilidade:

- **`atoms/`**: componentes puros (`BaseButton`, `BaseInput`, `BaseTextarea`, `DifficultyBadge`, `HeadingText`, `NavLink`, `QuoteBlock`, `SegmentedTabButton`, `TagChip`, `ThemeOptionPill`, `UserAvatar`). Não possuem lógica de negócio, chamadas de API ou acoplamento de dimensões externas (`width`/`height`/`margin`), comunicando-se apenas por props/emits.
- **`molecules/` & `organisms/`**: composições reutilizáveis de interface (`AppHeader`, `ContentSwitch`, `CourseCard`, `ContinueCourseCard`, `PlanCard`, `FaqAccordionItem`, `LessonListItem`, `CourseModuleGroup`, `ProfileSideTabs`, `AvatarDropzone`, `AdminShell`, `CourseSubTabs`, `VideoPlayer`).
- **`player/`**: controles especializados do player (`PlayerPlayPauseButton`, `PlayerSkipButton`, `PlayerSeekbar`, `PlayerVolumeControl`, `PlayerTimePill`, `PlayerQualityMenu`, `PlayerFullscreenButton`).
- **`pages/`**: orquestração de telas públicas, de aluno (`/cursos`, `/cursos/:courseSlug`, `/aulas/:lessonSlug`, `/planos`, `/perfil/conta`, `/perfil/preferencias`, `/entrar`) e administrativas (`/admin/planos`, `/admin/cursos`, `/admin/cursos/novo`, `/admin/cursos/:courseId`, `/admin/modulos/:moduleId/aulas/nova`, `/admin/aulas/:lessonId`, `/admin/alunos`).

### BEM CSS + Variáveis CSS Internas + Tokens

- As classes seguem convenção **BEM** (ex.: `.c-button`, `.c-button__label`, `.c-plan-card__cta`) combinadas com classes de estado (`.is-active`, `.is-hover`, `.is-disabled`, `.is-open`, `.is-danger`).
- Tokens globais ficam em `src/styles/primitives.css` e `src/styles/semantic.css` (temas Light e Dark via `[data-theme]` / `prefers-color-scheme`), enquanto cada componente define **CSS Custom Properties internas** (ex.: `--btn-bg`, `--btn-fg`, `--tab-shift`) alteradas apenas pelas classes de estado para facilitar a estilização sem espalhar seletores complexos.

### State Machines e Composables

- **State Machines (`src/machines/create-state-machine.ts`)**: máquina de estados finita e funcional usada para governar estados e transições válidas dos componentes (botão, acordeão, dropzone, tabs e `video-player-machine.ts`), eliminando combinações inválidas de booleanos.
- **Composables (`src/composables/`)**: encapsulam toda a lógica fora da árvore de átomos:
  - `composables/api/`: cliente HTTP (`api-client.ts` com `credentials: 'include'` e single-flight refresh em `401`), estado de sessão (`useAuthSession.ts`) e hooks dedicados por recurso.
  - `composables/theme/`: preferência de tema (`claro`, `escuro`, `sistema`).
  - `composables/useAccountNavigation.ts` & `composables/useLessonModePreference.ts`: navegação lateral e persistência do modo vídeo/texto entre aulas.

### Video Player com Padrão Mediator (`src/composables/player/useVideoPlayerMediator.ts`)

Para evitar transformar o player em uma única interface acoplada onde todos os botões trocam props/eventos diretamente ou dependem uns dos outros, o módulo `VideoPlayer.vue` implementa o padrão **Mediator** via `provide` / `inject` tipado (`VIDEO_PLAYER_KEY: InjectionKey<VideoPlayerMediator>`):

- O componente raiz instancia `provideVideoPlayer(...)`, conectando o elemento `<video>`, o **`hls.js`** (`master.m3u8` com troca de qualidades `720p` / `1080p` / `Auto`), a máquina de estados `video-player-machine.ts` e o heartbeat de progresso (`watched_seconds`).
- Cada controle em `components/player/` consome apenas `useVideoPlayer()` para ler estado reativo (`deep readonly`) e disparar comandos (`togglePlay`, `skipBy`, `seekTo`, `setVolume`, `toggleMute`, `setQualityLevel`, `toggleFullscreen`), permanecendo completamente desacoplado dos demais controles.
