# 01 - HTTP Server, Radix Tree Router, Middlewares e Schema Parser

## 1. Radix Tree (`src/core/router/radix-tree.ts`)
- Estrutura de dados **imutável** baseada em Árvore Radix (Prefix Tree) para resolução rápida de rotas.
- Implementação 100% funcional (sem `class`), utilizando `type`/`interface` com `readonly` e funções puras de inserção (`insertRoute`) e busca (`matchRoute`).
- Deve suportar:
  - Segmentos estáticos: `/courses`, `/auth/login`, `/users/me`
  - Segmentos dinâmicos com parâmetros: `/courses/:slug`, `/lessons/:slug/stream/:file`, `/plans/:plan_id/courses/:course_id`
  - Prioridade de rotas estáticas sobre paramétricas no mesmo nível (ex: `/users/me` antes de `/users/:user_id`; `/lessons/bulk-publish` antes de `/lessons/:lesson_id`).
  - Detecção de conflitos de rota ou preservação de handlers por caminho.
- Retorno de busca (`matchRoute`):
  - `{ matched: true, handler, params: Readonly<Record<string, string>> }` ou `{ matched: false }`.

## 2. Validador e Parser Funcional (`src/core/schema/`)
- Implementação funcional inspirada em Zod/Pydantic, **sem uso de classes**.
- Construtores e compositores principais:
  - `schema({ ... })`: define objeto imutável a partir de um mapa de campos.
  - `field(type, options?)` / tipos base (`string`, `number`, `boolean`, `literal`, `enumOf`, `record`, etc.) com coerções e validações (`min`, `max`, `email`, `regex`, `trim`, `int`, `default`, etc.).
  - `arrayOf(itemSchema, options?)`
  - `optional(innerSchema)`
  - `nullable(innerSchema)`
  - `union(...)` / `discriminatedUnion(...)` (essencial para `content_blocks` heterogêneos).
- Inferência estática obrigatória:
  - Tipo utilitário `Infer<typeof MeuSchema>` que extrai automaticamente o tipo TypeScript imutável (`Readonly<...>` / `readonly` em propriedades e arrays).
- Execução:
  - `parse(input)`: retorna o dado tipado e imutável ou lança erro estruturado de validação (`ValidationError`).
  - `safeParse(input)`: retorna `{ success: true, data }` ou `{ success: false, errors }`, com caminho (`path`), código e mensagem por campo inválido.

## 3. HTTP Router e Pipeline (`src/core/router/router.ts`)
- Separa uma **Radix Tree independente por método HTTP** (`GET`, `POST`, `PATCH`, `DELETE`, `OPTIONS`, etc.).
- Fluxo de execução por requisição `node:http`:
  1. Extrai método e pathname (descartando query string, que é parseada separadamente).
  2. Tenta resolver na Radix Tree do método da requisição.
  3. Se não encontrar na árvore do método, verifica se o mesmo caminho existe em **outros métodos** -> retorna **405 Method Not Allowed** (com header `Allow`). Se não existir em nenhum método -> retorna **404 Not Found**.
  4. Executa a cadeia de **middlewares** composta funcionalmente (ex: `composeMiddlewares`).
  5. Faz leitura e parse do body JSON (com limite de tamanho configurável) / query / path params usando os schemas declarados na rota (exceto rotas de stream/upload raw onde o handler consome o stream diretamente quando configurado).
  6. Entrega ao handler um objeto imutável contendo:
     - `request` (`IncomingMessage`)
     - `response` (`ServerResponse`)
     - `params`: tipado via `Infer<ParamsSchema>`
     - `query`: tipado via `Infer<QuerySchema>`
     - `body`: tipado via `Infer<BodySchema>`
     - `auth` (quando middleware de autenticação estiver aplicado)
  7. Tratamento centralizado de erros: erros de validação (400/422), não autenticado (401), sem permissão (403), não encontrado (404), conflito (409), erro interno (500) sem vazar stack traces em produção.
