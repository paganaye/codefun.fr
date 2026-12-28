<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import ListFilter from '@/components/ListFilter.vue'
import ListEntry from '@/components/ListEntry.vue'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import {
  deleteAdminUser,
  loadAdminUsers,
  setAdminUserRole,
  type AdminUser,
} from '@/game/api'

const props = defineProps<{
  canAdmin: boolean
  currentUid?: string
}>()

const users = ref<AdminUser[]>([])
const search = ref('')
const loading = ref(false)
const error = ref('')
const pendingUid = ref<string | null>(null)
const deleteTarget = ref<AdminUser | null>(null)

const filteredUsers = computed(() => {
  const query = search.value.trim().toLowerCase()
  if (!query) return users.value
  return users.value.filter((user) =>
    [user.uid, user.name, user.role, user.lastGame ?? '']
      .some((value) => value.toLowerCase().includes(query)),
  )
})

const deleteMessage = computed(() => {
  const user = deleteTarget.value
  if (!user) return ''
  return `Delete ${user.name} (#${user.uid})? Its saves will be deleted and its games will become unowned.`
})

function formatDate(value?: string): string {
  if (!value) return '-'
  const time = Date.parse(value)
  return Number.isFinite(time) ? new Date(time).toLocaleString() : '-'
}

function subtitle(user: AdminUser): string {
  return [
    `Created: ${formatDate(user.createdAt)}`,
    `Last seen: ${formatDate(user.lastSeenAt)}`,
    `Last game: ${user.lastGame ?? '-'}`,
  ].join(' | ')
}

async function loadUsers(): Promise<void> {
  if (!props.canAdmin) return
  loading.value = true
  error.value = ''
  const loaded = await loadAdminUsers()
  if (loaded === null) {
    error.value = 'Unable to load users. Admin access may be required.'
  } else {
    users.value = loaded
  }
  loading.value = false
}

async function changeRole(user: AdminUser, event: Event): Promise<void> {
  const select = event.target as HTMLSelectElement
  const role = select.value
  if (role !== 'player' && role !== 'admin') {
    select.value = user.role
    return
  }
  pendingUid.value = user.uid
  error.value = ''
  const updated = await setAdminUserRole(user.uid, role)
  if (!updated) {
    error.value = `Unable to change the role of ${user.name}.`
    select.value = user.role
    pendingUid.value = null
    return
  }
  users.value = users.value.map((entry) => entry.uid === updated.uid ? updated : entry)
  pendingUid.value = null
  if (user.uid === props.currentUid && role !== 'admin') {
    window.location.reload()
  }
}

function askDelete(user: AdminUser): void {
  deleteTarget.value = user
}

async function confirmDelete(): Promise<void> {
  const user = deleteTarget.value
  if (!user) return
  pendingUid.value = user.uid
  error.value = ''
  const deleted = await deleteAdminUser(user.uid)
  pendingUid.value = null
  deleteTarget.value = null
  if (!deleted) {
    error.value = `Unable to delete ${user.name}.`
    return
  }
  users.value = users.value.filter((entry) => entry.uid !== user.uid)
  if (user.uid === props.currentUid) {
    window.location.reload()
  }
}

onMounted(() => {
  void loadUsers()
})
</script>

<template>
  <section class="admin-users">
    <header class="admin-users-header">
      <h2>Users</h2>
      <button
        type="button"
        class="ui-button"
        :disabled="loading || pendingUid !== null"
        @click="loadUsers"
      >
        Reload
      </button>
    </header>

    <p v-if="!canAdmin" class="admin-users-message" role="alert">
      Administration is restricted to admins.
    </p>

    <template v-else>
      <ListFilter
        v-model="search"
        placeholder="Search users"
        aria-label="Search users"
        :count="filteredUsers.length"
        :total="users.length"
      />

      <p v-if="error" class="admin-users-error" role="alert">{{ error }}</p>
      <p v-if="loading" class="admin-users-message">Loading users...</p>
      <p v-else-if="!filteredUsers.length && !error" class="admin-users-message">
        No users found.
      </p>

      <div v-else class="admin-user-list">
        <ListEntry
          v-for="user in filteredUsers"
          :key="user.uid"
          :label="user.name || `Player #${user.uid}`"
          :eyebrow="`#${user.uid}`"
          :subtitle="subtitle(user)"
        >
          <template #icon>
            <span>{{ user.uid }}</span>
          </template>
          <template #actions>
            <select
              class="admin-user-role"
              :value="user.role"
              :aria-label="`Role of ${user.name || `player ${user.uid}`}`"
              :disabled="pendingUid === user.uid"
              @click.stop
              @change="changeRole(user, $event)"
            >
              <option value="player">Player</option>
              <option value="admin">Admin</option>
            </select>
            <button
              type="button"
              class="admin-user-delete"
              :disabled="pendingUid === user.uid"
              :aria-label="`Delete ${user.name || `player ${user.uid}`}`"
              @click.stop="askDelete(user)"
            >
              Delete
            </button>
          </template>
        </ListEntry>
      </div>
    </template>

    <ConfirmDialog
      :open="deleteTarget !== null"
      title="Delete user"
      :message="deleteMessage"
      confirm-label="Delete"
      danger
      @confirm="confirmDelete"
      @cancel="deleteTarget = null"
    />
  </section>
</template>

<style scoped>
.admin-users {
  display: flex;
  min-height: 0;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 10px;
  padding: 10px;
}

.admin-users-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.admin-users-header h2 {
  margin: 0;
  color: var(--ed-accent);
  font-size: calc(14px * var(--editor-text-scale, 1));
}

.admin-users-message,
.admin-users-error {
  margin: 0;
  color: var(--ed-text-muted);
  font-size: calc(11px * var(--editor-text-scale, 1));
}

.admin-users-error {
  color: var(--ed-danger, #ff6b6b);
}

.admin-user-list {
  display: flex;
  min-height: 0;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 6px;
  overflow: auto;
}

.admin-user-role {
  height: 28px;
  padding: 0 6px;
  border: 1px solid var(--ed-border-control);
  border-radius: 4px;
  background: var(--ed-button-bg);
  color: var(--ed-accent);
  font: inherit;
  font-size: calc(11px * var(--editor-text-scale, 1));
}

.admin-user-delete {
  height: 28px;
  padding: 0 8px;
  border: 1px solid var(--ed-border-control);
  border-radius: 4px;
  background: transparent;
  color: var(--ed-danger, #ff6b6b);
  font: inherit;
  font-size: calc(11px * var(--editor-text-scale, 1));
  cursor: pointer;
}

.admin-user-delete:disabled,
.admin-user-role:disabled {
  opacity: 0.5;
  cursor: default;
}
</style>
