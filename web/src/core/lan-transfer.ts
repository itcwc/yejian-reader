import { decodeLibraryBackup, exportLibraryBackup, validProgress } from './backup'
import { getBook, getFile, getProgress, restoreBackupBooks, saveProgress } from './db'
import { androidLanBridge, bytesToBase64, toResponse } from './nativeDav'
import type { ReadingProgress } from '@/types'

const CHUNK_BYTES = 192 * 1024
const MAX_BYTES = 64 * 1024 * 1024

export type TransferMode = 'progress' | 'book'

export async function prepareTransfer(bookId: string, mode: TransferMode): Promise<Blob> {
  if (mode === 'progress') {
    const progress = await getProgress(bookId)
    if (!progress) throw new Error('LAN_NO_PROGRESS')
    return new Blob(['P', JSON.stringify(progress)])
  }
  const { blob } = await exportLibraryBackup(bookId)
  if (blob.size + 1 > MAX_BYTES) throw new Error('LAN_SIZE')
  return new Blob(['B', blob])
}

export async function importTransfer(blob: Blob) {
  if (blob.size < 2 || blob.size > MAX_BYTES) throw new Error('LAN_SIZE')
  const mode = await blob.slice(0, 1).text()
  const payload = blob.slice(1)
  if (mode === 'B') {
    const entries = await decodeLibraryBackup(payload)
    if (entries.length !== 1) throw new Error('LAN_INVALID')
    const result = await restoreBackupBooks(entries)
    return { bookId: entries[0].book.id, updated: result.progressUpdated > 0 }
  }
  if (mode !== 'P' || payload.size > CHUNK_BYTES) throw new Error('LAN_INVALID')
  const progress = JSON.parse(await payload.text()) as ReadingProgress
  if (!validProgress(progress, progress?.bookId)) throw new Error('LAN_INVALID')
  const [book, file] = await Promise.all([getBook(progress.bookId), getFile(progress.bookId)])
  if (!book || !file) throw new Error('LAN_MISSING_BOOK')
  return { bookId: book.id, updated: await saveProgress(progress) }
}

export function connectLan(rawUrl: string) {
  const bridge = androidLanBridge()
  if (!bridge) throw new Error('LAN_UNSUPPORTED')
  let url: URL
  try { url = new URL(rawUrl.trim()) } catch { throw new Error('LAN_ADDRESS') }
  const token = /^\/pair\/([a-f0-9]{48})$/.exec(url.pathname)?.[1]
  if (!token || url.protocol !== 'http:' || !url.port || Number(url.port) < 1024
    || url.username || url.password || url.search || url.hash
    || !/^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)(?:\d+\.)*\d+$/.test(url.hostname)) {
    throw new Error('LAN_ADDRESS')
  }
  const client = Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('')

  async function request(path: string, bytes?: Uint8Array) {
    const reply = await bridge!({
      url: `${url.origin}${path}`,
      method: bytes ? 'PUT' : 'GET',
      headers: { Authorization: `Bearer ${token}`, 'X-Yejian-Client': client },
      bodyBase64: bytes && bytesToBase64(bytes),
    })
    if (reply.status === 404 || reply.status === 410) throw new Error('LAN_EXPIRED')
    if (reply.status < 200 || reply.status >= 300) throw new Error('LAN_REQUEST')
    return toResponse(reply)
  }

  async function state() {
    const value = await (await request('/state')).json()
    if (!value || !['send', 'receive'].includes(value.direction) || typeof value.status !== 'string') throw new Error('LAN_INVALID')
    return value as { direction: 'send' | 'receive'; status: string; size: number }
  }

  async function receive(size: number, report: (percent: number) => void) {
    if (!Number.isInteger(size) || size < 1 || size > MAX_BYTES) throw new Error('LAN_SIZE')
    const parts: ArrayBuffer[] = []
    for (let offset = 0; offset < size; offset += CHUNK_BYTES) {
      const part = await (await request(`/data?offset=${offset}`)).arrayBuffer()
      if (part.byteLength !== Math.min(CHUNK_BYTES, size - offset)) throw new Error('LAN_INVALID')
      parts.push(part)
      report(Math.round((offset + part.byteLength) / size * 100))
    }
    return new Blob(parts)
  }

  async function send(blob: Blob, report: (percent: number) => void) {
    for (let offset = 0; offset < blob.size; offset += CHUNK_BYTES) {
      const part = new Uint8Array(await blob.slice(offset, offset + CHUNK_BYTES).arrayBuffer())
      await request(`/data?offset=${offset}&size=${blob.size}`, part)
      report(Math.round((offset + part.length) / blob.size * 100))
    }
  }

  return { state, receive, send, finish: (result: 'complete' | 'missing') => request(`/${result}`, new Uint8Array([1])) }
}
