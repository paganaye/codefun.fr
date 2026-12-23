/**
 * Runtime names provided by the script language.
 * User variables, constants, and functions cannot redeclare them: builtins
 * always remain available.
 *
 * Descriptions are user-facing and appear in reserved-name error messages.
 */
export const SCRIPT_BUILTIN_DESCRIPTIONS = {
  player: "données du joueur courant",
  pnj: "PNJ courant dans un script de PNJ",
  bag: "inventaire du joueur",
  screen: "position du joueur à l'écran",
  camera: "déplace et suit la caméra",
  gameConsts: "constantes globales du jeu",
  tile: "référence de tuile",
  game: "variables globales du jeu",
  map: "variables de la carte courante",
  user: "variables du joueur",
  message: "affiche un dialogue bloquant",
  say: "affiche une bulle de parole temporaire",
  think: "affiche une bulle de pensée temporaire",
  notice: "affiche un message d'action temporaire",
  log: "écrit un message dans les logs de l'IDE",
  play: "joue un audio ou un effet",
  stop: "arrête un audio ou tous les audios",
  volume: "lit ou règle le volume utilisateur (music ou sound)",
  wait: "attend un délai en secondes",
  teleport: "téléporte le joueur",
  give: "ajoute un objet à l'inventaire",
  take: "retire un objet de l'inventaire",
  has: "vérifie la présence d'un objet",
  item: "retourne la définition d'un objet",
  itemsWithTag: "liste les objets portant un tag",
  now: "retourne l'horodatage courant en secondes",
  mapTiles: "liste les tuiles de la carte",
  setDecor: "modifie le décor d'une tuile",
  setTitle: "affiche un titre HUD",
  readEvent: "lit un événement joueur",
  send: "envoie un événement joueur",
  IDE: "ouvre l'IDE",
  quit: "quitte le jeu et revient à l'écran de démarrage",
  t: 'traduit un texte, ex. t("texte", "clé")',
  raw: "protège un texte de la traduction automatique",
  prompt: "demande une saisie texte",
  input: "demande une saisie texte",
  ask: "pose une question à choix",
  complete: "marque un niveau comme terminé",
  estTermine: "vérifie si un niveau est terminé",
  isVariant: "vérifie la variante d'une tuile",
  watch: "observe des variables et appelle un callback",
  hud: "crée un HUD scriptable",
  dialog: "crée une fenêtre de dialogue dynamique",
  random: "retourne un nombre aléatoire",
  range: "génère une suite d'entiers",
  len: "retourne la longueur d'une chaîne ou d'un tableau",
  min: "retourne la plus petite valeur",
  max: "retourne la plus grande valeur",
  ceil: "arrondit au nombre entier supérieur",
  floor: "arrondit au nombre entier inférieur",
  round: "arrondit au nombre entier le plus proche",
  walk: "fait marcher le PNJ d'un décalage",
  walkTo: "fait marcher le PNJ vers une tuile",
  stepAway: "fait reculer le joueur d'une case",
  origin: "tuile d'origine du PNJ courant",
  deleteSave: "supprime la sauvegarde",
  load: "charge la sauvegarde",
  save: "sauvegarde la partie",
  pause: "met en pause le PNJ courant",
  reboot: "relance le comportement du PNJ courant",
  resume: "reprend le PNJ courant",
  spawnNpc: "fait apparaître un PNJ",
  despawnNpc: "retire un PNJ",
  getNpcName: "retourne le nom d'un PNJ",
  getNpcVars: "retourne les variables d'un PNJ",
  setNpcVar: "modifie une variable de PNJ",
  setNpcDead: "change l'état mort d'un PNJ",
  setNpcPaused: "met un PNJ en pause",
  resetNpcHome: "remet un PNJ à sa position d'origine",
  approachNpcToPlayer: "fait approcher un PNJ du joueur",
  faceNpcTowardPlayer: "oriente un PNJ vers le joueur",
  facePlayerToward: "oriente le joueur vers une cible",
  stepNpcAway: "fait reculer un PNJ",
  tiltNpc: "incline un PNJ",
  npcPortrait: "retourne le portrait d'un PNJ",
  playerPortrait: "retourne le portrait du joueur",
} as const

export type ScriptBuiltinName = keyof typeof SCRIPT_BUILTIN_DESCRIPTIONS

export const SCRIPT_BUILTIN_NAMES = new Set(Object.keys(SCRIPT_BUILTIN_DESCRIPTIONS))

export function isScriptBuiltinName(name: string): name is ScriptBuiltinName {
  return Object.prototype.hasOwnProperty.call(SCRIPT_BUILTIN_DESCRIPTIONS, name)
}

export function getScriptBuiltinDescription(name: string): string | undefined {
  return isScriptBuiltinName(name) ? SCRIPT_BUILTIN_DESCRIPTIONS[name] : undefined
}

/** Formats a reserved name with its description for user-facing errors. */
export function formatScriptBuiltinName(name: string): string {
  const description = getScriptBuiltinDescription(name)
  return description ? `${name} (${description})` : name
}
