<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { toDataURL } from 'qrcode'
import { t } from '@/core/i18n'
import { connectLan, importTransfer, prepareTransfer, type TransferMode } from '@/core/lan-transfer'
import { useLibraryStore } from '@/stores/library'

const route = useRoute()
const router = useRouter()
const library = useLibraryStore()
const desktop = window.yejian?.lan
const mobile = Boolean(window.YeJianShell)
const addresses = ref<string[]>([])
const address = ref('')
const direction = ref<'send' | 'receive'>('send')
const mode = ref<TransferMode>('progress')
const chosenId = ref('')
const books = computed(() => [...library.books].sort((a, b) => b.lastOpenedAt - a.lastOpenedAt))
const bookId = computed(() => chosenId.value || books.value[0]?.id || '')
const url = ref('')
const qr = ref('')
const session = ref(false)
const busy = ref(false)
const paired = ref(false)
const progress = ref<number>()
const message = ref('')
const error = ref(false)
const receivedId = ref('')
let poll = 0
let completed = false
let disposed = false
let connection: ReturnType<typeof connectLan> | undefined
let mobileState: Awaited<ReturnType<ReturnType<typeof connectLan>['state']>> | undefined

const errorMessages: Record<string, string> = {
  LAN_MISSING_BOOK: '这台设备还没有这本书，请改用「书籍和进度」。',
  LAN_PEER_MISSING: '接收设备还没有这本书，请改用「书籍和进度」。',
  LAN_NO_PROGRESS: '这本书还没有保存的阅读进度。',
  LAN_SIZE: '单次传输最多支持 64 MB。',
  LAN_EXPIRED: '配对已失效，请在电脑上重新生成二维码。',
  LAN_ADDRESS: '配对链接无效，或找不到可用的局域网地址。',
  LAN_UNSUPPORTED: '请更新页间 Android 应用后再配对。',
}

function failed(cause: unknown) {
  const reason = cause instanceof Error ? cause.message : ''
  const code = Object.keys(errorMessages).find((key) => reason.includes(key))
  message.value = t(code ? errorMessages[code] : '传输未完成。请确认设备在同一 Wi‑Fi 下，然后重新配对。')
  error.value = true
}

async function accept(blob: Blob) {
  const result = await importTransfer(blob)
  await library.refresh()
  receivedId.value = result.bookId
  message.value = t(result.updated ? '已接收，可以继续阅读。' : '已接收，保留了本机已有的较新进度（如有）。')
}

async function pollDesktop() {
  if (!desktop || disposed || !session.value) return
  try {
    const status = await desktop.status()
    if (status === 'received') {
      try {
        const data = await desktop.take()
        if (!data) throw new Error('LAN_INVALID')
        await accept(new Blob([new Uint8Array(data).buffer]))
        await desktop.finish('complete')
      } catch (cause) {
        await desktop.finish(cause instanceof Error && cause.message === 'LAN_MISSING_BOOK' ? 'missing' : 'failed')
        completed = true
        throw cause
      }
      completed = true
    } else if (status === 'complete') {
      message.value = t('传输完成。')
      completed = true
    } else if (status === 'missing') {
      completed = true
      throw new Error('LAN_PEER_MISSING')
    } else if (status === 'closed') {
      message.value = t(errorMessages.LAN_EXPIRED)
      session.value = false
      qr.value = ''
    } else {
      poll = window.setTimeout(pollDesktop, 700)
      return
    }
  } catch (cause) {
    failed(cause)
  }
  qr.value = ''
  session.value = false
}

async function startDesktop() {
  if (!desktop || busy.value) return
  busy.value = true
  completed = false
  error.value = false
  message.value = ''
  receivedId.value = ''
  try {
    await desktop.stop()
    const data = direction.value === 'send' ? new Uint8Array(await (await prepareTransfer(bookId.value, mode.value)).arrayBuffer()) : null
    if (disposed) return
    const pair = await desktop.start(direction.value, data, address.value)
    if (disposed) { await desktop.stop(); return }
    url.value = pair.url
    qr.value = await toDataURL(pair.url, { width: 200, margin: 2, errorCorrectionLevel: 'M' })
    if (disposed) { await desktop.stop(); return }
    session.value = true
    void pollDesktop()
  } catch (cause) {
    await desktop.stop()
    if (!disposed) failed(cause)
  } finally {
    busy.value = false
  }
}

