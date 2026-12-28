<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import AccountConnectForm from '@/components/AccountConnectForm.vue'
import AppBackButton from '@/components/AppBackButton.vue'
import {
  activeIdentity,
  addIdentityFromRecoveryCode,
  addIdentityFromShareCode,
  listIdentities,
  loadMe,
  removeIdentity,
  switchIdentity,
  takeIncomingRecoveryCode,
  takeIncomingShareCode,
  type Identity,
} from '@/game/identity'

type PanelView = 'list' | 'add' | 'incoming'

const emit = defineEmits<{ changed: [] }>()

const open = ref(false)
const view = ref<PanelView>('list')
const identities = ref<Identity[]>(listIdentities())
const activeId = ref<string | null>(activeIdentity()?.id ?? null)
const error = ref('')
const busy = ref(false)
const disconnectId = ref<string | null>(null)

const active = computed(
  () => identities.value.find((identity) => identity.id === activeId.value) ?? identities.value[0],
)
function defaultName(identity: Identity | undefined): string {
  return identity?.uid ? `Player #${identity.uid}` : 'Player'
}

function displayName(identity: Identity | undefined): string {
  if (!identity) return 'Player'
  const raw = identity.label?.trim() ?? ''
  if (!raw) return defaultName(identity)
  if (
    identity.uid &&
    (raw === `Player ${identity.uid}` || raw === `Player #${identity.uid}`)
  ) {
    return defaultName(identity)
  }
  return raw
}

function showsUid(identity: Identity | undefined): boolean {
  if (!identity?.uid) return false
  const raw = identity.label?.trim() ?? ''
  if (!raw) return false
  return raw !== `Player ${identity.uid}` && raw !== `Player #${identity.uid}`
}

const activeLabel = computed(() => displayName(active.value))

function refresh(): void {
  identities.value = listIdentities()
  activeId.value = activeIdentity()?.id ?? null
}

async function syncProfile(): Promise<void> {
  const me = await loadMe()
  if (!me) return
  refresh()
}

function resetPanel(): void {
  view.value = 'list'
  error.value = ''
  disconnectId.value = null
}

function toggle(): void {
  if (open.value) {
    open.value = false
    resetPanel()
    return
  }
  open.value = true
  resetPanel()
  refresh()
  void syncProfile()
}

function close(): void {
  if (busy.value) return
  open.value = false
  resetPanel()
}

function useIdentity(identity: Identity): void {
  if (busy.value) return
  if (identity.id === activeId.value) {
    close()
    return
  }
  busy.value = true
  error.value = ''
  if (!switchIdentity(identity.id)) {
    busy.value = false
    error.value = 'Could not switch account.'
    return
  }
  busy.value = false
  refresh()
  void syncProfile()
  close()
  emit('changed')
}

function startAdd(): void {
  if (busy.value) return
  view.value = 'add'
  error.value = ''
  disconnectId.value = null
}

function goList(): void {
  if (busy.value) return
  view.value = 'list'
  error.value = ''
  disconnectId.value = null
}

function askDisconnect(identity: Identity): void {
  if (busy.value) return
  disconnectId.value = identity.id
  error.value = ''
}

function cancelDisconnect(): void {
  if (busy.value) return
  disconnectId.value = null
}

function confirmDisconnect(identity: Identity): void {
  if (busy.value) return
  busy.value = true
  error.value = ''
  const wasActive = identity.id === activeId.value
  if (!removeIdentity(identity.id)) {
    busy.value = false
    error.value = 'Could not remove this account.'
    return
  }
  busy.value = false
  disconnectId.value = null
  refresh()
  if (wasActive) {
    void syncProfile()
    emit('changed')
  }
}

function onAccountConnected(): void {
  refresh()
  close()
  emit('changed')
}

async function consumeIncoming(kind: 'share' | 'recovery'): Promise<boolean> {
  const code = kind === 'share' ? takeIncomingShareCode() : takeIncomingRecoveryCode()
  if (!code) return false
  open.value = true
  view.value = 'incoming'
  busy.value = true
  error.value = ''
  const result =
    kind === 'share'
      ? await addIdentityFromShareCode(code)
      : await addIdentityFromRecoveryCode(code)
  if ('error' in result) {
    busy.value = false
    error.value =
      result.error === 'invalid-code'
        ? `This ${kind} link is invalid or expired.`
        : 'Could not reach the server.'
    return true
  }
  if (!switchIdentity(result.identity.id)) {
    busy.value = false
    error.value = 'Could not switch account.'
    return true
  }
  busy.value = false
  refresh()
  void syncProfile()
  close()
  emit('changed')
  return true
}

onMounted(() => {
  void (async () => {
    if (!(await consumeIncoming('share'))) {
      if (!(await consumeIncoming('recovery'))) await syncProfile()
    }
  })()
})
</script>

