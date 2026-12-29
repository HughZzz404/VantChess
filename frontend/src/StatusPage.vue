<script setup lang="ts">
import { onMounted } from 'vue'
import { ElButton } from 'element-plus'
import { useHealth } from './stores/health'

const health = useHealth()
const services = [
  { key: 'api', name: 'FastAPI', purpose: '后端接口' },
  { key: 'postgres', name: 'PostgreSQL', purpose: '数据库与迁移' },
  { key: 'redis', name: 'Redis', purpose: '缓存服务' },
] as const
const labels = { ok: '运行正常', error: '连接异常', unknown: '状态未知' }

onMounted(health.refresh)
</script>

<template>
  <header>
    <div class="frame top">
      <div class="brand"><img src="/knight.svg" alt="" width="34" height="34" />VantChess</div>
      <a href="/api/v1/docs" target="_blank" rel="noopener">
        接口文档
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 18 18 6M7 6h11v11" /></svg>
      </a>
    </div>
  </header>

  <main class="frame">
    <section class="summary" aria-live="polite">
      <div class="eyebrow">开发环境</div>
      <h1>{{ health.title }}</h1>
      <p>{{ health.checkedAt ? '上次检查 ' + health.checkedAt : '等待首次检查' }}</p>
      <div class="board" aria-hidden="true"><img src="/knight.svg" alt="" /></div>
    </section>

    <section aria-labelledby="services">
      <div class="toolbar">
        <h2 id="services">服务状态</h2>
        <el-button type="primary" :loading="health.checking" @click="health.refresh">
          <svg v-if="!health.checking" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M20 10a8 8 0 1 0-.7 5M20 4v6h-6" />
          </svg>
          重新检查
        </el-button>
      </div>
      <ul :aria-busy="health.checking">
        <li v-for="item in services" :key="item.key">
          <svg class="service-icon" viewBox="0 0 24 24" aria-hidden="true">
            <path v-if="item.key === 'api'" d="m8 6-6 6 6 6m8-12 6 6-6 6m-2-15-4 18" />
            <g v-else-if="item.key === 'postgres'">
              <ellipse cx="12" cy="6" rx="8" ry="3" />
              <path d="M4 6v12a8 3 0 0 0 16 0V6M4 12a8 3 0 0 0 16 0" />
            </g>
            <path v-else d="m2 7 10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5" />
          </svg>
          <div class="name"><strong>{{ item.name }}</strong><span>{{ item.purpose }}</span></div>
          <span class="state" :class="health.checking ? 'unknown' : health.checks[item.key]">
            {{ health.checking ? '检查中' : labels[health.checks[item.key]] }}
          </span>
        </li>
      </ul>
    </section>
    <footer>
      <a href="/api/v1/health" target="_blank" rel="noopener">/api/v1/health</a>
      <a href="/api/v1/openapi.json" target="_blank" rel="noopener">OpenAPI JSON ↗</a>
    </footer>
  </main>
</template>
