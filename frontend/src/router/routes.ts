import type { RouteRecordRaw } from 'vue-router';

const routes: RouteRecordRaw[] = [
  { path: '/', redirect: '/login' },
  { path: '/register', component: () => import('../views/RegisterView.vue') },
  { path: '/login', component: () => import('../views/LoginView.vue') },
  { path: '/profile', component: () => import('../views/ProfileView.vue'), meta: { requiresAuth: true } },
  { path: '/players/:username', name: 'player-profile', component: () => import('../views/PublicProfileView.vue'), meta: { requiresAuth: true } },
  { path: '/matchmaking', component: () => import('../views/MatchmakingView.vue'), meta: { requiresAuth: true } },
  { path: '/game/:gameId', component: () => import('../views/GameView.vue'), meta: { requiresAuth: true } },
];
export default routes;

