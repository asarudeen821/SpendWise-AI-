import { purgeJobsEverywhere } from '../../services/contracts/extract.service';

/**
 * Read a contract with AI: readings never saved are deleted after 30 days, and saved ones drop their copy
 * of the file (the contract keeps its own document).
 */
export async function purgeExtractJobs() {
  return { removed: await purgeJobsEverywhere() };
}