<template>
  <div class="account-switcher">
    <button
      type="button"
      class="account-trigger"
      aria-haspopup="dialog"
      :aria-expanded="open"
      @click="toggle"
    >
      <span class="account-trigger-label">{{ activeLabel }}</span>
      <span v-if="showsUid(active)" class="account-trigger-uid">#{{ active?.uid }}</span>
    </button>

    <div v-if="open" class="account-backdrop" @click="close"></div>
    <section v-if="open" class="account-panel" role="dialog" aria-label="Accounts">
      <header class="account-panel-header">
        <div class="account-panel-heading">
          <strong v-if="view === 'incoming'">Account link</strong>
          <strong v-else-if="view === 'add'">Add account</strong>
          <strong v-else>Accounts</strong>
        </div>
        <button
          type="button"
          class="account-close"
          aria-label="Close accounts"
          :disabled="busy"
          @click="close"
        >
          ×
        </button>
      </header>

      <template v-if="view === 'list'">
        <ul class="account-list">
          <li
            v-for="identity in identities"
            :key="identity.id"
            class="account-row"
            :class="{ 'account-row--active': identity.id === activeId }"
          >
            <template v-if="disconnectId === identity.id">
              <p class="account-confirm">
                Remove "{{ displayName(identity) }}" from this browser?
              </p>
              <div class="account-row-actions">
                <button type="button" :disabled="busy" @click="cancelDisconnect">Cancel</button>
                <button
                  type="button"
                  class="account-danger"
                  :disabled="busy"
                  @click="confirmDisconnect(identity)"
                >
                  Remove
                </button>
              </div>
            </template>
            <template v-else>
              <div class="account-row-head">
                <button
                  type="button"
                  class="account-row-main"
                  :disabled="busy"
                  @click="useIdentity(identity)"
                >
                  <span class="account-row-label">{{ displayName(identity) }}</span>
                  <span v-if="showsUid(identity)" class="account-row-uid">#{{ identity.uid }}</span>
                  <span v-if="identity.id === activeId" class="account-row-active">Active</span>
                </button>
                <button
                  type="button"
                  class="account-row-delete"
                  :aria-label="`Remove ${displayName(identity)} from this browser`"
                  :title="`Remove ${displayName(identity)} from this browser`"
                  :disabled="busy"
                  @click="askDisconnect(identity)"
                >
                  ×
                </button>
              </div>
            </template>
          </li>
        </ul>

        <p v-if="error" class="account-error" role="alert">{{ error }}</p>

        <button type="button" class="account-add-button" :disabled="busy" @click="startAdd">
          Add account
        </button>
      </template>

      <template v-else-if="view === 'add'">
        <AccountConnectForm
          @back="goList"
          @connected="onAccountConnected"
        />
      </template>

      <template v-else-if="view === 'incoming'">
        <p v-if="busy" class="account-note">Connecting account...</p>
        <p v-if="error" class="account-error" role="alert">{{ error }}</p>
        <AppBackButton
          v-if="!busy"
          class="account-back-link"
          label="Back to accounts"
          @click="goList"
        />
      </template>
    </section>
  </div>
</template>

<style scoped>
.account-switcher {
  position: fixed;
  top: 16px;
  right: 16px;
  z-index: 30;
  font-family: system-ui, sans-serif;
  color: var(--ed-text);
}

.account-trigger {
  display: flex;
  align-items: center;
  gap: 8px;
  max-width: min(280px, calc(100vw - 32px));
  min-height: 36px;
  padding: 6px 12px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 6px;
  background: var(--ed-surface-1);
  color: var(--ed-text);
  cursor: pointer;
}

.account-trigger:hover {
  background: var(--ed-button-bg);
}

.account-trigger-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.account-trigger-uid,
.account-row-uid {
  color: var(--ed-text-muted);
  font-size: 0.85em;
}

.account-backdrop {
  position: fixed;
  inset: 0;
  background: rgb(3 6 18 / 55%);
}

.account-panel {
  position: absolute;
  top: calc(100% + 6px);
  right: 0;
  display: flex;
  width: min(360px, calc(100vw - 32px));
  max-height: min(560px, calc(100vh - 80px));
  flex-direction: column;
  gap: 10px;
  padding: 16px;
  overflow-y: auto;
  border: 1px solid var(--ed-border-accent);
  border-radius: 8px;
  background: var(--ed-surface-1);
  box-shadow: 0 18px 60px rgb(0 0 0 / 65%);
}

.account-panel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  color: var(--ed-accent);
}

.account-panel-heading {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.account-close {
  display: grid;
  width: 28px;
  height: 28px;
  place-items: center;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--ed-danger-strong);
  font-size: 20px;
  cursor: pointer;
}

.account-list {
  display: flex;
  margin: 0;
  padding: 0;
  flex-direction: column;
  gap: 6px;
  list-style: none;
}

.account-row {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px;
  border: 1px solid var(--ed-border);
  border-radius: 6px;
  background: var(--ed-surface-3);
}

.account-row--active {
  border-color: var(--ed-accent);
}

.account-row-head {
  display: flex;
  align-items: center;
  gap: 8px;
}

.account-row-main {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  flex: 1;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--ed-text);
  text-align: left;
  cursor: pointer;
}

.account-row-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.account-row-active {
  margin-left: auto;
  color: var(--ed-accent);
  font-size: 0.8em;
  font-weight: 700;
  text-transform: uppercase;
}

.account-row-delete {
  display: grid;
  width: 26px;
  height: 26px;
  flex: 0 0 auto;
  place-items: center;
  border: 1px solid var(--ed-border);
  border-radius: 4px;
  background: transparent;
  color: var(--ed-danger-strong);
  font-size: 18px;
  line-height: 1;
  cursor: pointer;
}

.account-row-delete:hover {
  border-color: var(--ed-danger-strong);
}

.account-confirm {
  margin: 0;
  color: var(--ed-text);
}

.account-back-link {
  align-self: flex-start;
}

.account-row-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

.account-row-actions button,
.account-add-button {
  min-height: 32px;
  padding: 0 12px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 5px;
  background: var(--ed-button-bg);
  color: var(--ed-text);
  cursor: pointer;
}

.account-row-actions .account-danger {
  color: var(--ed-danger-strong);
}

.account-add-button {
  width: 100%;
  min-height: 40px;
  color: var(--ed-accent);
  font-weight: 700;
}

.account-error {
  margin: 0;
  color: var(--ed-danger-strong);
}

.account-note {
  margin: 0;
  color: var(--ed-text-muted);
  font-size: 0.85em;
}

button:disabled {
  opacity: 0.5;
  cursor: default;
}
</style>
