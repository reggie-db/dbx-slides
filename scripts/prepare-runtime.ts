// The lightweight workspace package owns runtime preparation for every release format.
import { resolve } from 'node:path';
import { prepareRuntime } from '../packages/slides/src/runtime.ts';
export {
  prepareRuntime,
  requireBunVersion,
  RUNTIME_LOCKFILE,
  RUNTIME_READY_FILE,
} from '../packages/slides/src/runtime.ts';

if (import.meta.main) await prepareRuntime(resolve(import.meta.dir));
