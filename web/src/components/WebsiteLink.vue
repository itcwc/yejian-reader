<script setup lang="ts">
import { computed } from 'vue'
import { locale, t } from '@/core/i18n'
import Icon from './Icon.vue'

const home = 'https://itcwc.github.io/yejian-reader/'
const href = computed(() => locale.value === 'en' ? home : home + '?lang=' + locale.value)

// The Android WebView hands external navigations to the system browser.
// Electron routes new windows to shell.openExternal. Browsers open a new tab.
const target = window.YeJianShell || window.YeJianUpdate ? '_self' : '_blank'

function openWebsite(event: MouseEvent) {
  const { plus } = window as Window & { plus?: { runtime?: { openURL?: (url: string) => void } } }
  if (location.protocol === 'file:' && plus?.runtime?.openURL) {
    event.preventDefault()
    plus.runtime.openURL(href.value)
  }
}
</script>

<template>
  <a :href="href" :target="target" rel="noopener noreferrer" :title="t('访问官网')" @click="openWebsite">
    <Icon name="external" :size="16" />
    <span>{{ t('官网') }}</span>
  </a>
</template>
