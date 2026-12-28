<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import AccountSwitcher from '@/components/AccountSwitcher.vue'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import PlayerLogin from '@/components/PlayerLogin.vue'
import { currentRoute, navigate } from '@/routing'
import { loadHealth, type SaveListItem, type GameMeta } from '@/game/api'
import { GameData } from '@/game/gameData'
import { bootDone, bootProgress, traceBootPhase } from '@/boot'
import { listIdentities } from '@/game/identity'
import { appEnvironmentName, setAppTitle } from '@/pageTitle'

const loading = ref(true)
const signedIn = ref(listIdentities().length > 0)
let refreshRequestId = 0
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
const myGames = ref<GameMeta[]>([])
type GameMenuScreen = 'home' | 'play' | 'code'
const screen = computed<GameMenuScreen>(() => {
  const route = currentRoute.value
  if (route.kind === 'menu' && route.screen !== 'welcome') return route.screen
  return 'home'
})
const environmentName = appEnvironmentName()
const serverStartedAt = ref('')

function openScreen(target: 'play' | 'code'): void {
  navigate({ kind: 'menu', screen: target })
}

function goHome(): void {
  navigate({ kind: 'menu', screen: 'welcome' })
}

/** Latest save of each started game, most recently played first. */
const startedSaves = computed(() => {
  const latest = new Map<string, SaveListItem>()
  for (const save of saves.value) {
    const current = latest.get(save.game)
    if (!current || String(save.updatedAt).localeCompare(String(current.updatedAt)) > 0) {
      latest.set(save.game, save)
    }
  }
  return [...latest.values()].sort((a, b) =>
    String(b.updatedAt).localeCompare(String(a.updatedAt)),
  )
})

/** Games that can still be started: no save exists for them yet. */
const startableGames = computed(() => {
  const started = new Set(saves.value.map((save) => save.game))
  return myGames.value.filter((game) => !started.has(game.id))
})

function gameName(id: string): string {
  const found =
    games.value.find((game) => game.id === id) ??
    myGames.value.find((game) => game.id === id)
  return found?.name ?? id
}

const newGameOpen = ref(false)

type DeleteTarget =
  | { kind: 'save'; id: string; name: string; date: string }
  | { kind: 'game'; id: string; name: string }

const deleteTarget = ref<DeleteTarget | null>(null)
const deleting = ref(false)

function formatDate(value: string): string {
  return new Date(value).toLocaleString()
}

const deleteMessage = computed(() => {
  const target = deleteTarget.value
  if (!target) return ''
  if (target.kind === 'save') {
    return `Delete the save of "${target.name}" from ${target.date}?`
  }
  return `Delete the game "${target.name}"? Its saves and published versions will also be deleted.`
})

function askDeleteSave(save: SaveListItem): void {
  deleteTarget.value = {
    kind: 'save',
    id: save.id,
    name: gameName(save.game),
    date: formatDate(save.updatedAt),
  }
}

function askDeleteGame(game: GameMeta): void {
  deleteTarget.value = { kind: 'game', id: game.id, name: game.name }
}

function cancelDelete(): void {
  if (deleting.value) return
  deleteTarget.value = null
}

async function confirmDelete(): Promise<void> {
  const target = deleteTarget.value
  if (!target || deleting.value) return
  deleting.value = true
  error.value = ''
  const deleted = target.kind === 'save'
    ? await GameData.deleteSaveFor(target.id)
    : await GameData.deleteGameFor(target.id)
  deleting.value = false
  deleteTarget.value = null
  if (!deleted) {
    error.value = target.kind === 'save'
      ? 'Could not delete the save.'
      : 'Could not delete the game.'
    return
  }
  await refresh()
  notice.value = target.kind === 'save' ? 'Save deleted.' : 'Game deleted.'
}

async function startNewGame(targetGame: string): Promise<void> {
  if (creating.value) return
  creating.value = true
  error.value = ''
  const save = await GameData.createSaveFor(targetGame)
  creating.value = false
  if (!save) {
    error.value = 'Could not create the save.'
    return
  }
  newGameOpen.value = false
  openSave(save.id)
}

function savePath(id: string): string {
  const match = /^([A-Za-z_][A-Za-z0-9_]*)_p(\d+)_g(\d+)$/.exec(id)
  if (!match || !match[1] || !match[2] || !match[3]) return `/s/${id}`
  return `/g${match[1].slice(1)}/p${match[2]}/s${match[3]}`
}

function saveUrl(id: string): string {
  return savePath(id)
}

function openSave(id: string): void {
  window.location.href = saveUrl(id)
}

