<script setup lang="ts">
import { ref } from 'vue'
defineProps<{ id: string; label: string; current?: boolean }>()
const value = defineModel<string>({ required: true })
const visible = ref(false)
</script>

<template>
  <div class="field">
    <label :for="id">{{ label }}</label>
    <div class="input-wrap">
      <input :id="id" v-model="value" :type="visible ? 'text' : 'password'"
        :autocomplete="current ? 'current-password' : 'new-password'"
        :placeholder="current ? '请输入密码' : '8 至 128 个字符'" required />
      <button type="button" class="icon" :aria-label="(visible ? '隐藏' : '显示') + label" @click="visible = !visible">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M2 12Q12-4 22 12 12 28 2 12Z" /><circle cx="12" cy="12" r="3" />
          <path v-if="visible" d="M3 3l18 18" />
        </svg>
      </button>
    </div>
  </div>
</template>