async function cancelDesktop() {
  window.clearTimeout(poll)
  session.value = false
  qr.value = ''
  url.value = ''
  await desktop?.stop()
}

async function pairPhone() {
  if (busy.value) return
  busy.value = true
  paired.value = false
  progress.value = undefined
  error.value = false
  message.value = ''
  receivedId.value = ''
  try {
    connection = connectLan(url.value)
    mobileState = await connection.state()
    if (mobileState.status !== 'waiting') throw new Error('LAN_EXPIRED')
    direction.value = mobileState.direction === 'send' ? 'receive' : 'send'
    paired.value = true
  } catch (cause) {
    failed(cause)
  } finally {
    busy.value = false
  }
}

function cancelPhone() {
  paired.value = false
  url.value = ''
  connection = undefined
  mobileState = undefined
}

async function transferPhone() {
  if (!connection || !mobileState || busy.value) return
  busy.value = true
  error.value = false
  message.value = ''
  progress.value = 0
  const report = (value: number) => { progress.value = value }
  try {
    const link = connection
    if (direction.value === 'receive') {
      const data = await link.receive(mobileState.size, report)
      try {
        await accept(data)
      } catch (cause) {
        if (cause instanceof Error && cause.message === 'LAN_MISSING_BOOK') await link.finish('missing').catch(() => undefined)
        throw cause
      }
      await link.finish('complete')
    } else {
      await link.send(await prepareTransfer(bookId.value, mode.value), report)
      for (let attempt = 0; attempt < 20; attempt++) {
        const { status } = await link.state()
        if (status === 'complete') { message.value = t('传输完成。'); return }
        if (status === 'missing') throw new Error('LAN_PEER_MISSING')
        if (status === 'failed') throw new Error('LAN_INVALID')
        await new Promise((resolve) => window.setTimeout(resolve, 500))
      }
      throw new Error('LAN_REQUEST')
    }
  } catch (cause) {
    failed(cause)
  } finally {
    busy.value = false
    cancelPhone()
    progress.value = undefined
  }
}

watch(() => route.query.book, (value) => {
  if (typeof value === 'string') chosenId.value = value
}, { immediate: true })

watch(() => route.query.lan, (value) => {
  if (!mobile || typeof value !== 'string') return
  void router.replace({ query: { ...route.query, lan: undefined } })
  if (busy.value) return
  url.value = value
  void pairPhone()
}, { immediate: true })

onMounted(async () => {
  if (desktop) {
    addresses.value = await desktop.addresses()
    address.value = addresses.value[0] || ''
  }
  if (!library.loaded) void library.refresh()
})

onBeforeUnmount(() => {
  disposed = true
  window.clearTimeout(poll)
  if (!completed) void desktop?.stop()
})
</script>