async function refresh(): Promise<void> {
  const requestId = ++refreshRequestId
  loading.value = true
  error.value = ''
  notice.value = ''
  bootProgress(62, 'Loading saves…')
  const [loadedSaves, loadedGames, loadedMyGames, health] = await Promise.all([
    traceBootPhase('Loading saves', GameData.loadSavesList()),
    traceBootPhase('Loading games', GameData.loadGamesList()),
    traceBootPhase('Loading owned games', GameData.loadGamesList(true)),
    loadHealth().catch(() => null),
  ])
  if (requestId !== refreshRequestId) return
  saves.value = loadedSaves
  games.value = loadedGames
  myGames.value = loadedMyGames
  if (health?.startedAt) {
    serverStartedAt.value = new Date(health.startedAt).toLocaleString()
  }
  loading.value = false
  bootDone()
}

function onLoggedIn(): void {
  signedIn.value = true
  const gameIdToLaunch = directGameId()
  if (gameIdToLaunch) {
    void launchGame(gameIdToLaunch)
    return
  }
  void refresh()
}

function onAccountChanged(): void {
  if (!listIdentities().length) {
    refreshRequestId += 1
    signedIn.value = false
    loading.value = false
    saves.value = []
    games.value = []
    myGames.value = []
    return
  }
  signedIn.value = true
  void refresh()
}

