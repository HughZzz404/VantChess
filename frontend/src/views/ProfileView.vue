<template>
  <main class="page profile-page">
    <p class="eyebrow">XCHESS PLAYER PROFILE</p>
    <h1>我的竞技档案</h1>

    <template v-if="profile">
      <section class="profile-hero">
        <div class="profile-avatar" aria-hidden="true">{{ avatar(profile.avatar.id).symbol }}</div>
        <div><h2>{{ profile.username }}</h2><p class="muted">{{ avatar(profile.avatar.id).label }} · {{ profile.rating.label }}</p></div>
        <div class="profile-rating"><strong>{{ profile.rating.value }}</strong><span>当前等级分</span></div>
      </section>

      <section class="profile-stat-grid" aria-label="对局统计">
        <div><strong>{{ profile.record.wins }}</strong><span>胜</span></div>
        <div><strong>{{ profile.record.losses }}</strong><span>负</span></div>
        <div><strong>{{ profile.record.draws }}</strong><span>和</span></div>
        <div><strong>{{ profile.record.games }}</strong><span>正式棋局</span></div>
      </section>

      <section class="profile-settings">
        <div><p class="eyebrow">PROFILE SETTINGS</p><h2>头像与可见性</h2></div>
        <fieldset class="avatar-options"><legend>选择系统头像</legend><button v-for="option in avatarOptions" :key="option.id" class="avatar-option" :class="{ selected: avatarId === option.id }" type="button" :aria-pressed="avatarId === option.id" @click="avatarId = option.id"><span>{{ option.symbol }}</span>{{ option.label }}</button></fieldset>
        <fieldset class="visibility-options"><legend>个人主页可见性</legend><label><input v-model="visibility" type="radio" value="public">公开：其他玩家可查看资料与最近对局</label><label><input v-model="visibility" type="radio" value="private">私密：仅你可查看完整档案；对局对手仍可看到必要身份资料</label></fieldset>
        <div class="profile-actions"><button class="primary" type="button" :disabled="saving" @click="saveSettings">{{ saving ? '保存中…' : '保存资料设置' }}</button><span v-if="settingsMessage" class="muted" aria-live="polite">{{ settingsMessage }}</span></div>
      </section>

      <section class="history-section">
        <div class="section-heading"><div><p class="eyebrow">FULL GAME HISTORY</p><h2>完整棋局历史</h2></div><p class="muted">结算数据由服务端直接同步；展开每局可查看走法与 PGN。</p></div>
        <p v-if="loading" class="muted">正在加载历史记录…</p>
        <p v-else-if="history.length === 0" class="muted empty-state">尚无已结算正式对局。完成一局对战后，棋谱和等级分变化会显示在这里。</p>
        <ol v-else class="history-list">
          <li v-for="entry in history" :key="entry.gameId" class="history-card">
            <div class="history-summary"><span class="history-result" :class="entry.result">{{ resultText(entry.result) }}</span><div><RouterLink :to="`/players/${encodeURIComponent(entry.opponent.username)}`">{{ entry.opponent.username }}</RouterLink><p>{{ colorText(entry.color) }} · {{ entry.timeControl }} · {{ formatPlayedAt(entry.playedAt) }}</p></div><div class="history-rating"><strong :class="{ positive: entry.rating.delta > 0, negative: entry.rating.delta < 0 }">{{ signed(entry.rating.delta) }}</strong><span>{{ entry.rating.before }} → {{ entry.rating.after }}</span></div></div>
            <p class="history-reason">{{ reasonText(entry.reason) }} · 赛果 {{ entry.resultToken }} · K={{ entry.rating.kFactor }}</p>
            <details class="history-pgn"><summary>查看棋谱与走法（{{ entry.moves.length }} 手）</summary><ol class="history-moves"><li v-for="(move, index) in entry.moves" :key="`${entry.gameId}-${index}`">{{ index + 1 }}. {{ move }}</li></ol><label>PGN<textarea readonly :value="entry.pgn" /></label></details>
          </li>
        </ol>
      </section>
    </template>
    <p v-else class="muted">{{ loading ? '正在加载个人资料…' : loadError }}</p>
    <button class="secondary" type="button" @click="logout">退出此设备</button>
  </main>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { historyApi, profileApi, type HistoryEntry, type Profile } from '../api/client';
import { useAuthStore } from '../stores/auth';

const avatarOptions = [
  { id: 'knight-gold', label: '金马', symbol: '♘' },
  { id: 'rook-ivory', label: '象牙车', symbol: '♖' },
  { id: 'bishop-gold', label: '金象', symbol: '♗' },
  { id: 'queen-ivory', label: '象牙后', symbol: '♕' },
] as const;
const auth = useAuthStore();
const router = useRouter();
const profile = ref<Profile | null>(null);
const history = ref<HistoryEntry[]>([]);
const avatarId = ref<(typeof avatarOptions)[number]['id']>('knight-gold');
const visibility = ref<'public' | 'private'>('public');
const loading = ref(true);
const saving = ref(false);
const loadError = ref('无法加载个人资料。');
const settingsMessage = ref('');

function avatar(id: string) { return avatarOptions.find((option) => option.id === id) ?? avatarOptions[0]; }
function resultText(result: string) { return ({ win: '胜', loss: '负', draw: '和' } as Record<string, string>)[result] ?? result; }
function colorText(color: string) { return color === 'white' ? '执白' : '执黑'; }
function reasonText(reason: string) { return ({ checkmate: '将死', resignation: '认输', timeout: '超时', draw_agreement: '协议和棋', threefold_repetition: '三次重复', fifty_move_rule: '五十步规则', disconnect: '断线裁决' } as Record<string, string>)[reason] ?? reason; }
function signed(value: number) { return value > 0 ? `+${value}` : String(value); }
function formatPlayedAt(value: string | null) { return value ? new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value)) : '时间未知'; }

async function loadProfile() {
  loading.value = true;
  loadError.value = '';
  try {
    const [profileResponse, historyResponse] = await Promise.all([profileApi.show(), historyApi.list()]);
    profile.value = profileResponse.profile;
    history.value = historyResponse.history;
    avatarId.value = profile.value.avatar.id as (typeof avatarOptions)[number]['id'];
    visibility.value = profile.value.visibility;
    auth.setProfile(profile.value);
  } catch (error) {
    loadError.value = error instanceof Error ? error.message : '无法加载个人资料。';
  } finally {
    loading.value = false;
  }
}

async function saveSettings() {
  saving.value = true;
  settingsMessage.value = '';
  try {
    const response = await profileApi.update({ avatarId: avatarId.value, visibility: visibility.value });
    profile.value = response.profile;
    auth.setProfile(response.profile);
    settingsMessage.value = '资料设置已保存。';
  } catch (error) {
    settingsMessage.value = error instanceof Error ? `保存失败：${error.message}` : '保存失败。';
  } finally {
    saving.value = false;
  }
}

async function logout() { await auth.logout(); await router.push('/login'); }
onMounted(() => { void loadProfile(); });
</script>
