import { logger } from '../common/utils/logger';
import { finalizeDueAuctions } from '../modules/auctions/auctions.finalize';

export async function runFinalizeAuctions() {
  const n = await finalizeDueAuctions();
  if (n) logger.info({ finalized: n }, 'finalized auctions');
  return n;
}
