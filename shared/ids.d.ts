export const ID_PATTERN: RegExp
export const ID_MAX_LENGTH: number
export function normalizeId(value: unknown): string
export function isValidId(value: unknown): value is string
export function idError(value: unknown, label?: string): string | null
