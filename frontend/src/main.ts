import { createApp } from 'vue';
import { createPinia } from 'pinia';
import { createRouter, createWebHistory } from 'vue-router';
import App from './App.vue';
import routes from './router/routes';
import { useAuthStore } from './stores/auth';
import './styles/tokens.css';
import './styles/base.css';

const pinia = createPinia();
const router = createRouter({ history: createWebHistory(), routes });
router.beforeEach(async (to) => { const auth = useAuthStore(pinia); if (!auth.initialized) await auth.restore(); if (to.meta.requiresAuth && !auth.isAuthenticated) return '/login'; if ((to.path === '/login' || to.path === '/register') && auth.isAuthenticated) return '/profile'; return true; });
createApp(App).use(pinia).use(router).mount('#app');