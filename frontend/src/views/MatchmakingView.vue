<template>
  <main class="page">
    <p class="eyebrow">XCHESS AUTOMATIC MATCHMAKING</p>
    <h1>自动匹配</h1>
    <p class="muted">从 ±{{ status.ratingRange ?? 150 }} 分开始，每等待 10 秒扩大 50 分，最高 ±500 分。</p>
    <div class="panel-grid" v-if="status.state !== 'queued'">
      <section v-for="control in controls" :key="control" class="panel"><strong>{{ control }}</strong><p>等待同时间控制的在线棋手</p><button class="primary" type="button" @click="queue(control)">进入匹配</button></section>
    </div>
    <section v-else class="panel"><strong>正在匹配 {{ status.timeControl }}</strong><p>已等待 {{ status.waitSeconds ?? 0 }} 秒，当前匹配范围 ±{{ status.ratingRange }} 分。</p><button class="secondary" type="button" @click="cancel">取消匹配</button></section>
    <p class="muted">{{ message }}</p>
  </main>
</template>
<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { matchmakingApi } from '../api/client';
import type { MatchmakingStatus } from '../api/types';
const router = useRouter(); const controls = ref<string[]>(['3+2', '5+0', '10+0']); const status = ref<MatchmakingStatus>({ state: 'idle' }); const message = ref(''); let timer: number | undefined;
async function refresh() { try { const result = await matchmakingApi.status(); controls.value = result.timeControls; status.value = result.matchmaking; if (status.value.gameId) await router.replace(`/game/${status.value.gameId}`); } catch (cause) { message.value = cause instanceof Error ? cause.message : '无法读取匹配状态'; } }
async function queue(timeControl: string) { try { const result = await matchmakingApi.queue(timeControl); status.value = result.matchmaking; if (status.value.gameId) await router.push(`/game/${status.value.gameId}`); else message.value = '已进入匹配池。'; } catch (cause) { message.value = cause instanceof Error ? cause.message : '匹配失败'; } }
async function cancel() { try { status.value = (await matchmakingApi.cancel()).matchmaking; message.value = '已取消匹配。'; } catch (cause) { message.value = cause instanceof Error ? cause.message : '取消失败'; } }
onMounted(() => { void refresh(); timer = window.setInterval(() => void refresh(), 2000); }); onBeforeUnmount(() => { if (timer) window.clearInterval(timer); });
</script>