<template>
  <section class="lan-card" aria-labelledby="lan-title">
    <h2 id="lan-title">{{ t('局域网传书与接续阅读') }}</h2>
    <p>{{ t('手机和电脑连到同一 Wi‑Fi，即可发送阅读进度或连书一起发送。') }}</p>

    <template v-if="desktop">
      <div v-if="!session" class="lan-actions">
        <button class="btn" type="button" :aria-pressed="direction === 'send'" :disabled="busy" @click="direction = 'send'">{{ t('发送到手机') }}</button>
        <button class="btn" type="button" :aria-pressed="direction === 'receive'" :disabled="busy" @click="direction = 'receive'">{{ t('接收手机发送') }}</button>
      </div>
      <label v-if="addresses.length > 1 && !session" class="lan-field">
        {{ t('局域网地址') }}
        <select v-model="address" :disabled="busy"><option v-for="ip in addresses" :key="ip" :value="ip">{{ ip }}</option></select>
      </label>
      <p v-if="!address">{{ t('未找到局域网地址，请先连接 Wi‑Fi。') }}</p>
    </template>
    <form v-else-if="mobile && !paired" class="lan-field" @submit.prevent="pairPhone">
      <label for="lan-url">{{ t('电脑的配对链接') }}</label>
      <input id="lan-url" v-model="url" type="url" autocomplete="off" autocapitalize="off" spellcheck="false" :disabled="busy" />
      <button class="btn" type="submit" :disabled="busy || !url.trim()">{{ t('配对') }}</button>
    </form>
    <p v-else-if="!mobile">{{ t('请在电脑的页间桌面应用生成二维码，再使用页间 Android 应用传输。') }}</p>

    <div v-if="direction === 'send' && ((desktop && !session) || paired)" class="lan-fields">
      <label class="lan-field">
        {{ t('发送书籍') }}
        <select :value="bookId" :disabled="busy || !books.length" @change="chosenId = ($event.target as HTMLSelectElement).value">
          <option v-for="book in books" :key="book.id" :value="book.id">{{ book.title }}</option>
        </select>
      </label>
      <label class="lan-field">
        {{ t('发送内容') }}
        <select v-model="mode" :disabled="busy">
          <option value="progress">{{ t('只发阅读进度') }}</option>
          <option value="book">{{ t('书籍和进度') }}</option>
        </select>
      </label>
    </div>

    <button v-if="desktop && !session && address" class="btn btn-primary" type="button" :disabled="busy || (direction === 'send' && !bookId)" @click="startDesktop">
      {{ t('生成配对二维码') }}
    </button>
    <div v-if="session && qr" class="lan-pair">
      <img :src="qr" width="200" height="200" :alt="t('配对二维码')" />
      <div>
        <p>{{ t('用手机相机扫码，再点「打开页间」。二维码五分钟内有效。') }}</p>
        <input :value="url" :aria-label="t('电脑的配对链接')" readonly @focus="($event.target as HTMLInputElement).select()" />
        <button class="btn" type="button" @click="cancelDesktop">{{ t('取消') }}</button>
      </div>
    </div>
    <div v-if="mobile && paired" class="lan-actions">
      <button class="btn btn-primary" type="button" :disabled="busy || (direction === 'send' && !bookId)" @click="transferPhone">
        {{ t(direction === 'send' ? '确认发送' : '确认接收') }}
      </button>
      <button v-if="!busy" class="btn" type="button" @click="cancelPhone">{{ t('取消') }}</button>
    </div>
    <progress v-if="progress !== undefined" :value="progress" max="100" :aria-label="t('传输进度')" />
    <p v-if="message" :class="{ 'lan-error': error }" role="status">{{ message }}</p>
    <RouterLink v-if="receivedId && !busy" class="btn btn-primary" :to="{ name: 'reader', params: { id: receivedId } }">{{ t('继续阅读') }}</RouterLink>
  </section>
</template>

<style scoped>
.lan-card { display: grid; justify-items: start; gap: 12px; margin: 0 0 18px; padding: clamp(16px, 3vw, 24px); background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius-lg); }
.lan-card h2, .lan-card p { margin: 0; }
.lan-card h2 { font-size: 18px; }
.lan-card p { color: var(--ink-soft); font-size: 13px; }
.lan-actions, .lan-fields { display: flex; flex-wrap: wrap; gap: 10px; max-width: 100%; }
.lan-actions [aria-pressed='true'] { border-color: var(--accent); color: var(--accent); }
.lan-field { display: grid; gap: 6px; min-width: 0; font-size: 13px; }
.lan-card :is(input, select) { box-sizing: border-box; max-width: 100%; min-height: 36px; padding: 6px 8px; color: var(--ink); background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius-sm); font: inherit; }
.lan-field select { width: min(240px, 70vw); }
.lan-pair { display: flex; flex-wrap: wrap; align-items: center; gap: 16px; max-width: 100%; }
.lan-pair > div { display: grid; gap: 8px; justify-items: start; min-width: 0; }
.lan-pair input { width: min(360px, 100%); }
.lan-card .lan-error { color: var(--danger); }
</style>
