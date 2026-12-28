<script setup lang="ts">
import { onMounted, ref } from 'vue'
import AccountConnectForm from '@/components/AccountConnectForm.vue'
import {
  addIdentityFromShareCode,
  createNewIdentity,
  switchIdentity,
  takeIncomingShareCode,
} from '@/game/identity'

type Mode = 'choice' | 'existing' | 'incoming'

const emit = defineEmits<{ connected: [] }>()

const mode = ref<Mode>('choice')
const busy = ref(false)
const error = ref('')

function newPlayer(): void {
  if (busy.value) return
  error.value = ''
  const identity = createNewIdentity()
  if (!identity) {
    error.value = 'Could not create a player in this browser.'
    return
  }
  emit('connected')
}

function showExisting(): void {
  if (busy.value) return
  error.value = ''
  mode.value = 'existing'
}

function backToChoice(): void {
  error.value = ''
  mode.value = 'choice'
}

async function consumeIncomingShare(): Promise<void> {
  const code = takeIncomingShareCode()
  if (!code) return
  mode.value = 'incoming'
  busy.value = true
  error.value = ''
  const result = await addIdentityFromShareCode(code)
  if ('error' in result) {
    busy.value = false
    mode.value = 'choice'
    error.value =
      result.error === 'invalid-code'
        ? 'This share link is invalid or expired.'
        : 'Could not reach the server.'
    return
  }
  if (!switchIdentity(result.identity.id)) {
    busy.value = false
    mode.value = 'choice'
    error.value = 'Could not switch account.'
    return
  }
  emit('connected')
}

onMounted(() => {
  void consumeIncomingShare()
})
</script>

<template>
  <section class="player-login">
    <template v-if="mode === 'choice'">
      <div class="player-login-actions">
        <button type="button" class="player-login-action" :disabled="busy" @click="newPlayer">
          New player
        </button>
        <button type="button" class="player-login-action" :disabled="busy" @click="showExisting">
          Existing player
        </button>
      </div>
    </template>

    <template v-else-if="mode === 'existing'">
      <div class="player-login-heading-row">
        <button type="button" class="player-login-back" @click="backToChoice">Back</button>
        <h2 class="player-login-heading">Existing player</h2>
      </div>
      <AccountConnectForm
        :show-back="false"
        @connected="emit('connected')"
      />
    </template>

    <template v-else>
      <p class="player-login-status">Connecting account...</p>
    </template>

    <p v-if="error" class="player-login-error" role="alert">{{ error }}</p>
  </section>
</template>

<style scoped>
.player-login {
  display: flex;
  width: min(420px, 100%);
  margin: 0 auto;
  flex-direction: column;
  gap: 16px;
}

.player-login-actions {
  display: flex;
  width: min(320px, 100%);
  margin: 0 auto;
  flex-direction: column;
  gap: 12px;
}

.player-login-action {
  min-height: 64px;
  border: 2px solid var(--ed-border-accent);
  border-radius: 12px;
  background: var(--ed-surface-1);
  color: var(--ed-accent);
  font: inherit;
  font-size: calc(22px * var(--editor-text-scale, 1));
  font-weight: 700;
  letter-spacing: 0.02em;
  cursor: pointer;
}

.player-login-action:hover {
  background: var(--ed-button-bg);
}

.player-login-heading {
  margin: 0;
  color: var(--ed-text);
  font: inherit;
  font-size: calc(18px * var(--editor-text-scale, 1));
}

.player-login-heading-row {
  display: flex;
  align-items: center;
  gap: 12px;
}

.player-login-back {
  min-height: 32px;
  padding: 0 12px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 5px;
  background: var(--ed-surface-3);
  color: var(--ed-text);
  font: inherit;
  cursor: pointer;
}

.player-login-status,
.player-login-error {
  margin: 0;
  text-align: center;
}

.player-login-status {
  color: var(--ed-text-muted);
}

.player-login-error {
  color: var(--ed-danger-strong);
}

button:disabled {
  opacity: 0.5;
  cursor: default;
}
</style>
