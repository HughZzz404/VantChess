import { createApp, h } from 'vue'
import { createPinia } from 'pinia'
import { createRouter, createWebHistory, RouterView } from 'vue-router'
import StatusPage from './StatusPage.vue'
import 'element-plus/theme-chalk/base.css'
import 'element-plus/theme-chalk/el-button.css'
import './style.css'

const router = createRouter({
  history: createWebHistory(),
  routes: [{ path: '/', component: StatusPage }],
})

createApp({ render: () => h(RouterView) }).use(createPinia()).use(router).mount('#app')
