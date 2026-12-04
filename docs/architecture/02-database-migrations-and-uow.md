# 02 - Banco de Dados (SQLite), Sistema de Migrations e Unit of Work

## 1. Conexão SQLite (`src/infra/db/connection.ts`)
- Utiliza exclusivamente o módulo nativo `node:sqlite` (`DatabaseSync`).
- Toda abertura de conexão deve executar:
  - `PRAGMA foreign_keys = ON;`
  - `PRAGMA journal_mode = WAL;` (recomendado para concorrência de leitura e worker de vídeo)
  - `PRAGMA busy_timeout = 5000;`
- Uso de funções JSON nativas do SQLite (`json()`, `json_extract()`, `json_valid()`) para colunas JSON (`Users.Preferences`, `Lessons.Content_blocks`).

## 2. Sistema de Migrations (`/migrations` e `src/infra/db/migrator.ts`)
- Arquivos de migração armazenados na pasta `/migrations` (ou `backend/migrations/`).
- Cada arquivo define sua migração através da função:
  ```ts
  migrate({
    id: '001_create_users',
    dependsOn: null, // ou ID da migração anterior
    upgrade: (db) => { /* SQL puro: CREATE TABLE, CREATE INDEX, etc. */ },
    down: (db) => { /* SQL puro: DROP TABLE, etc. */ },
  })
  ```
- **Cadeia ordenada**:
  - `dependsOn` aponta para o `id` da migração anterior (ou `null` para a primeira), formando uma lista encadeada validada em tempo de execução (rejeita ciclos, órfãos ou duplicatas).
- **Tabela de controle `_migrations`**:
  - Rastreia `id`, `applied_at` no SQLite para aplicar apenas pendentes (em ordem topológica/encadeada) e permitir rollback controlado em ordem reversa via `down`.

## 3. Unit of Work (`src/infra/db/uow.ts`)
- Função de ordem superior: `withUoW(options, callback)`.
- `options` declara quais repositórios o use case precisa (ex: `{ users: true, userPlan: true }`).
- Cria/abre uma única conexão `DatabaseSync` para a operação, instancia **apenas** os repositórios solicitados vinculados à mesma conexão e os entrega em um objeto imutável (`Readonly<SelectedRepos>`).
- **Ciclo de vida automático**:
  1. Abre conexão e configura PRAGMAs.
  2. Inicia transação (`BEGIN` ou `BEGIN IMMEDIATE` para operações de escrita).
  3. Executa `await callback(repos)` (ou síncrono/assíncrono compatível).
  4. Em caso de sucesso: executa `COMMIT`.
  5. Em caso de exceção: executa `ROLLBACK` automaticamente e propaga o erro.
  6. Bloco `finally`: garante `db.close()` independentemente do resultado.

## 4. Repositories (`src/modules/*/repository.ts`)
- Fábricas funcionais puras: `createUsersRepository(db)` retornando um objeto `readonly` de funções de acesso a dados.
- Encapsulam SQL puro com prepared statements parametrizados (`db.prepare(...)`, zero concatenação de input de usuário).
- Convertem registros SQLite (`0`/`1`, JSON string) para DTOs imutáveis (`boolean`, objetos `readonly`).
- Nunca iniciam/fecham transações nem fecham `db`.
