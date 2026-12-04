# 04 - Modelagem de Entidades (SQLite)

Todas as tabelas devem ser criadas com `PRAGMA foreign_keys = ON`.
- **IDs**: `INTEGER PRIMARY KEY AUTOINCREMENT` em todas as entidades (FKs como `INTEGER`).
- **Timestamps**: `TEXT` em formato ISO-8601 no fuso `America/Sao_Paulo` (`YYYY-MM-DDTHH:mm:ss.sss-03:00`).
- **Booleanos**: `INTEGER` (`0` ou `1`) com `CHECK (col IN (0, 1))`.
- **Colunas JSON**: `TEXT` com `CHECK (json_valid(col))` quando aplicável.

## 1. Usuários e Autenticação
### `users`
- `id` (PK)
- `email` (UNIQUE, NOT NULL)
- `username` (UNIQUE ou NOT NULL)
- `password_hash` (NOT NULL - formato PHC)
- `profile_picture` (NULLABLE)
- `preferences` (TEXT JSON, NOT NULL default `'{}'`)
- `role` (NOT NULL, ex: `'student'` | `'admin'`)
- `active` (INTEGER 0|1, NOT NULL default 1)
- `created_at` (NOT NULL)
- `updated_at` (NOT NULL)

### `refresh_token`
- `id` (PK)
- `token_hash` (NOT NULL, UNIQUE/INDEX)
- `user_id` (FK -> `users.id` ON DELETE CASCADE)
- `revoked` (INTEGER 0|1, NOT NULL default 0)
- `expires_at` (NOT NULL)
- `created_at` (NOT NULL)

## 2. Planos e Controle de Acesso
### `plans`
- `id` (PK)
- `name` (NOT NULL)
- `value` (INTEGER/REAL - preço, NOT NULL)
- `created_at` (NOT NULL)
- `updated_at` (NOT NULL)

### `user_plan`
- `id` (PK)
- `user_id` (FK -> `users.id` ON DELETE CASCADE)
- `plan_id` (FK -> `plans.id` ON DELETE RESTRICT/CASCADE)
- `payment_value` (NOT NULL)
- `created_at` (NOT NULL)
- `expires_at` (NOT NULL)

### `plan_courses`
- `plan_id` (FK -> `plans.id` ON DELETE CASCADE)
- `course_id` (FK -> `courses.id` ON DELETE CASCADE)
- PK composta `(plan_id, course_id)`

## 3. Catálogo, Módulos e Aulas (HLS + Rich Text Blocks)
### `categories`
- `id` (PK)
- `name` (UNIQUE, NOT NULL)
- `created_at` (NOT NULL)
- `updated_at` (NOT NULL)

### `categories_courses`
- `category_id` (FK -> `categories.id` ON DELETE CASCADE)
- `course_id` (FK -> `courses.id` ON DELETE CASCADE)
- PK composta `(category_id, course_id)`

### `courses`
- `id` (PK)
- `name` (NOT NULL)
- `slug` (UNIQUE, NOT NULL)
- `description` (TEXT, NOT NULL)
- `thumbnail_url` (TEXT NULLABLE)
- `created_at` (NOT NULL)
- `updated_at` (NOT NULL)

### `modules`
- `id` (PK)
- `course_id` (FK -> `courses.id` ON DELETE CASCADE)
- `title` (NOT NULL)
- `order` (INTEGER NOT NULL)
- `created_at` (NOT NULL)
- `updated_at` (NOT NULL)

### `lessons`
- `id` (PK)
- `module_id` (FK -> `modules.id` ON DELETE CASCADE)
- `title` (NOT NULL)
- `slug` (UNIQUE, NOT NULL)
- `description` (TEXT, NOT NULL)
- `difficulty` (TEXT, NOT NULL)
- `video_status` (TEXT NULLABLE: `NULL | 'pending' | 'processing' | 'ready' | 'failed'`)
- `video_duration` (INTEGER NULLABLE, segundos extraídos do manifesto `.m3u8`)
- `content_blocks` (TEXT JSON, NOT NULL default `'[]'`, array de blocos `{ title, body, cite?, image? }` validado pelo Schema)
- `reading_duration` (INTEGER NOT NULL default 0, segundos informados pelo admin)
- `is_free` (INTEGER 0|1, NOT NULL default 0)
- `published` (INTEGER 0|1, NOT NULL default 0)
- `order` (INTEGER NOT NULL)
- `created_at` (NOT NULL)
- `updated_at` (NOT NULL)

## 4. Progresso do Aluno
### `user_lessons`
- `id` (PK)
- `user_id` (FK -> `users.id` ON DELETE CASCADE)
- `lesson_id` (FK -> `lessons.id` ON DELETE CASCADE)
- `watched_seconds` (INTEGER NOT NULL default 0)
- `completed` (INTEGER 0|1, NOT NULL default 0)
- `completed_at` (NULLABLE)
- `updated_at` (NOT NULL)
- UNIQUE `(user_id, lesson_id)`
