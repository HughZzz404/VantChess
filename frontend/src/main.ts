import { createApp } from 'vue'
import { createPinia } from 'pinia'
import { createRouter, createWebHistory } from 'vue-router'
import App from './App.vue'
import AuthPage from './AuthPage.vue'
import AccountPage from './AccountPage.vue'
import AdminPage from './AdminPage.vue'
import StatusPage from './StatusPage.vue'
import { api } from './api/client'
import { useAccount } from './stores/account'
import { invitation } from './play'
import 'element-plus/theme-chalk/base.css'
import 'element-plus/theme-chalk/el-button.css'
import './style.css'

const pinia = createPinia()
const account = useAccount(pinia)
const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', redirect: '/account' },
    { path: '/login', component: AuthPage, meta: { title: '登录' } },
    { path: '/register', component: AuthPage, meta: { title: '注册' } },
    { path: '/board', component: () => import('./BoardPage.vue'), meta: { title: '棋局回放' } },
    { path: '/play', component: () => import('./PlayPage.vue'), meta: { title: '在线对弈', private: true } },
    { path: '/rooms/:id', component: () => import('./RoomPage.vue'), meta: { title: '对弈房间', private: true } },
    { path: '/games/:id/play', component: () => import('./LivePage.vue'), meta: { title: '实时对弈', private: true } },
    { path: '/import', component: () => import('./ImportPage.vue'), meta: { title: '导入棋谱' } },
    { path: '/games', component: () => import('./GamesPage.vue'), meta: { title: '我的棋局', private: true } },
    { path: '/games/:id/review', component: () => import('./ReviewPage.vue'), meta: { title: '棋谱回放', private: true } },
    { path: '/account', component: AccountPage, meta: { title: '个人中心', private: true } },
    { path: '/admin', component: AdminPage, meta: { title: '管理后台', private: true } },
    { path: '/status', component: StatusPage, meta: { title: '服务状态' } },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
})

const ready = account.restore()
router.beforeEach(async to => {
  if (to.path !== '/status') await ready
  if (to.meta.private && !account.user) {
    if (to.path === '/play') return { path: '/login', hash: invitation(to.hash) ? to.hash : '#play' }
    return '/login'
  }
  if (account.user && ['/login', '/register'].includes(to.path)) return '/account'
  document.title = to.meta.title + ' · VantChess'
})

api.interceptors.response.use(undefined, error => {
  if (error.response?.data?.code === 'SESSION_REQUIRED') {
    account.clear('登录已失效，请重新登录')
    if (router.currentRoute.value.meta.private) void router.replace('/login')
  }
  return Promise.reject(error)
})

createApp(App).use(pinia).use(router).mount('#app')
