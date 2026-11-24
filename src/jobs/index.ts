import cron from 'node-cron';
import { logger } from '../common/utils/logger';
import { runActivateAuctions } from './activate-auctions.job';
import { runFinalizeAuctions } from './finalize-auctions.job';

let running = false;
const guarded = (name: string, fn: () => Promise<unknown>) => async () => {
  if (running) return; // don't overlap ticks within this process; DB locks cover other instances
  running = true;
  try { await fn(); } catch (err) { logger.error({ err }, `${name} job failed`); } finally { running = false; }
};

export function startJobs() {
  // Activate first so a just-started auction is open; then close anything overdue.
  const tick = guarded('auction-lifecycle', async () => {
    await runActivateAuctions();
    await runFinalizeAuctions();
  });
  cron.schedule('* * * * *', tick);
  void tick(); // catch up immediately after a restart
  logger.info('auction jobs scheduled (every minute)');
}
