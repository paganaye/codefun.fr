<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import type { SaveListItem, GameMeta, GameVersion } from '@/game/api'
import { GameData } from '@/game/gameData'
import { bootDone, bootProgress, traceBootPhase } from '@/boot'

const DEFAULT_GAME_ID = 'g2'
const loading = ref(true)
const creating = ref(false)
const openingIde = ref(false)
const creatingGame = ref(false)
const createGameOpen = ref(false)
const newGameName = ref('')
const newGameLibrary = ref('g1')
const createGameError = ref('')
const error = ref('')
const notice = ref('')
const saves = ref<SaveListItem[]>([])
const games = ref<GameMeta[]>([])
const gameId = ref(DEFAULT_GAME_ID)
const versions = ref<GameVersion[]>([])
const selectedVersion = ref<number | null>(null)
const loadingVersions = ref(false)
const joinUrl = ref('')
type GameMenuTab = 'code' | 'play'
const activeTab = ref<GameMenuTab>('play')
const hostname = window.location.hostname
const environmentName = computed(() => {
  if (hostname === 'test.codefun.fr') return 'Codefun Test'
  if (hostname === 'codefun.fr' || hostname === 'www.codefun.fr') return 'Codefun'
  if (
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '::1' ||
    hostname === '[::1]'
  ) {
    return 'Codefun Local'
  }
  return 'Codefun'
})
const welcomeTitle = computed(() => `Welcome to ${environmentName.value}`)

const sortedSaves = computed(() =>
  [...saves.value].sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))),
)

function savePath(id: string): string {
  const match = /^([A-Za-z_][A-Za-z0-9_]*)_p(\d+)_g(\d+)$/.exec(id)
  if (!match || !match[1] || !match[2] || !match[3]) return `/s/${id}`
  return `/g${match[1].slice(1)}/p${match[2]}/s${match[3]}`
}

function saveUrl(id: string, version = selectedVersion.value): string {
  const base = savePath(id)
  return version && version > 0 ? `${base}?version=${version}` : base
}

async function refreshVersions(): Promise<void> {
  const target = gameId.value
  if (!target) {
    versions.value = []
    selectedVersion.value = null
    return
  }
  loadingVersions.value = true
  const loaded = await GameData.loadGameVersionsFor(target)
  if (gameId.value !== target) return
  versions.value = loaded
  if (
    selectedVersion.value !== null &&
    !loaded.some((entry) => entry.version === selectedVersion.value)
  ) {
    selectedVersion.value = null
  }
  loadingVersions.value = false
}

watch(gameId, () => {
  selectedVersion.value = null
  void refreshVersions()
})

function openSave(id: string): void {
  window.location.href = saveUrl(id)
}

async function refresh(): Promise<void> {
  loading.value = true
  error.value = ''
  notice.value = ''
  bootProgress(62, 'Loading saves…')
  const [loadedSaves, loadedGames] = await Promise.all([
    traceBootPhase('Loading saves', GameData.loadSavesList()),
    traceBootPhase('Loading games', GameData.loadGamesList()),
  ])
  saves.value = loadedSaves
  games.value = loadedGames
  if (loadedGames.length && !loadedGames.some((game) => game.id === gameId.value)) {
    gameId.value = loadedGames.find((game) => game.id === DEFAULT_GAME_ID)?.id ?? loadedGames[0]!.id
  }
  loading.value = false
  void refreshVersions()
  bootDone()
}

async function openIde(): Promise<void> {
  const targetGame = gameId.value
  if (!targetGame || openingIde.value) return
  openingIde.value = true
  error.value = ''
  try {
    const loadedSaves = await GameData.loadSavesList()
    saves.value = loadedSaves
    const existing = [...loadedSaves]
      .filter((save) => save.game === targetGame)
      .sort((left, right) => String(right.updatedAt).localeCompare(String(left.updatedAt)))[0]
    if (existing) {
      window.location.href = `${savePath(existing.id)}/ide`
      return
    }
    const save = await GameData.createSaveFor(targetGame)
    if (!save) {
      error.value = `Could not open the IDE for ${targetGame}.`
      return
    }
    window.location.href = `${saveUrl(save.id)}/ide`
  } finally {
    openingIde.value = false
  }
}

