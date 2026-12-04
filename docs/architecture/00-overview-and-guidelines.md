# 00 - Visão Geral, Stack, Paradigma e Diretrizes de Código

Este documento consolida todas as decisões arquiteturais já definidas para o **Backend MVP da Plataforma de Cursos**. Subagentes devem seguir estas regras estritamente sem alterá-las.

## 1. Stack Tecnológica
- **Runtime & HTTP**: Node.js (v24+) utilizando exclusivamente o módulo nativo `node:http` (`http.createServer`).
- **Banco de Dados**: SQLite nativo via `node:sqlite` (`DatabaseSync`), com:
  - `PRAGMA foreign_keys = ON` obrigatório em toda conexão.
  - Suporte a JSON via funções nativas `json()` / `json_extract()`.
- **Política de Dependências**:
  - **Zero bibliotecas externas de runtime ou ORMs** sem autorização explícita.
  - **Exceções autorizadas**: Apenas bibliotecas externas para **JWT** (ex: `jose`) e **FFmpeg** (ex: `fluent-ffmpeg` + binário do sistema `/usr/bin/ffmpeg` / `ffprobe`) para transcodificação HLS.
  - Ferramentas de desenvolvimento (`typescript`, `@types/node`, `eslint`, etc.) são `devDependencies` para compilação e análise estática.

## 2. Paradigma Funcional e Estilo de Código
- **Paradigma Funcional Estrito**:
  - Preferência estrita por funções puras e composicionais que retornam objetos aderentes a interfaces imutáveis (`readonly`).
  - **Proibido** o uso de `class`, `this`, herança (`extends`) e mutação de parâmetros/objetos compartilhados.
  - Injeção de dependências feita exclusivamente via parâmetros de função / fábricas funcionais (`createXxxUseCase(deps)` ou passagem explícita no `withUoW` e adapters).
- **TypeScript (`tsconfig.json`)**:
  - `"strict": true`
  - `"noUncheckedIndexedAccess": true`
  - `"exactOptionalPropertyTypes": true`
  - `"noImplicitReturns": true`
- **ESLint**:
  - Regras estritas proibindo mutação desnecessária (`readonly`, `prefer-const`, sem reatribuição de parâmetros), exigindo tipagem explícita em fronteiras (funções exportadas/handlers/use cases/adapters) e regras funcionais.
- **DTOs (Data Transfer Objects)**:
  - Definidos exclusivamente por interfaces TypeScript imutáveis (`readonly` em todas as propriedades, incluindo arrays como `readonly string[]` ou `Readonly<T>`).

## 3. Arquitetura em Camadas (Fluxo Unidirecional)

```text
[HTTP Server] -> [Radix Tree Router] -> [Middlewares] -> [Routes / Handlers]
                                                                │ (DTOs Imutáveis)
                                                                ▼
                                                          [Use Cases] ──► [Adapters (Hash, JWT, Storage, FFmpeg)]
                                                                │
                                                                ▼
                                                      [Unit of Work (UoW)]
                                                                │
                                                                ▼
                                                         [Repositories]
                                                                │
                                                                ▼
                                                         [SQLite (Nativo)]
```

### Responsabilidade de Cada Camada
1. **Routes / Handlers (`src/modules/*/routes.ts`)**:
   - Recebem requisição já roteada com `params` e `body`/`query` validados pelo parser funcional `Schema`.
   - Convertem para DTOs imutáveis (`Readonly<T>`), invocam o `use_case` correspondente e serializam a resposta HTTP JSON (ou stream no caso de HLS).
   - Não contêm regras de negócio nem SQL.
2. **Use Cases (`src/modules/*/use-cases/*.ts`)**:
   - Funções de fábrica/execução que contêm **exclusivamente** as regras de negócio.
   - Recebem DTOs imutáveis, orquestram transações via `withUoW`, acionam adapters quando necessário e retornam DTOs de saída (ou Result/Erros tipados de domínio).
   - Não conhecem `IncomingMessage`/`ServerResponse` nem SQL direto.
3. **Unit of Work (`src/infra/db/uow.ts`)**:
   - Função de ordem superior `withUoW(options, callback)` que abre conexão, inicia transação, injeta apenas os repositórios requisitados vinculados à mesma conexão, faz `COMMIT`/`ROLLBACK` e garante `close()`.
4. **Repositories (`src/modules/*/repository.ts`)**:
   - Funções que encapsulam SQL puro do `node:sqlite` e mapeamento entre linhas do SQLite e DTOs imutáveis.
   - **Não** gerenciam `BEGIN`/`COMMIT`/`ROLLBACK` nem `close()` diretamente (responsabilidade do UoW).
5. **Adapters (`src/adapters/*.ts`)**:
   - Todo serviço externo, de sistema de arquivos ou criptográfico é isolado atrás de interfaces imutáveis (Ports & Adapters):
     - `PasswordHasherAdapter`
     - `TokenAdapter`
     - `StorageAdapter`
     - `VideoTranscoderAdapter`

## 4. Convenções de Git e Branches
- **Commits**: Seguir **Conventional Commits** (`feat:`, `fix:`, `chore:`, `refactor:`, `test:`, `docs:`, `build:`).
- **Hierarquia de Branches**:
  - `main`: recebe merge **apenas** de branches de versionamento (ex: `release/v1.0.1`).
  - `release/v1.0.1`: branch da versão do backend.
  - `feat/group-*`: branches de agrupamento de features, criadas a partir de `release/v1.0.1` e mergeadas de volta em `release/v1.0.1`.
  - `feat/*` ou `chore/*`: branches de feature individual, criadas a partir de sua branch de grupo e mergeadas nela após validação (build + lint + testes).
