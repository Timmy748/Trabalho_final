# 05 - Regras de Negócio e Mapa de Rotas RESTful

## 1. Regras de Negócio Principais
1. **Visibilidade e Publicação por Aula**:
   - Controle de publicação fica **exclusivamente** em `lessons.published`.
   - Vitrine pública (`GET /courses`): lista **apenas** cursos que possuam ao menos 1 aula com `published = 1`.
   - Ao abrir um curso (`GET /courses/:slug`): aluno/visitante visualiza apenas módulos e aulas com `published = 1` (admin pode precisar visualizar tudo ou usar rota administrativa de módulos).
   - Publicação em lote (`PATCH /courses/:course_id/lessons/publish` e `PATCH /lessons/bulk-publish`): quando `published = true` e houver qualquer aula com `video_status` em `'processing'` ou `'failed'`, **recusa o lote inteiro** (`409 Conflict`) com rollback transacional.
2. **Permissão de Acesso às Aulas e Streaming HLS**:
   - Aulas com `is_free = 1` e `published = 1` são acessíveis sem plano ativo e **sem login** (visitantes anônimos permitidos).
   - Demais aulas exigem usuário autenticado com registro ativo em `user_plan` (`expires_at > now()`) vinculado ao curso da aula via `plan_courses` (ou usuário `admin`).
   - `GET /lessons/:slug/stream/:file` resolve `slug` -> `lesson_id`, valida permissão e faz stream direto do disco (`/storage/videos/{lesson_id}/{file}`).
3. **Continuidade e Progresso**:
   - Player envia `watched_seconds` periodicamente (~15s) e em pausa/saída via `PATCH /lessons/:lesson_id/progress`.
   - `GET /courses/:course_id/progress` calcula `%` de conclusão e lista aulas finalizadas pelo aluno.

## 2. Mapa de Rotas

### 5.1. Autenticação (`/auth`)
- `POST /auth/register` — Cadastro de novo usuário (Público)
- `POST /auth/login` — Autenticação, retorna `access_token` + `refresh_token` (Público)
- `POST /auth/refresh` — Renova `access_token` a partir do `refresh_token` (Público)
- `POST /auth/logout` — Revoga o `refresh_token` atual (Autenticado)

### 5.2. Perfil e Gestão de Usuários (`/users`)
- `GET /users/me` — Dados do usuário logado e plano ativo (Autenticado)
- `PATCH /users/me` — Atualiza perfil (`username`, `preferences`, `profile_picture`, `senha`) (Autenticado)
- `DELETE /users/me` — Desativa ou exclui a própria conta (Autenticado)
- `GET /users` — Lista usuários com paginação e filtros (Admin)
- `GET /users/:user_id` — Detalhes de um usuário específico (Admin)
- `PATCH /users/:user_id` — Altera `role` ou status `active` (Admin)
- `POST /users/:user_id/plan` — Atribui ou renova manualmente um plano para o usuário (Admin)

### 5.3. Planos (`/plans`)
- `GET /plans` — Lista planos disponíveis (Público / Autenticado)
- `GET /plans/:plan_id` — Detalhes do plano e cursos inclusos (Público / Autenticado)
- `POST /plans` — Cria novo plano (Admin)
- `PATCH /plans/:plan_id` — Atualiza dados do plano (Admin)
- `DELETE /plans/:plan_id` — Remove um plano (Admin)
- `POST /plans/:plan_id/courses` — Vincula cursos ao plano (Admin)
- `DELETE /plans/:plan_id/courses/:course_id` — Remove vínculo de curso com o plano (Admin)

### 5.4. Categorias (`/categories`)
- `GET /categories` — Lista todas as categorias (Público)
- `POST /categories` — Cria nova categoria (Admin)
- `PATCH /categories/:category_id` — Atualiza nome da categoria (Admin)
- `DELETE /categories/:category_id` — Remove categoria (Admin)

### 5.5. Cursos (`/courses`)
- `GET /courses` — Lista cursos com aulas publicadas (`?category_id=`, `?search=`) (Público)
- `GET /courses/:slug` — Detalhes do curso, módulos e aulas publicadas (Público / Autenticado)
- `POST /courses` — Cria novo curso (Admin)
- `PATCH /courses/:course_id` — Atualiza metadados e `thumbnail_url` (Admin)
- `PATCH /courses/:course_id/lessons/publish` — Publica/despublica aulas elegíveis do curso (`{ "published": bool }`) (Admin)
- `DELETE /courses/:course_id` — Remove curso (Admin)

### 5.6. Módulos (`/modules`)
- `GET /courses/:course_id/modules` — Lista módulos ordenados de um curso (Admin / Autenticado)
- `POST /courses/:course_id/modules` — Cria novo módulo no curso (Admin)
- `PATCH /modules/:module_id` — Atualiza título do módulo (Admin)
- `PATCH /courses/:course_id/modules/reorder` — Reordena módulos em lote (`{ "module_ids": [...] }`) (Admin)
- `DELETE /modules/:module_id` — Remove módulo (Admin)

### 5.7. Aulas e Streaming HLS (`/lessons`)
- `GET /lessons/:slug` — Metadados da aula, `video_status` e `content_blocks` (Autenticado / Free)
- `GET /lessons/:slug/stream/:file` — Entrega `master.m3u8` e segmentos `.ts`/`.m4s` com validação de acesso (Autenticado / Free)
- `POST /modules/:module_id/lessons` — Cria aula dentro do módulo (Admin)
- `PATCH /lessons/:lesson_id` — Atualiza metadados, `content_blocks`, `is_free` e `published` (Admin)
- `PATCH /lessons/bulk-publish` — Publica/despublica aulas selecionadas (`{ "lesson_ids": [...], "published": bool }`) (Admin)
- `PATCH /modules/:module_id/lessons/reorder` — Reordena aulas em lote e/ou move entre módulos (`{ "lesson_ids": [...] }`) (Admin)
- `DELETE /lessons/:lesson_id` — Remove aula e seus arquivos HLS (Admin)
- `POST /lessons/:lesson_id/video` — Upload do vídeo bruto e disparo de transcodificação HLS via Worker (Admin)
- `GET /lessons/:lesson_id/video/status` — Consulta status do processamento HLS (`video_status`) (Admin)
- `DELETE /lessons/:lesson_id/video` — Remove apenas vídeo/segmentos HLS e reseta `video_status` para `null` (Admin)

### 5.8. Progresso do Aluno
- `GET /courses/:course_id/progress` — Retorna `%` de conclusão e aulas finalizadas pelo aluno (Autenticado)
- `PATCH /lessons/:lesson_id/progress` — Atualiza `watched_seconds` da aula (Autenticado)
- `POST /lessons/:lesson_id/complete` — Marca aula como concluída (`completed = 1`) (Autenticado)
- `DELETE /lessons/:lesson_id/complete` — Desmarca conclusão da aula (Autenticado)