async function create(): Promise<void> {
  creating.value = true
  error.value = ''
  const save = await GameData.createSaveFor(gameId.value)
  creating.value = false
  if (!save) {
    error.value = 'Could not create the save.'
    return
  }
  openSave(save.id)
}

function openCreateGame(): void {
  newGameName.value = ''
  newGameLibrary.value =
    games.value.find((game) => game.id === 'g1')?.id ?? games.value[0]?.id ?? 'g1'
  createGameError.value = ''
  createGameOpen.value = true
}

async function submitCreateGame(): Promise<void> {
  if (creatingGame.value) return
  const name = newGameName.value.trim()
  if (!name) {
    createGameError.value = 'Name is required.'
    return
  }
  creatingGame.value = true
  createGameError.value = ''
  try {
    const created = await GameData.createGameFor({
      name,
      baseLibrary: newGameLibrary.value || undefined,
    })
    if (!created) {
      createGameError.value = 'Creation failed: the server is unavailable or the library is invalid.'
      return
    }
    createGameOpen.value = false
    await refresh()
    gameId.value = created.id
    notice.value = `Game "${created.name}" created.`
  } finally {
    creatingGame.value = false
  }
}

function join(): void {
  const value = joinUrl.value.trim()
  if (!value) return
  try {
    const url = new URL(value, window.location.origin)
    window.location.href = url.pathname
  } catch {
    error.value = 'Invalid URL.'
  }
}

function directGameId(): string | null {
  const match = /^\/g(\d+)\/?$/.exec(window.location.pathname)
  return match ? `g${match[1]}` : null
}

/** Opens the player's latest save for the game, or creates one if none exists. */
async function launchGame(gameIdToLaunch: string): Promise<void> {
  loading.value = true
  error.value = ''
  const loadedSaves = await traceBootPhase('Loading saves', GameData.loadSavesList())
  const existing = loadedSaves.find((save) => save.game === gameIdToLaunch)
  if (existing) {
    window.location.href = saveUrl(existing.id)
    return
  }
  creating.value = true
  const save = await GameData.createSaveFor(gameIdToLaunch)
  creating.value = false
  if (!save) {
    error.value = `Could not launch game ${gameIdToLaunch}.`
    loading.value = false
    return
  }
  window.location.href = saveUrl(save.id)
}

onMounted(() => {
  document.title = environmentName.value
  const gameIdToLaunch = directGameId()
  if (gameIdToLaunch) {
    void launchGame(gameIdToLaunch)
    return
  }
  void refresh()
})
</script>

