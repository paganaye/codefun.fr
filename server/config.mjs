/** Indentation JSON explicite, sans variable d'environnement. */
export const PRETTY_JSON = process.argv.includes('--pretty-json')

/** Local-only player 1 bootstrap; pnpm dev passes this flag. */
export const LOCAL_DEV_OWNER = process.argv.includes('--dev-owner')
