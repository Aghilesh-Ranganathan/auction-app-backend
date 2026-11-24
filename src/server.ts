import { createApp } from './app';
import { prisma } from './config/database';
import { env } from './config/env';
import { logger } from './common/utils/logger';
import { startJobs } from './jobs';

const app = createApp();
const server = app.listen(env.PORT, () => {
  logger.info(`API listening on :${env.PORT} (docs: /api/docs)`);
  if (env.ENABLE_JOBS === 'true') startJobs();
});

const shutdown = async () => {
  server.close();
  await prisma.$disconnect();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
