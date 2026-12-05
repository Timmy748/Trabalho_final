# Plataforma de Cursos — Frontend Vue 3

Interface web em **Vue 3 (`<script setup lang="ts">`) + Vite + TypeScript estrito**, construída seguindo **Design Atômico**, **BEM CSS**, **State Machines** funcionais, **Kubai Icons (`kubai-icons-vue`)**, player **HLS (`hls.js`)** sob padrão **Mediator** (`provide` / `inject`) e micro-interações inspiradas nas regras de Emil Kowalski.

---

## Pré-requisitos

- **Node.js `v24.11.1+`** e **npm**
- Backend rodando em `http://localhost:3000` (veja [`../backend/README.md`](../backend/README.md))

---

## Configuração (`.env`)

```bash
cd frontend
cp .env.example .env
```

| Variável | Descrição | Padrão |
|---|---|---|
| `VITE_API_BASE_URL` | URL base da API do backend | `http://localhost:3000` |

---

## Como Rodar

Dentro da pasta `frontend/`:

```bash
# Instalar dependências
npm install

# Rodar servidor de desenvolvimento Vite (http://localhost:5173)
npm run dev
```

---

## Scripts de Qualidade, Testes e Build

```bash
# Checagem estrita de tipos (vue-tsc --noEmit)
npm run typecheck

# Linter ESLint (Vue + TypeScript strict)
npm run lint

# Suíte de testes unitários e de componentes (Vitest)
npm run test

# Build de produção em frontend/dist/
npm run build
```

---

## Estrutura de Pastas (`frontend/src/`)

- `styles/`: `primitives.css`, `semantic.css` (Light + Dark `[data-theme="dark"]` / `prefers-color-scheme`), `motion.css` e `base.css`
- `machines/`: `create-state-machine.ts` e `video-player-machine.ts`
- `utils/`: `gaussian-wave.ts` (distribuição normal + mola rAF das tabs laterais) e `formatters.ts`
- `composables/`:
  - `api/`: `api-client.ts`, `useAuthSession.ts`, `useApiOperation.ts` e composables dedicados por rota (`auth`, `users`, `plans`, `categories`, `courses`, `modules`, `lessons`, `progress`)
  - `player/`: `useVideoPlayerMediator.ts` (`VIDEO_PLAYER_KEY`, `provideVideoPlayer`, `useVideoPlayer`)
  - `theme/`: `useThemePreference.ts` (`light` | `dark` | `system`)
- `components/`:
  - `atoms/`: componentes puros guiados exclusivamente por props e CSS variables internas (sem `width`, `height` ou `margin`)
  - `player/`: controles conectados ao Mediator (`PlayerPlayPauseButton`, `PlayerSeekbar`, `PlayerVolumeControl`, `PlayerQualityMenu`, `PlayerTimePill`, `PlayerSkipButton`, `PlayerFullscreenButton`)
  - `molecules/` & `organisms/`: `AppHeader`, `ContentSwitch`, `ContinueCourseCard`, `CourseCard`, `PlanCard`, `FaqAccordionItem`, `LessonListItem`, `CourseModuleGroup`, `ProfileSideTabs`, `AvatarDropzone` e `VideoPlayer`
- `pages/` & `router/`: `/cursos`, `/cursos/:courseSlug`, `/aulas/:lessonSlug`, `/planos`, `/perfil/conta`, `/perfil/preferencias` e `/entrar` (tela temporária até o wireframe definitivo de login no Figma)
