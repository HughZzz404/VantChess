<template>
  <main class="page profile-page public-profile-page">
    <p class="eyebrow">XCHESS PLAYER PROFILE</p>
    <template v-if="loading"><h1>正在加载玩家资料…</h1></template>
    <template v-else-if="privateProfile"><h1>该用户的个人主页为私密状态</h1><section class="privacy-notice"><strong>档案访问受限</strong><p>对局中的用户名、头像与等级分仍会正常显示；完整资料与历史仅对该玩家本人开放。</p></section><RouterLink class="secondary" to="/matchmaking">返回自动匹配</RouterLink></template>
    <template v-else-if="profile">
      <section class="profile-hero"><div class="profile-avatar" aria-hidden="true">{{ avatar(profile.avatar.id).symbol }}</div><div><h1>{{ profile.username }}</h1><p class="muted">{{ avatar(profile.avatar.id).label }} · {{ profile.rating.label }}</p></div><div class="profile-rating"><strong>{{ profile.rating.value }}</strong><span>当前等级分</span></div></section>
      <section class="profile-stat-grid" aria-label="对局统计"><div><strong>{{ profile.record.wins }}</strong><span>胜</span></div><div><strong>{{ profile.record.losses }}</strong><span>负</span></div><div><strong>{{ profile.record.draws }}</strong><span>和</span></div><div><strong>{{ profile.record.games }}</strong><span>正式棋局</span></div></section>
      <section class="history-section"><div class="section-heading"><div><p class="eyebrow">RECENT GAMES</p><h2>最近棋局</h2></div><p class="muted">公开档案不展示完整 PGN 与走法。</p></div><p v-if="recentGames.length === 0" class="muted empty-state">该玩家尚无可展示的最近正式棋局。</p><ol v-else class="history-list"><li v-for="entry in recentGames" :key="entry.gameId" class="history-card"><div class="history-summary"><span class="history-result" :class="entry.result">{{ resultText(entry.result) }}</span><div><span>{{ entry.opponent.username }}</span><p>{{ colorText(entry.color) }} · {{ entry.timeControl }} · {{ formatPlayedAt(entry.playedAt) }}</p></div><div class="history-rating"><strong :class="{ positive: entry.rating.delta > 0, negative: entry.rating.delta < 0 }">{{ signed(entry.rating.delta) }}</strong><span>结算后 {{ entry.rating.after }}</span></div></div><p class="history-reason">{{ reasonText(entry.reason) }} · 赛果 {{ entry.resultToken }}</p></li></ol></section>
    </template>
    <template v-else><h1>无法打开该玩家主页</h1><p class="error">{{ loadError }}</p></template>
  </main>
</template>

<script setup lang="ts">
import { onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { profileApi, type Profile, type PublicHistoryEntry } from '../api/client';

const route = useRoute();
const avatarOptions = [
  { id: 'knight-gold', label: '金马', symbol: '♘' },
  { id: 'rook-ivory', label: '象牙车', symbol: '♖' },
  { id: 'bishop-gold', label: '金象', symbol: '♗' },
  { id: 'queen-ivory', label: '象牙后', symbol: '♕' },
] as const;
const profile = ref<Profile | null>(null);
const recentGames = ref<PublicHistoryEntry[]>([]);
const loading = ref(true);
const privateProfile = ref(false);
const loadError = ref('');

function avatar(id: string) { return avatarOptions.find((option) => option.id === id) ?? avatarOptions[0]; }
function resultText(result: string) { return ({ win: '胜', loss: '负', draw: '和' } as Record<string, string>)[result] ?? result; }
function colorText(color: string) { return color === 'white' ? '执白' : '执黑'; }
function reasonText(reason: string) { return ({ checkmate: '将死', resignation: '认输', timeout: '超时', draw_agreement: '协议和棋', threefold_repetition: '三次重复', fifty_move_rule: '五十步规则', disconnect: '断线裁决' } as Record<string, string>)[reason] ?? reason; }
function signed(value: number) { return value > 0 ? `+${value}` : String(value); }
function formatPlayedAt(value: string | null) { return value ? new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value)) : '时间未知'; }

async function loadPlayer() {
  loading.value = true;
  privateProfile.value = false;
  profile.value = null;
  recentGames.value = [];
  loadError.value = '';
  try {
    const response = await profileApi.publicShow(String(route.params.username));
    profile.value = response.profile;
    recentGames.value = response.recentGames;
  } catch (error) {
    const requestError = error as { code?: string; message?: string };
    privateProfile.value = requestError.code === 'profile_private';
    loadError.value = requestError.message ?? '找不到该用户。';
  } finally {
    loading.value = false;
  }
}

watch(() => route.params.username, () => { void loadPlayer(); });
onMounted(() => { void loadPlayer(); });
</script>
