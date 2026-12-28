<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { toDataURL } from 'qrcode'
import AccountConnectForm from '@/components/AccountConnectForm.vue'
import AppBackButton from '@/components/AppBackButton.vue'
import {
  activeIdentity,
  addIdentityFromRecoveryCode,
  addIdentityFromShareCode,
  createAccountShare,
  listIdentities,
  loadMe,
  removeIdentity,
  saveMe,
  saveRecoveryEmail as saveRecoveryEmailRequest,
  switchIdentity,
  takeIncomingRecoveryCode,
  takeIncomingShareCode,
  type AccountShare,
  type Identity,
} from '@/game/identity'

type PanelView = 'list' | 'add' | 'share' | 'incoming' | 'email' | 'key'

const emit = defineEmits<{ changed: [] }>()

const open = ref(false)
const view = ref<PanelView>('list')
const identities = ref<Identity[]>(listIdentities())
const activeId = ref<string | null>(activeIdentity()?.id ?? null)
const error = ref('')
const busy = ref(false)
const disconnectId = ref<string | null>(null)
const renaming = ref(false)
const nameInput = ref('')
const nameInputElement = ref<HTMLInputElement | null>(null)
const recoveryEmail = ref('')
const emailInput = ref('')

const share = ref<AccountShare | null>(null)
const qrDataUrl = ref('')
const copied = ref(false)

let copiedTimer: number | undefined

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
const mcpKey = computed(() => active.value?.token ?? '')
const mcpEndpoint = computed(() => new URL('/mcp', window.location.origin).toString())
const displayedShareCode = computed(() =>
  share.value ? formatShareCode(share.value.code) : '',
)
const shareLink = computed(() => {
  if (!share.value) return ''
  const url = new URL('/', window.location.origin)
  url.searchParams.set('account', share.value.code)
  return url.toString()
})

function refresh(): void {
  identities.value = listIdentities()
  activeId.value = activeIdentity()?.id ?? null
}

async function syncProfile(): Promise<void> {
  const me = await loadMe()
  if (!me) return
  recoveryEmail.value = me.email?.trim().toLowerCase() ?? ''
  refresh()
}

function formatShareCode(code: string): string {
  return code.toUpperCase().match(/.{1,4}/g)?.join(' ') ?? ''
}

function resetPanel(): void {
  view.value = 'list'
  error.value = ''
  disconnectId.value = null
  renaming.value = false
  nameInput.value = ''
  share.value = null
  qrDataUrl.value = ''
  copied.value = false
  emailInput.value = ''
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
  renaming.value = false
  nameInput.value = ''
  share.value = null
  qrDataUrl.value = ''
}

