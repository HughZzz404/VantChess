<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { api } from './api/client'
import type { Review } from './api/games'
import { errorText } from './stores/account'
import BoardPage from './BoardPage.vue'

const route = useRoute()
const review = ref<Review>()
const error = ref('')
async function load() {
  error.value = ''
  try {
    review.value = (await api.get<Review>('/games/' + route.params.id)).data
  } catch (reason) {
    error.value = errorText(reason)
  }
}
onMounted(load)
</script>

<template>
  <BoardPage v-if="review" :review="review" :start="Number(route.query.ply)" />
  <main v-else class="center">
    <template v-if="error">
      <p role="alert" class="error">{{ error }}</p>
      <button class="accent" @click="load">重试</button>
    </template>
    <p v-else role="status">正在读取棋谱…</p>
  </main>
</template>
