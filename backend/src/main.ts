import http from 'node:http';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createApp } from './app.ts';
import { loadEnvConfig } from './config/env.ts';
import { seedCatalogIfEmpty } from './infra/db/seed-catalog.ts';

const closeServer = (server: http.Server): Promise<void> =>
  new Promise<void>((resolveClose, rejectClose) => {
    if (!server.listening) {
      resolveClose();
      return;
    }
    server.close((error?: Error) => {
      if (error !== undefined) {
        rejectClose(error);
        return;
      }
      resolveClose();
    });
  });

export const startServer = async (): Promise<http.Server> => {
  const config = loadEnvConfig();
  const app = createApp(config);
  await app.ensureReady();
  await seedCatalogIfEmpty(app.withUoW, undefined, {
    storagePath: config.storagePath,
    ffmpegPath: config.ffmpegPath,
    ffprobePath: config.ffprobePath,
  });

  const server = http.createServer(app.listener);

  await new Promise<void>((resolveListen, rejectListen) => {
    const onError = (error: Error): void => {
      server.off('listening', onListening);
      rejectListen(error);
    };
    const onListening = (): void => {
      server.off('error', onError);
      resolveListen();
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(config.port, config.host);
  });

  const handleShutdown = (signal: NodeJS.Signals): void => {
    console.log(`[server] Received ${signal}, shutting down gracefully...`);
    void closeServer(server)
      .then(() => {
        process.exit(0);
      })
      .catch((error: unknown) => {
        console.error('[server] Error during shutdown:', error);
        process.exit(1);
      });
  };

  process.once('SIGINT', handleShutdown);
  process.once('SIGTERM', handleShutdown);

  console.log(`[server] Listening on http://${config.host}:${config.port}`);
  return server;
};

const isDirectExecution = (): boolean => {
  const entry = process.argv[1];
  return entry !== undefined && import.meta.url === pathToFileURL(resolve(entry)).href;
};

if (isDirectExecution()) {
  void startServer().catch((error: unknown) => {
    console.error('[server] Fatal startup error:', error);
    process.exit(1);
  });
}