<template>
  <main class="game-menu">
    <div class="game-menu-shell">
      <header class="game-menu-hero">
        <div class="game-menu-hero-copy">
          <p class="game-menu-eyebrow">Code / Play / Create</p>
          <h1>{{ welcomeTitle }}</h1>
          <p class="game-menu-intro">
            Pick a game below, then open it in the IDE or jump straight into a save.
          </p>
        </div>
        <button type="button" class="game-menu-refresh" :disabled="loading" @click="refresh">
          {{ loading ? 'Loading…' : 'Refresh' }}
        </button>
      </header>

      <section class="game-menu-card">
        <p v-if="error" class="game-menu-error" role="alert">{{ error }}</p>
        <p v-else-if="notice" class="game-menu-notice">{{ notice }}</p>

        <div class="game-menu-game">
          <label for="game-select">Game</label>
          <select id="game-select" v-model="gameId" :disabled="creating || openingIde || !games.length">
            <option v-for="game in games" :key="game.id" :value="game.id">
              {{ game.name }} ({{ game.id }})
            </option>
          </select>
        </div>

        <div class="game-menu-tabs" role="tablist" aria-label="Game tools">
          <button
            id="game-menu-tab-code"
            type="button"
            class="game-menu-tab"
            role="tab"
            :aria-selected="activeTab === 'code'"
            aria-controls="game-menu-panel-code"
            @click="activeTab = 'code'"
          >
            Code
          </button>
          <button
            id="game-menu-tab-play"
            type="button"
            class="game-menu-tab"
            role="tab"
            :aria-selected="activeTab === 'play'"
            aria-controls="game-menu-panel-play"
            @click="activeTab = 'play'"
          >
            Play
          </button>
        </div>

        <section
          v-if="activeTab === 'code'"
          id="game-menu-panel-code"
          class="game-menu-tab-panel"
          role="tabpanel"
          aria-labelledby="game-menu-tab-code"
        >
          <div class="game-menu-panel-heading">
            <h2>Code</h2>
            <p>Open the selected game in the editor, or create a new game from a library.</p>
          </div>
          <div class="game-menu-create-row">
            <button
              type="button"
              class="game-menu-ide game-menu-primary"
              :disabled="creating || openingIde || !games.length"
              title="Open the latest save in the IDE"
              @click="openIde"
            >
              {{ openingIde ? 'Opening…' : 'Open IDE' }}
            </button>
            <button
              type="button"
              class="game-menu-create-game"
              :disabled="creatingGame || loading"
              @click="openCreateGame"
            >
              + Create game
            </button>
          </div>
        </section>

        <section
          v-else
          id="game-menu-panel-play"
          class="game-menu-tab-panel"
          role="tabpanel"
          aria-labelledby="game-menu-tab-play"
        >
          <div class="game-menu-panel-heading">
            <h2>Play</h2>
            <p>Pick a version, start a new save, or continue an existing one.</p>
          </div>

          <div class="game-menu-game">
            <label for="game-version">Game version</label>
            <select
              id="game-version"
              v-model="selectedVersion"
              :disabled="loading || creating || loadingVersions || !games.length"
            >
              <option :value="null">Development</option>
              <option v-for="version in versions" :key="version.version" :value="version.version">
                Version {{ version.version }}
              </option>
            </select>
          </div>

          <div class="game-menu-create-row">
            <button type="button" class="game-menu-create" :disabled="creating || !games.length" @click="create">
              {{ creating ? 'Creating…' : '+ New save' }}
            </button>
          </div>

          <h2>Saves</h2>
          <p v-if="loading" class="game-menu-empty">Loading…</p>
          <p v-else-if="!sortedSaves.length" class="game-menu-empty">
            No saves yet.
          </p>
          <ul v-else class="game-menu-list">
            <li v-for="save in sortedSaves" :key="save.id">
              <button type="button" @click="openSave(save.id)">
                <strong>{{ save.id }}</strong>
                <span>{{ save.players.length }} {{ save.players.length === 1 ? 'player' : 'players' }}</span>
                <small>{{ new Date(save.updatedAt).toLocaleString() }}</small>
              </button>
            </li>
          </ul>

          <form class="game-menu-join" @submit.prevent="join">
            <label for="join-url">Join by URL</label>
            <div>
              <input id="join-url" v-model="joinUrl" type="text" placeholder="/g1/p1/s1" />
              <button type="submit">Join</button>
            </div>
          </form>
        </section>
      </section>
    </div>

    <Teleport to="body">
      <div
        v-if="createGameOpen"
        class="game-create-backdrop"
        @click.self="createGameOpen = false"
      >
        <form
          class="game-create-dialog"
          role="dialog"
          aria-modal="true"
          aria-label="Create game"
          @submit.prevent="submitCreateGame"
        >
          <header>
            <h2>Create game</h2>
            <button
              type="button"
              class="game-create-close"
              aria-label="Close"
              @click="createGameOpen = false"
            >
              ×
            </button>
          </header>
          <label>
            <span>Game name</span>
            <input v-model="newGameName" type="text" maxlength="80" autofocus />
          </label>
          <label>
            <span>Base library</span>
            <select v-model="newGameLibrary">
              <option v-for="game in games" :key="game.id" :value="game.id">
                {{ game.name }} ({{ game.id }})
              </option>
            </select>
          </label>
          <p v-if="createGameError" class="game-menu-error">{{ createGameError }}</p>
          <div class="game-create-actions">
            <button type="button" :disabled="creatingGame" @click="createGameOpen = false">
              Cancel
            </button>
            <button type="submit" :disabled="creatingGame">
              {{ creatingGame ? 'Creating…' : 'Create' }}
            </button>
          </div>
        </form>
      </div>
    </Teleport>
  </main>
