/** Shared player access rules for the REST API and MCP tools. */

export function isAdmin(player) {
  return player?.role === 'admin'
}

/** True when the player owns the game record. */
export function ownsGame(game, player) {
  if (!player || !game) return false
  const ownerUid = game.ownerUid ?? game.ownerPuid
  return ownerUid === player.uid
}

export function canEditGame(game, player) {
  if (!player || !game) return false
  if (isAdmin(player)) return true
  const ownerUid = game.ownerUid ?? game.ownerPuid
  return !ownerUid || ownerUid === 'local' || ownerUid === player.uid
}

/** Un jeu non publié ou privé reste réservé à son propriétaire et aux gods. */
export function canPlayGame(game, player, publication) {
  if (!game) return false
  if (canEditGame(game, player)) return true
  if (publication && publication.published === false) return false
  return game.visibility !== 'private'
}
