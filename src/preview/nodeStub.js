// Browser stand-ins for node built-ins imported (but not used at runtime) by the synthetic seed generator.
const noop = () => '';
export const fileURLToPath = noop;
export const resolve = noop;
export const dirname = noop;
export const relative = noop;
export const join = noop;
export const createHash = () => { throw new Error('not available in preview'); };
export default { resolve, dirname, relative, join, fileURLToPath, mkdirSync: noop, writeFileSync: noop, readFileSync: noop };