</template>

<style scoped>
.game-menu {
  display: grid;
  min-height: 100vh;
  place-items: center;
  padding: 36px 20px;
  background:
    radial-gradient(circle at 50% 0%, var(--ed-menu-glow) 0%, transparent 55%),
    radial-gradient(circle at 15% 100%, rgb(58 90 192 / 18%) 0%, transparent 42%),
    var(--ed-bg-deep);
  color: var(--ed-text);
  font-family: system-ui, sans-serif;
}

.game-menu-shell {
  display: flex;
  width: min(720px, 100%);
  flex-direction: column;
  gap: 18px;
}

.game-menu-hero {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 18px;
  padding: 4px 4px 0;
}

.game-menu-hero-copy {
  min-width: 0;
}

.game-menu-eyebrow {
  margin: 0 0 8px;
  color: var(--ed-accent);
  font-size: calc(11px * var(--editor-text-scale, 1));
  font-weight: 700;
  letter-spacing: 0.2em;
  text-transform: uppercase;
}

.game-menu-hero h1 {
  margin: 0;
  color: var(--ed-text);
  font-size: clamp(32px, 6vw, 46px);
  letter-spacing: -0.03em;
  line-height: 1.04;
}

.game-menu-intro {
  max-width: 52ch;
  margin: 10px 0 0;
  color: var(--ed-text-muted);
  font-size: calc(14px * var(--editor-text-scale, 1));
  line-height: 1.5;
}

.game-menu-card {
  display: flex;
  width: 100%;
  flex-direction: column;
  gap: 16px;
  padding: 22px;
  border: 2px solid var(--ed-border-accent);
  border-radius: 16px;
  background: var(--ed-surface-1);
  box-shadow: 0 28px 90px rgb(0 0 0 / 50%);
}

