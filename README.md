# Plataforma de Cursos (MVP)

Repositório da Plataforma de Cursos (backend + frontend).

## Backend

A API do backend está localizada em [`backend/`](./backend) e é executada diretamente em **TypeScript no Node.js 24+**.

Consulte o guia completo de configuração, variáveis de ambiente (`.env`) e execução em [`backend/README.md`](./backend/README.md):

```bash
cd backend
npm install
npm run dev
```

## Frontend

A aplicação web em **Vue 3 + TypeScript** está localizada em [`frontend/`](./frontend), conectada à API em `http://localhost:3000` via cookies `HttpOnly`.

Consulte o guia completo em [`frontend/README.md`](./frontend/README.md):

```bash
cd frontend
npm install
npm run dev
```
