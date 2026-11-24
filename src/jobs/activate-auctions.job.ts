import { logger } from '../common/utils/logger';
import { activateDueAuctions } from '../modules/auctions/auctions.finalize';

export async function runActivateAuctions() {
  const n = await activateDueAuctions();
  if (n) logger.info({ activated: n }, 'activated scheduled auctions');
  return n;
}