h2 {
  margin: 4px 0 0;
  color: var(--ed-text-muted);
  font-size: calc(12px * var(--editor-text-scale, 1));
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

p {
  margin: 4px 0 0;
  color: var(--ed-text-muted);
  font-size: calc(13px * var(--editor-text-scale, 1));
}

button,
input,
select {
  font: inherit;
}

.game-menu-game {
  display: flex;
  align-items: center;
  gap: 10px;
}

.game-menu-game label {
  color: var(--ed-text-muted);
  font-size: calc(12px * var(--editor-text-scale, 1));
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.game-menu-game select {
  flex: 1;
  min-height: 38px;
  padding: 0 10px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 5px;
  background: var(--ed-surface-3);
  color: var(--ed-text);
}

.game-menu-tabs {
  display: flex;
  gap: 4px;
  padding: 4px;
  border: 1px solid var(--ed-border);
  border-radius: 10px;
  background: var(--ed-bg-deep);
}

.game-menu-tab {
  min-height: 36px;
  flex: 1;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: var(--ed-text-muted);
  font-weight: 700;
  cursor: pointer;
}

.game-menu-tab:hover {
  color: var(--ed-text);
}

.game-menu-tab[aria-selected='true'] {
  background: var(--ed-button-bg);
  color: var(--ed-accent);
  box-shadow: inset 0 0 0 1px var(--ed-border-accent);
}

.game-menu-tab-panel {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.game-menu-panel-heading {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.game-menu-panel-heading h2 {
  margin: 0;
  color: var(--ed-text);
  font-size: calc(16px * var(--editor-text-scale, 1));
  letter-spacing: 0;
  text-transform: none;
}

.game-menu-panel-heading p {
  margin: 0;
  font-size: calc(12px * var(--editor-text-scale, 1));
  line-height: 1.45;
}

.game-menu-refresh,
.game-menu-create,
.game-menu-join button {
  min-height: 38px;
  padding: 0 14px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 5px;
  background: var(--ed-button-bg);
  color: var(--ed-accent);
  cursor: pointer;
}

.game-menu-create-row {
  display: flex;
  gap: 8px;
}

.game-menu-create {
  flex: 1;
  font-weight: 700;
}

.game-menu-create-game,
.game-menu-ide {
  min-height: 38px;
  padding: 0 14px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 5px;
  background: var(--ed-surface-3);
  color: var(--ed-text);
  cursor: pointer;
}

.game-menu-create-game:hover,
.game-menu-ide:hover {
  border-color: var(--ed-accent);
  color: var(--ed-accent);
}

.game-menu-primary {
  flex: 1;
  border-color: var(--ed-accent);
  color: var(--ed-accent);
  font-weight: 700;
}

.game-menu-notice {
  margin: 0;
  padding: 10px;
  border-radius: 5px;
  background: #102a24;
  color: #9de3b8;
}

.game-create-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1500;
  display: grid;
  place-items: center;
  padding: 16px;
  background: rgb(3 6 18 / 78%);
}

.game-create-dialog {
  display: flex;
  width: min(420px, 100%);
  flex-direction: column;
  gap: 12px;
  padding: 18px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 8px;
  background: var(--ed-surface-1);
  box-shadow: 0 18px 60px rgb(0 0 0 / 65%);
}

.game-create-dialog header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.game-create-dialog h2 {
  margin: 0;
  color: var(--ed-accent);
  font-size: calc(17px * var(--editor-text-scale, 1));
  letter-spacing: 0;
  text-transform: none;
}

.game-create-dialog label {
  display: flex;
  flex-direction: column;
  gap: 5px;
  color: var(--ed-text-muted);
  font-size: calc(12px * var(--editor-text-scale, 1));
}

.game-create-dialog input,
.game-create-dialog select {
  min-height: 36px;
  padding: 0 10px;
  border: 1px solid var(--ed-border-control);
  border-radius: 5px;
  background: var(--ed-bg-deep);
  color: var(--ed-text);
}

.game-create-close {
  display: grid;
  width: 30px;
  height: 30px;
  place-items: center;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--ed-danger-strong);
  font-size: calc(20px * var(--editor-text-scale, 1));
  cursor: pointer;
}

.game-create-close:hover {
  background: #2a1014;
}

.game-create-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 4px;
}

.game-create-actions button {
  min-height: 36px;
  padding: 0 14px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 5px;
  background: var(--ed-button-bg);
  color: var(--ed-text);
  cursor: pointer;
}

.game-create-actions button[type='submit'] {
  color: var(--ed-accent);
  font-weight: 700;
}

button:disabled {
  opacity: 0.5;
  cursor: default;
}

.game-menu-list {
  display: flex;
  margin: 0;
  padding: 0;
  flex-direction: column;
  gap: 6px;
  list-style: none;
}

.game-menu-list button {
  display: grid;
  width: 100%;
  grid-template-columns: 1fr auto;
  gap: 2px 12px;
  padding: 10px 12px;
  border: 1px solid var(--ed-border);
  border-radius: 6px;
  background: var(--ed-surface-3);
  color: var(--ed-text);
  text-align: left;
  cursor: pointer;
}

.game-menu-list button:hover {
  border-color: var(--ed-accent);
}

.game-menu-list strong {
  color: var(--ed-accent);
  font-family: ui-monospace, SFMono-Regular, monospace;
}

.game-menu-list span,
.game-menu-list small {
  color: var(--ed-text-muted);
  font-size: calc(11px * var(--editor-text-scale, 1));
}

.game-menu-list small {
  grid-column: 1 / -1;
}

.game-menu-empty,
.game-menu-error {
  margin: 0;
  padding: 10px;
  border-radius: 5px;
  background: var(--ed-surface-3);
}

.game-menu-error {
  color: var(--ed-danger);
}

.game-menu-join {
  display: flex;
  flex-direction: column;
  gap: 5px;
  margin-top: 8px;
  color: var(--ed-text-muted);
  font-size: calc(11px * var(--editor-text-scale, 1));
}

.game-menu-join > div {
  display: flex;
  gap: 6px;
}

.game-menu-join input {
  min-width: 0;
  min-height: 38px;
  flex: 1;
  padding: 0 10px;
  border: 1px solid var(--ed-border-control);
  border-radius: 5px;
  background: var(--ed-bg-deep);
  color: var(--ed-text);
}

@media (max-width: 560px) {
  .game-menu-hero {
    flex-direction: column;
  }

  .game-menu-refresh {
    align-self: flex-start;
  }
}
</style>
