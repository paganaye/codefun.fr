/** Petites règles de français pour les textes générés. */

function stripArticle(name: string): { article: string; rest: string } {
  const trimmed = name.trim()
  const match = /^(le|la|les|l['’])\s*/i.exec(trimmed)
  if (!match) return { article: '', rest: trimmed }
  return {
    article: match[1]!.toLowerCase().replace('’', "'"),
    rest: trimmed.slice(match[0].length).trim(),
  }
}

/**
 * Complément pour « speak to … » :
 * `Le Sage` → `au Sage`, `La Marchande` → `à la Marchande`,
 * `L'Ancien` → `à l'Ancien`, `Les Gardes` → `aux Gardes`.
 */
export function aPersonne(name: string): string {
  const { article, rest } = stripArticle(name)
  if (!rest) return `à ${name.trim()}`
  if (article === 'le') return `au ${rest}`
  if (article === 'la') return `à la ${rest}`
  if (article === 'les') return `aux ${rest}`
  if (article === "l'") return `à l’${rest}`
  return `à ${name.trim()}`
}
