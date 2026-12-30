<script setup lang="ts">
import inkDocument from '../TheIntercept.json'
import type { InkDocument } from './inkTypes'

const document = inkDocument as InkDocument
const sections = document.sections
const subsectionCount = sections.reduce((total, section) => total + section.subsections.length, 0)
</script>

<template>
  <main class="page">
    <header>
      <h1>Ink sections</h1>
      <p>{{ sections.length }} sections, {{ subsectionCount }} subsections</p>
    </header>

    <p v-if="sections.length === 0" class="empty">No sections found.</p>

    <ol v-else class="sections">
      <li v-for="section in sections" :key="section.line">
        <h2>{{ section.name }}</h2>
        <ul v-if="section.subsections.length">
          <li v-for="subsection in section.subsections" :key="subsection.line">
            {{ subsection.name }}
          </li>
        </ul>
        <p v-else class="empty">No subsections</p>
      </li>
    </ol>
  </main>
</template>