async function openIde(targetGame: string): Promise<void> {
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
      window.location.href = `${savePath(existing.id)}/code`
      return
    }
    const save = await GameData.createSaveFor(targetGame)
    if (!save) {
      error.value = `Could not open Code for ${targetGame}.`
      return
    }
    window.location.href = `${saveUrl(save.id)}/code`
  } finally {
    openingIde.value = false
  }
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
    notice.value = `Game "${created.name}" created.`
  } finally {
    creatingGame.value = false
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
  setAppTitle()
  if (!signedIn.value) {
    loading.value = false
    bootDone()
    void loadHealth()
      .then((health) => {
        if (health?.startedAt) {
          serverStartedAt.value = new Date(health.startedAt).toLocaleString()
        }
      })
      .catch(() => {})
    return
  }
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
    <AccountSwitcher v-if="signedIn" @changed="onAccountChanged" />
    <div class="game-menu-shell">
      <template v-if="!signedIn">
        <header class="game-menu-home">
          <h1>Welcome</h1>
        </header>
        <PlayerLogin @connected="onLoggedIn" />
      </template>
      <template v-else-if="screen === 'home'">
        <header class="game-menu-home">
          <h1>Welcome</h1>
        </header>
        <div class="game-menu-actions">
          <button type="button" class="game-menu-action" @click="openScreen('play')">Play</button>
          <button type="button" class="game-menu-action" @click="openScreen('code')">Code</button>
        </div>
      </template>

      <section v-else class="game-menu-card">
        <header class="game-menu-panel-header">
          <button type="button" class="game-menu-back" @click="goHome()">Back</button>
          <h2>{{ screen === 'play' ? 'Play' : 'Code' }}</h2>
        </header>

        <p v-if="error" class="game-menu-error" role="alert">{{ error }}</p>
        <p v-else-if="notice" class="game-menu-notice">{{ notice }}</p>

        <section v-if="screen === 'code'" class="game-menu-tab-panel">
          <p v-if="loading" class="game-menu-empty">Loading…</p>
          <p v-else-if="!myGames.length" class="game-menu-empty">No games yet.</p>
          <ul v-else class="game-menu-list">
            <li v-for="game in myGames" :key="game.id" class="game-menu-item">
              <button
                type="button"
                class="game-menu-item-main"
                :disabled="openingIde || creating"
                @click="openIde(game.id)"
              >
                <strong>{{ game.name }}</strong>
                <small>{{ game.id }}</small>
              </button>
              <button
                type="button"
                class="game-menu-item-delete"
                :aria-label="`Delete game ${game.name}`"
                :disabled="deleting"
                @click="askDeleteGame(game)"
              >
                ×
              </button>
            </li>
          </ul>
          <button
            type="button"
            class="game-menu-new"
            :disabled="creatingGame || loading"
            @click="openCreateGame"
          >
            Create game
          </button>
        </section>

        <section v-else class="game-menu-tab-panel">
          <h2>Started games</h2>
          <p v-if="loading" class="game-menu-empty">Loading…</p>
          <p v-else-if="!startedSaves.length" class="game-menu-empty">No games started yet.</p>
          <ul v-else class="game-menu-list">
            <li v-for="save in startedSaves" :key="save.id" class="game-menu-item">
              <button type="button" class="game-menu-item-main" @click="openSave(save.id)">
                <strong>{{ gameName(save.game) }}</strong>
                <small>{{ formatDate(save.updatedAt) }}</small>
              </button>
              <button
                type="button"
                class="game-menu-item-delete"
                :aria-label="`Delete save of ${gameName(save.game)}`"
                :disabled="deleting"
                @click="askDeleteSave(save)"
              >
                ×
              </button>
            </li>
          </ul>
          <div class="game-menu-create-row">
            <button
              type="button"
              class="game-menu-new"
              :disabled="creating || !startableGames.length"
              @click="newGameOpen = true"
            >
              Start a new game
            </button>
          </div>
        </section>
      </section>
    </div>

    <footer class="game-menu-footer">
      <span>{{ environmentName }}</span>
      <span v-if="serverStartedAt">Server started {{ serverStartedAt }}</span>
    </footer>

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
      <div
        v-if="newGameOpen"
        class="game-create-backdrop"
        @click.self="newGameOpen = false"
      >
        <div
          class="game-create-dialog"
          role="dialog"
          aria-modal="true"
          aria-label="Start a new game"
        >
          <header>
            <h2>Start a new game</h2>
            <button
              type="button"
              class="game-create-close"
              aria-label="Close"
              @click="newGameOpen = false"
            >
              ×
            </button>
          </header>
          <p v-if="!startableGames.length" class="game-menu-empty">
            Every game already has a save.
          </p>
          <ul v-else class="game-menu-list">
            <li v-for="game in startableGames" :key="game.id" class="game-menu-item">
              <button
                type="button"
                class="game-menu-item-main"
                :disabled="creating"
                @click="startNewGame(game.id)"
              >
                <strong>{{ game.name }}</strong>
                <small>{{ game.id }}</small>
              </button>
            </li>
          </ul>
        </div>
      </div>
      <ConfirmDialog
        :open="deleteTarget !== null"
        :title="deleteTarget?.kind === 'game' ? 'Delete game?' : 'Delete save?'"
        :message="deleteMessage"
        confirm-label="Delete"
        danger
        @confirm="confirmDelete"
        @cancel="cancelDelete"
      />
    </Teleport>
  </main>
</template>

<style scoped>
.game-menu {
  height: 100%;
  overflow-y: auto;
  padding: 36px 20px 56px;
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
  min-height: 100%;
  margin: auto;
  flex-direction: column;
  justify-content: center;
  gap: 18px;
}

.game-menu-home {
  text-align: center;
}

.game-menu-home h1 {
  margin: 0;
  color: var(--ed-text);
  font-size: clamp(40px, 9vw, 72px);
  letter-spacing: -0.03em;
  line-height: 1.04;
}

.game-menu-footer {
  position: fixed;
  right: 0;
  bottom: 10px;
  left: 0;
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 10px;
  padding: 0 12px;
  z-index: 5;
  color: var(--ed-text-muted);
  font-size: calc(10px * var(--editor-text-scale, 1));
  letter-spacing: 0.04em;
  opacity: 0.7;
  pointer-events: none;
}

.game-menu-actions {
  display: flex;
  flex-direction: column;
  gap: 12px;
  width: min(320px, 100%);
  margin: 12px auto 0;
}

.game-menu-action {
  min-height: 64px;
  border: 2px solid var(--ed-border-accent);
  border-radius: 12px;
  background: var(--ed-surface-1);
  color: var(--ed-accent);
  font-size: calc(22px * var(--editor-text-scale, 1));
  font-weight: 700;
  letter-spacing: 0.02em;
  cursor: pointer;
}

.game-menu-action:hover {
  background: var(--ed-button-bg);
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

.game-menu-panel-header {
  display: flex;
  align-items: center;
  gap: 12px;
}

.game-menu-panel-header h2 {
  margin: 0;
  color: var(--ed-text);
  font-size: calc(18px * var(--editor-text-scale, 1));
  letter-spacing: 0;
  text-transform: none;
}

.game-menu-back {
  min-height: 32px;
  padding: 0 12px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 5px;
  background: var(--ed-surface-3);
  color: var(--ed-text);
  cursor: pointer;
}

.game-menu-tab-panel {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.game-menu-create-row {
  display: flex;
  gap: 8px;
}

.game-menu-new {
  width: 100%;
  min-height: 56px;
  padding: 10px 12px;
  border: 1px solid var(--ed-border);
  border-radius: 6px;
  background: var(--ed-surface-3);
  color: var(--ed-accent);
  font-weight: 700;
  cursor: pointer;
}

.game-menu-new:hover {
  border-color: var(--ed-accent);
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

.game-menu-item {
  position: relative;
}

.game-menu-item-main {
  display: grid;
  width: 100%;
  min-height: 56px;
  grid-template-columns: 1fr auto;
  gap: 2px 12px;
  padding: 10px 46px 10px 12px;
  border: 1px solid var(--ed-border);
  border-radius: 6px;
  background: var(--ed-surface-3);
  color: var(--ed-text);
  text-align: left;
  cursor: pointer;
}

.game-menu-item-main:hover {
  border-color: var(--ed-accent);
}

.game-menu-item-delete {
  position: absolute;
  top: 8px;
  right: 8px;
  display: grid;
  width: 28px;
  height: 28px;
  place-items: center;
  padding: 0;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--ed-text-muted);
  font-size: calc(18px * var(--editor-text-scale, 1));
  line-height: 1;
  cursor: pointer;
}

.game-menu-item-delete:hover {
  background: #2a1014;
  color: var(--ed-danger);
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

</style>
