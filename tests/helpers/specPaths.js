// Resolves master specification documents. The specs are mastered in an external repository
// (ASCANALYST_All_Modules/ASCANALYST_MD_SPECS) that is not present on every machine; each spec is
// mirrored in-repo under docs/phases/. Resolution order:
//   1. $ASCANALYST_SPECS_DIR/<phase>/<file>
//   2. ../ASCANALYST_All_Modules/ASCANALYST_MD_SPECS/<phase>/<file> (sibling checkout)
//   3. e:/medicalAI/ASCANALYST_All_Modules/ASCANALYST_MD_SPECS/<phase>/<file> (legacy author path)
//   4. docs/phases/<file> (in-repo mirror)
// Callers still assert existence and content on the resolved file, so a missing or empty spec fails.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

export function resolveSpecPath(phaseDir, fileName) {
  const roots = [
    process.env.ASCANALYST_SPECS_DIR,
    path.resolve(REPO_ROOT, '..', 'ASCANALYST_All_Modules', 'ASCANALYST_MD_SPECS'),
    'e:/medicalAI/ASCANALYST_All_Modules/ASCANALYST_MD_SPECS',
  ].filter(Boolean);
  for (const root of roots) {
    const candidate = path.join(root, phaseDir, fileName);
    if (fs.existsSync(candidate)) return candidate;
  }
  return path.join(REPO_ROOT, 'docs', 'phases', fileName);
}
