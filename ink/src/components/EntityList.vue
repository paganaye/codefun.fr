<script setup lang="ts" generic="T extends NamedEntity">
import type { NamedEntity } from '../model'

const entities = defineModel<T[]>({ required: true })
const props = defineProps<{
  title: string
  addLabel: string
  create: () => T
}>()

function addEntity(): void {
  entities.value.push(props.create())
}

function removeEntity(index: number): void {
  entities.value.splice(index, 1)
}
</script>

<template>
  <section class="panel">
    <h2 class="panel-title">{{ title }}</h2>
    <p v-if="entities.length === 0" class="empty">No items.</p>
    <ul v-else class="entities">
      <li v-for="(entity, index) in entities" :key="index">
        <div class="entity-row">
          <input
            v-model="entity.id"
            class="entity-id"
            :class="{ invalid: !entity.id.trim() }"
            type="text"
            placeholder="id"
            aria-label="Id"
          />
          <input
            v-model="entity.name"
            class="entity-name"
            :class="{ invalid: !entity.name.trim() }"
            type="text"
            placeholder="name"
            aria-label="Name"
          />
          <button type="button" class="button" @click="removeEntity(index)">Remove</button>
        </div>
        <textarea
          v-model="entity.comment"
          class="entity-comment"
          placeholder="Comment"
          rows="2"
          aria-label="Comment"
        ></textarea>
        <slot name="fields" :entity="entity" :index="index" />
      </li>
    </ul>
    <div class="toolbar">
      <button type="button" class="button" @click="addEntity">{{ addLabel }}</button>
    </div>
  </section>
</template>
