<script setup lang="ts">
import { computed, ref } from 'vue'
import storyJson from '../story.json'
import EntityList from './components/EntityList.vue'
import type { Act, Identifier, Interlocutor, NamedEntity, Section, Story } from './model'

const identifiers = ref<Identifier[]>(
  (storyJson as Story).identifiers.map((identifier) => ({ ...identifier })),
)
const acts = ref<Act[]>((storyJson as Story).acts.map((act) => ({ ...act })))
const interlocutors = ref<Interlocutor[]>(
  (storyJson as Story).interlocutors.map((interlocutor) => ({ ...interlocutor })),
)
const sections = ref<Section[]>((storyJson as Story).sections.map((section) => ({ ...section })))

const constantCount = computed(() => identifiers.value.filter((identifier) => identifier.kind === 'const').length)
const variableCount = computed(() => identifiers.value.length - constantCount.value)

function nextId(prefix: string, entities: NamedEntity[]): string {
  let index = 1
  while (entities.some((entity) => entity.id.trim() === `${prefix}_${index}`)) index++
  return `${prefix}_${index}`
}

function createAct(): Act {
  return { id: nextId('act', acts.value), name: '', comment: null }
}

function createInterlocutor(): Interlocutor {
  return { id: nextId('interlocutor', interlocutors.value), name: '', comment: null }
}

function createSection(): Section {
  return { id: nextId('section', sections.value), name: '', act: null, interlocutor: null, comment: null }
}

function entityLabel(entity: NamedEntity): string {
  return entity.name.trim() || entity.id.trim() || 'Unnamed'
}

function validateEntities(label: string, entities: NamedEntity[]): string {
  const ids = new Set<string>()
  for (const entity of entities) {
    const id = entity.id.trim()
    const name = entity.name.trim()
    if (!id) return `${label} ids cannot be empty.`
    if (!name) return `${label} names cannot be empty.`
    if (ids.has(id)) return `Duplicate ${label.toLowerCase()} id: ${id}`
    ids.add(id)
  }
  return ''
}

const validationError = computed(() => {
  const seen = new Set<string>()
  for (const identifier of identifiers.value) {
    const name = identifier.name.trim()
    if (!name) return 'Identifier names cannot be empty.'
    if (seen.has(name)) return `Duplicate identifier: ${name}`
    seen.add(name)
  }

  const entityError = validateEntities('Act', acts.value) || validateEntities('Interlocutor', interlocutors.value)
  if (entityError) return entityError

  const actIds = new Set(acts.value.map((act) => act.id.trim()))
  const interlocutorIds = new Set(interlocutors.value.map((interlocutor) => interlocutor.id.trim()))
  const sectionIds = new Set<string>()
  for (const section of sections.value) {
    const id = section.id.trim()
    const name = section.name.trim()
    if (!id) return 'Section ids cannot be empty.'
    if (!name) return 'Section names cannot be empty.'
    if (sectionIds.has(id)) return `Duplicate section id: ${id}`
    sectionIds.add(id)
    const act = section.act?.trim()
    if (act && !actIds.has(act)) return `Unknown act: ${act}`
    const interlocutor = section.interlocutor?.trim()
    if (interlocutor && !interlocutorIds.has(interlocutor)) return `Unknown interlocutor: ${interlocutor}`
  }
  return ''
})

const saveState = ref<'idle' | 'saving' | 'saved' | 'error'>('idle')
const saveMessage = ref('')

function addIdentifier(): void {
  identifiers.value.push({ name: '', kind: 'var', comment: null })
  saveState.value = 'idle'
  saveMessage.value = ''
}

function removeIdentifier(index: number): void {
  identifiers.value.splice(index, 1)
  saveState.value = 'idle'
  saveMessage.value = ''
}

function normalizeEntity(entity: NamedEntity): NamedEntity {
  return { id: entity.id.trim(), name: entity.name.trim(), comment: entity.comment?.trim() || null }
}