function goList(): void {
  if (busy.value) return
  view.value = 'list'
  error.value = ''
  disconnectId.value = null
  renaming.value = false
  nameInput.value = ''
  share.value = null
  qrDataUrl.value = ''
  copied.value = false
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
    error.value = 'Could not disconnect this account.'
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

async function startShare(): Promise<void> {
  if (busy.value || !active.value) return
  view.value = 'share'
  error.value = ''
  share.value = null
  qrDataUrl.value = ''
  renaming.value = false
  nameInput.value = ''
  copied.value = false
  busy.value = true
  await syncProfile()
  const created = await createAccountShare()
  if (!created) {
    busy.value = false
    error.value = 'Could not create a share link.'
    return
  }
  share.value = created
  try {
    qrDataUrl.value = await toDataURL(shareLink.value, {
      width: 240,
      margin: 1,
      errorCorrectionLevel: 'M',
    })
  } catch {
    qrDataUrl.value = ''
    error.value = 'Could not render the QR code.'
  }
  busy.value = false
}

async function copyShareLink(): Promise<void> {
  if (!share.value) return
  try {
    if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable')
    await navigator.clipboard.writeText(shareLink.value)
    copied.value = true
    error.value = ''
    if (copiedTimer) window.clearTimeout(copiedTimer)
    copiedTimer = window.setTimeout(() => {
      copied.value = false
    }, 1500)
  } catch {
    error.value = 'Copy is unavailable here. Use the QR code on the other browser.'
  }
}

function startRename(): void {
  if (busy.value || !active.value) return
  renaming.value = true
  nameInput.value = displayName(active.value)
  error.value = ''
  void nextTick(() => {
    nameInputElement.value?.focus()
    nameInputElement.value?.select()
  })
}

function cancelRename(): void {
  if (busy.value) return
  renaming.value = false
  nameInput.value = ''
  error.value = ''
}

async function saveAccountName(): Promise<void> {
  if (busy.value) return
  const name = nameInput.value.trim()
  if (!name) {
    error.value = 'Name cannot be empty.'
    return
  }
  busy.value = true
  error.value = ''
  const saved = await saveMe({ name })
  busy.value = false
  if (!saved) {
    error.value = 'Could not rename the account.'
    return
  }
  renaming.value = false
  nameInput.value = ''
  refresh()
}

function startEmail(): void {
  if (busy.value || !active.value) return
  view.value = 'email'
  emailInput.value = recoveryEmail.value
  error.value = ''
  disconnectId.value = null
  renaming.value = false
  nameInput.value = ''
}

function startKey(): void {
  if (busy.value || !active.value) return
  view.value = 'key'
  error.value = ''
  disconnectId.value = null
  renaming.value = false
  nameInput.value = ''
  copied.value = false
}

async function copyMcpKey(): Promise<void> {
  if (!mcpKey.value) {
    error.value = 'No active account.'
    return
  }
  try {
    if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable')
    await navigator.clipboard.writeText(mcpKey.value)
    copied.value = true
    error.value = ''
    if (copiedTimer) window.clearTimeout(copiedTimer)
    copiedTimer = window.setTimeout(() => {
      copied.value = false
    }, 1500)
  } catch {
    error.value = 'Copy is unavailable here. Select the key and copy it manually.'
  }
}

async function saveRecoveryEmail(): Promise<void> {
  if (busy.value) return
  const value = emailInput.value.trim()
  if (!value) {
    error.value = 'Enter an email address.'
    return
  }
  busy.value = true
  error.value = ''
  const result = await saveRecoveryEmailRequest(value)
  busy.value = false
  if (result === 'invalid-email') {
    error.value = 'Enter a valid email address.'
    return
  }
  if (result === 'email-in-use') {
    error.value = 'That email is already used by another account.'
    return
  }
  if (result === 'unavailable') {
    error.value = 'Could not save the recovery email.'
    return
  }
  recoveryEmail.value = value.toLowerCase()
  goList()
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

onBeforeUnmount(() => {
  if (copiedTimer) window.clearTimeout(copiedTimer)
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
          <template v-if="view === 'share'">
            <span class="account-share-title">Share</span>
            <strong class="account-share-name-text">{{ activeLabel }}</strong>
            <button
              v-if="!renaming"
              type="button"
              class="account-share-name-edit"
              aria-label="Rename account"
              title="Rename account"
              :disabled="busy"
              @click="startRename"
            >
              ✎
            </button>
            <span class="account-share-title">account</span>
          </template>
          <strong v-else-if="view === 'incoming'">Account link</strong>
          <strong v-else-if="view === 'add'">Add account</strong>
          <strong v-else-if="view === 'email'">Recovery email</strong>
          <strong v-else-if="view === 'key'">MCP key</strong>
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
                Disconnect "{{ displayName(identity) }}" from this browser?
              </p>
              <div class="account-row-actions">
                <button type="button" :disabled="busy" @click="cancelDisconnect">Cancel</button>
                <button
                  type="button"
                  class="account-danger"
                  :disabled="busy"
                  @click="confirmDisconnect(identity)"
                >
                  Disconnect
                </button>
              </div>
            </template>
            <template v-else>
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
              <div class="account-row-links">
                <button
                  v-if="identity.id === activeId"
                  type="button"
                  class="account-row-share"
                  :disabled="busy"
                  @click="startShare"
                >
                  Share
                </button>
                <button
                  v-if="identity.id === activeId"
                  type="button"
                  class="account-row-share"
                  :disabled="busy"
                  @click="startEmail"
                >
                  Recovery email
                </button>
                <button
                  v-if="identity.id === activeId"
                  type="button"
                  class="account-row-share"
                  :disabled="busy"
                  @click="startKey"
                >
                  MCP key
                </button>
                <button
                  type="button"
                  class="account-row-disconnect"
                  :disabled="busy"
                  @click="askDisconnect(identity)"
                >
                  Disconnect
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

      <template v-else-if="view === 'email'">
        <p class="account-note">
          This email receives the link to recover the account if its token is lost.
        </p>
        <form class="account-recovery-form" @submit.prevent="saveRecoveryEmail">
          <label>
            <span>Recovery email</span>
            <input
              v-model="emailInput"
              type="email"
              autocomplete="email"
              spellcheck="false"
              autofocus
            />
          </label>
          <p v-if="error" class="account-error" role="alert">{{ error }}</p>
          <div class="account-row-actions">
            <button type="button" :disabled="busy" @click="goList">Cancel</button>
            <button type="submit" :disabled="busy">
              {{ busy ? 'Saving...' : 'Save' }}
            </button>
          </div>
        </form>
      </template>

      <template v-else-if="view === 'key'">
        <p class="account-note">
          This is your account token. Use it as the Bearer token for the MCP endpoint.
        </p>
        <div class="account-key">
          <label>
            <span>MCP key</span>
            <div class="account-key-row">
              <input
                :value="mcpKey"
                type="text"
                readonly
                autocomplete="off"
                spellcheck="false"
              />
              <button type="button" :disabled="busy || !mcpKey" @click="copyMcpKey">
                {{ copied ? 'Copied' : 'Copy' }}
              </button>
            </div>
          </label>
        </div>
        <p v-if="error" class="account-error" role="alert">{{ error }}</p>
        <p class="account-note">
          Endpoint: <code>{{ mcpEndpoint }}</code>
        </p>
        <p class="account-note">Keep this key private: it gives access to this account.</p>
        <AppBackButton
          class="account-back-link"
          label="Back to accounts"
          @click="goList"
        />
      </template>

      <template v-else-if="view === 'share'">
        <form
          v-if="renaming"
          class="account-share-name-form"
          @submit.prevent="saveAccountName"
        >
          <input
            ref="nameInputElement"
            v-model="nameInput"
            type="text"
            maxlength="40"
            aria-label="Account name"
            autocomplete="off"
            spellcheck="false"
          />
          <button type="submit" :disabled="busy">Save</button>
          <button type="button" :disabled="busy" @click="cancelRename">Cancel</button>
        </form>
        <p v-if="error" class="account-error" role="alert">{{ error }}</p>
        <template v-if="share">
          <img
            v-if="qrDataUrl"
            class="account-share-qr"
            :src="qrDataUrl"
            alt="Account share QR code"
          />
          <div class="account-share-code-row">
            <code class="account-share-code">{{ displayedShareCode }}</code>
            <button
              type="button"
              class="account-share-code-copy"
              :aria-label="copied ? 'Link copied' : 'Copy link'"
              :title="copied ? 'Link copied' : 'Copy link'"
              @click="copyShareLink"
            >
              <svg
                v-if="!copied"
                viewBox="0 0 24 24"
                width="16"
                height="16"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <rect x="9" y="9" width="11" height="11" rx="2" />
                <path d="M5 15V5a2 2 0 0 1 2-2h10" />
              </svg>
              <svg
                v-else
                viewBox="0 0 24 24"
                width="16"
                height="16"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path d="M5 12l5 5 9-10" />
              </svg>
            </button>
          </div>
          <p class="account-share-instruction">Select [Add account] on the other browser.</p>
        </template>
        <p v-else-if="busy" class="account-note">Creating share link...</p>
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

.account-share-title {
  flex: 0 0 auto;
  color: var(--ed-accent);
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

.account-row-main {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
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

.account-row-links {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
}

.account-row-share,
.account-row-disconnect {
  padding: 2px 0;
  border: 0;
  background: transparent;
  color: var(--ed-text-muted);
  font-size: 0.85em;
  cursor: pointer;
}

.account-row-share {
  color: var(--ed-accent);
}

.account-row-disconnect:hover {
  color: var(--ed-danger-strong);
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
.account-add-button,
.account-key-row button,
.account-share-name-form button {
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

.account-share-name-form input,
.account-recovery-form input,
.account-key-row input {
  min-height: 36px;
  padding: 0 10px;
  border: 1px solid var(--ed-border-control);
  border-radius: 5px;
  background: var(--ed-bg-deep);
  color: var(--ed-text);
  font: inherit;
}

.account-recovery-form {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.account-recovery-form label {
  display: flex;
  flex-direction: column;
  gap: 5px;
  color: var(--ed-text-muted);
  font-size: 0.85em;
}

.account-key {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.account-key label {
  display: flex;
  flex-direction: column;
  gap: 5px;
  color: var(--ed-text-muted);
  font-size: 0.85em;
}

.account-key-row {
  display: flex;
  gap: 6px;
}

.account-key-row input {
  min-width: 0;
  flex: 1;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}

.account-share-qr {
  align-self: center;
  width: 240px;
  height: 240px;
  border: 8px solid white;
  image-rendering: pixelated;
}

.account-share-name-text {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--ed-text);
  font-size: 1.05em;
}

.account-share-name-edit {
  display: grid;
  width: 28px;
  height: 28px;
  flex: 0 0 auto;
  place-items: center;
  border: 1px solid var(--ed-border);
  border-radius: 4px;
  background: var(--ed-surface-3);
  color: var(--ed-accent);
  font-size: 16px;
  line-height: 1;
  cursor: pointer;
}

.account-share-name-edit:hover {
  border-color: var(--ed-accent);
}

.account-share-name-form {
  display: flex;
  width: 100%;
  gap: 6px;
}

.account-share-name-form input {
  flex: 1;
  min-width: 0;
}

.account-share-code-row {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
}

.account-share-code {
  color: var(--ed-text);
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 1.05em;
  letter-spacing: 0.06em;
  white-space: nowrap;
}

.account-share-code-copy {
  display: grid;
  width: 28px;
  height: 28px;
  flex: 0 0 auto;
  place-items: center;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--ed-text-muted);
  cursor: pointer;
}

.account-share-code-copy:hover {
  color: var(--ed-accent);
  background: var(--ed-surface-3);
}

.account-share-instruction {
  margin: 0;
  color: var(--ed-text-muted);
  font-size: 0.85em;
  text-align: center;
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
