# 03 - Adapters, Segurança de Senhas, Storage e Worker HLS

Todos os serviços externos, criptográficos e de I/O são isolados atrás de interfaces imutáveis (Ports & Adapters).

## 1. PasswordHasherAdapter (`src/adapters/password-hasher.ts`)
- Implementado utilizando exclusivamente `node:crypto` (`crypto.argon2` se disponível na versão do Node 24, ou `crypto.scrypt`).
- **Salt + Pepper**:
  - Salt criptograficamente aleatório por senha via `crypto.randomBytes`.
  - Aplicação de `pepper` secreto carregado via variável de ambiente antes da derivação da chave.
- **Normalização e Formato PHC**:
  - Função pura de normalização de senha (Unicode **NFKC** via `password.normalize('NFKC')`).
  - Funções puras `serializePhc(...)` e `parsePhc(hash)` seguindo o padrão PHC:
    `$algoritmo$v=19$m=...,t=...,p=...$saltBase64$hashBase64`
  - Comparação em tempo constante via `crypto.timingSafeEqual`.
  - Suporte à evolução de parâmetros sem quebrar hashes antigos (o `verify` lê os parâmetros diretamente do hash armazenado).

## 2. TokenAdapter (`src/adapters/token.ts`)
- Assinatura e verificação de JWT implementadas usando biblioteca externa autorizada (`jose`) ou `node:crypto` com **HS256** (HMAC-SHA256 com `JWT_SECRET` de variável de ambiente).
- Geração de tokens opacos/aleatórios e hash SHA-256 via `node:crypto` para armazenamento seguro de `Refresh_token.Token_hash` no banco (nunca armazenar refresh token em texto puro).
- Verificação de assinatura e validação de expiração (`exp`).
- Suporte no middleware/rotas de auth a cookies `HttpOnly` (`SameSite=Lax`, `Path=/`, compatível com navegador anônimo) + fallback para `Authorization: Bearer`.

## 3. StorageAdapter (`src/adapters/storage.ts`)
- Operações puras/assíncronas encapsuladas sobre `node:fs` / `node:fs/promises`:
  - **Vídeos HLS**: diretório isolado por aula `/storage/videos/{lesson_id}/` contendo `master.m3u8` e segmentos `.ts`/`.m4s` (e playlists variantes se ABR).
  - **Outros Assets** (thumbnails, fotos de perfil, etc.): diretório separado `/storage/assets/...`.
  - **Temporários de upload**: `/storage/tmp/` para arquivo bruto antes da transcodificação.
- Proteção obrigatória contra **Path Traversal** ao resolver `{file}` em `/lessons/:slug/stream/:file` (validar nome de arquivo seguro, impedir `..`, `/`, `\`).
- Suporte a `createReadStream` com MIME types corretos (`.m3u8` -> `application/vnd.apple.mpegurl`, `.ts` -> `video/mp2t`, `.m4s` -> `video/iso.segment`) e remoção recursiva de diretório ao deletar aula ou vídeo.

## 4. VideoTranscoderAdapter & Worker HLS (`src/adapters/video-transcoder.ts` + `src/workers/hls-worker.ts`)
- Fluxo de upload (`POST /lessons/:lesson_id/video`):
  1. Faz parse nativo de `multipart/form-data` (streaming sem dependências externas) e salva o vídeo bruto em `/storage/tmp/`.
  2. Atualiza no SQLite `video_status = 'pending'`.
  3. Despacha tarefa para thread separada usando `node:worker_threads`.
- Fluxo no Worker:
  1. Atualiza `video_status = 'processing'`.
  2. Executa FFmpeg via `VideoTranscoderAdapter` gerando HLS ABR em **720p e 1080p** no diretório plano `/storage/videos/{lesson_id}/`: `master.m3u8`, `720p.m3u8`, `1080p.m3u8` e segmentos (`720p_%03d.ts`, `1080p_%03d.ts`), compatível com `/lessons/:slug/stream/:file`.
  3. Extrai duração exata do manifesto `.m3u8` (ou `ffprobe`) em segundos inteiros (`video_duration`).
  4. Remove o arquivo bruto temporário.
  5. Atualiza `video_status = 'ready'` e `video_duration` no banco (ou `video_status = 'failed'` em caso de erro, garantindo limpeza do temporário).
