import { inject, provide, ref, type InjectionKey, type Ref } from 'vue'
import type { GameData } from './gameData'

export const GAME_DATA_KEY: InjectionKey<Ref<GameData | null>> = Symbol('gameData')

export function provideGameData(gameData: Ref<GameData | null>): void {
  provide(GAME_DATA_KEY, gameData)
}

export function useGameData(): Ref<GameData | null> {
  return inject(GAME_DATA_KEY, ref(null))
}