function normalizeReference(value: string | null): string | null {
  const trimmed = value?.trim()
  return trimmed || null
}

async function save(): Promise<void> {
  if (validationError.value) {
    saveState.value = 'error'
    saveMessage.value = validationError.value
    return
  }
  saveState.value = 'saving'
  saveMessage.value = 'Saving...'
  const payload: Story = {
    identifiers: identifiers.value.map((identifier) => ({
      name: identifier.name.trim(),
      kind: identifier.kind,
      comment: identifier.comment?.trim() || null,
    })),
    acts: acts.value.map(normalizeEntity),
    interlocutors: interlocutors.value.map(normalizeEntity),
    sections: sections.value.map((section) => ({
      id: section.id.trim(),
      name: section.name.trim(),
      act: normalizeReference(section.act),
      interlocutor: normalizeReference(section.interlocutor),
      comment: section.comment?.trim() || null,
    })),
  }
  try {
    const response = await fetch('/api/story', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
    if (!response.ok) throw new Error('save failed')
    saveState.value = 'saved'
    saveMessage.value = 'Saved to story.json.'
  } catch {
    saveState.value = 'error'
    saveMessage.value = 'Could not save story.json. Saving is available when the app runs with pnpm dev.'
  }
}
</script>

<template>
  <main class="page">
    <header>
      <h1>Story</h1>
      <p>
        {{ identifiers.length }} identifiers ({{ constantCount }} constants, {{ variableCount }} variables),
        {{ acts.length }} acts, {{ interlocutors.length }} interlocutors, {{ sections.length }} sections
      </p>
    </header>

    <div class="toolbar">
      <button type="button" class="button primary" :disabled="saveState === 'saving'" @click="save">Save story</button>
      <span v-if="saveMessage" class="save-status" :class="saveState">{{ saveMessage }}</span>
    </div>

    <section class="panel">
      <h2 class="panel-title">Identifiers</h2>
      <p v-if="identifiers.length === 0" class="empty">No identifiers.</p>
      <ul v-else class="identifiers">
        <li v-for="(identifier, index) in identifiers" :key="index">
          <div class="identifier-row">
            <input
              v-model="identifier.name"
              class="identifier-name"
              :class="{ invalid: !identifier.name.trim() }"
              type="text"
              placeholder="name"
              aria-label="Identifier name"
            />
            <select v-model="identifier.kind" class="identifier-kind" aria-label="Identifier kind">
              <option value="var">var</option>
              <option value="const">const</option>
            </select>
            <button type="button" class="button" @click="removeIdentifier(index)">Remove</button>
          </div>
          <textarea
            v-model="identifier.comment"
            class="identifier-comment"
            placeholder="Comment"
            rows="2"
            aria-label="Identifier comment"
          ></textarea>
        </li>
      </ul>
      <div class="toolbar">
        <button type="button" class="button" @click="addIdentifier">Add identifier</button>
      </div>
    </section>

    <EntityList v-model="acts" title="Acts" add-label="Add act" :create="createAct" />
    <EntityList v-model="interlocutors" title="Interlocutors" add-label="Add interlocutor" :create="createInterlocutor" />

    <EntityList v-model="sections" title="Sections" add-label="Add section" :create="createSection">
      <template #fields="{ entity }">
        <div class="section-links">
          <label class="section-field">
            Act
            <select v-model="entity.act" class="entity-select">
              <option :value="null">None</option>
              <option v-for="act in acts" :key="act.id" :value="act.id">{{ entityLabel(act) }}</option>
            </select>
          </label>
          <label class="section-field">
            Interlocutor
            <select v-model="entity.interlocutor" class="entity-select">
              <option :value="null">None</option>
              <option v-for="interlocutor in interlocutors" :key="interlocutor.id" :value="interlocutor.id">
                {{ entityLabel(interlocutor) }}
              </option>
            </select>
          </label>
        </div>
      </template>
    </EntityList>
  </main>
</template>
