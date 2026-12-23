<script setup lang="ts">
import GameScreen from '@/components/GameScreen.vue'
import GameMenu from '@/components/GameMenu.vue'
import DeltaStoreTest from '@/deltastore/DeltaStoreTest.vue'
import { currentRoute, initRouter } from '@/routing'

initRouter()

const route = currentRoute
</script>

<template>
  <DeltaStoreTest v-if="route.kind === 'deltastore'" />
  <GameScreen
    v-else-if="route.kind === 'game'"
    :save-id="route.ident.saveId"
    :game-id="route.ident.gameId"
    :version="route.version"
  />
  <GameMenu v-else />
</template>
