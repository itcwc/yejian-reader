import type { Preferences, ThemeId } from '@/types'

export const READER_FONT_OPTIONS = [
  { value: 'serif', label: '宋体' },
  { value: 'sans', label: '黑体' },
  { value: 'system', label: '跟随系统' },
] as const

const COMPACT_READER_MAX_WIDTH = 1000
const desktopReader = typeof window !== 'undefined' && window.yejian?.platform === 'desktop'
export const READER_WIDTH = {
  min: 560,
  max: desktopReader ? 1600 : COMPACT_READER_MAX_WIDTH,
  step: 20,
} as const

const KEY = 'yejian.preferences.v1'

export const DEFAULT_PREFERENCES: Preferences = {
  theme: 'paper',
  readerTheme: 'paper',
  readingMode: 'paged',
  fontSize: 19,
  lineHeight: 1.95,
  fontKind: 'serif',
  contentWidth: 720,
  pdfInvert: true,
  comicSpread: false,
  tapGuide: true,
}

function clampReaderWidth(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(READER_WIDTH.min, Math.min(READER_WIDTH.max, value))
    : DEFAULT_PREFERENCES.contentWidth
}

export function readerWidthRatio(width: number): number {
  return widthRatio(width, READER_WIDTH.min, READER_WIDTH.max)
}

function widthRatio(width: number, min: number, max: number): number {
  return Math.max(0, Math.min(1, (clampReaderWidth(width) - min) / (max - min)))
}

export const THEME_META: Record<
  ThemeId,
  { label: string; caption: string; swatch: string; color: string; readerColor: string }
> = {
  paper: {
    label: '白纸',
    caption: '温和米白，长读不刺眼',
    swatch: '#f2efe6',
    color: '#f2efe6',
    readerColor: '#f7f4ea',
  },
  night: {
    label: '夜读',
    caption: '低亮深墨，暗处不扰人',
    swatch: '#141814',
    color: '#101311',
    readerColor: '#121612',
  },
  green: {
    label: '护眼',
    caption: '低饱和绿，缓解视疲劳',
    swatch: '#dbe8d4',
    color: '#dbe8d4',
    readerColor: '#e3eedb',
  },
}

export function loadPreferences(): Preferences {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return { ...DEFAULT_PREFERENCES }
    const parsed = JSON.parse(raw) as Partial<Preferences>
    const merged = { ...DEFAULT_PREFERENCES, ...parsed }
    merged.contentWidth = clampReaderWidth(merged.contentWidth)
    // 旧版本只有应用主题，首次升级时让阅读主题跟随它，避免阅读器突然变成白纸。
    if (!parsed.readerTheme) merged.readerTheme = merged.theme
    return merged
  } catch {
    return { ...DEFAULT_PREFERENCES }
  }
}

export function savePreferences(prefs: Preferences): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs))
  } catch {
    /* 存储不可用时静默失败 */
  }
}

export function applyTheme(theme: ThemeId): void {
  if (typeof document === 'undefined') return
  document.documentElement.dataset.theme = theme
}

export function initTheme(): void {
  applyTheme(loadPreferences().theme)
}

export function readerFontStack(kind: Preferences['fontKind']): string {
  if (kind === 'system') return 'system-ui, sans-serif'
  return kind === 'serif'
    ? '"Songti SC", "Noto Serif CJK SC", "Source Han Serif SC", "STSong", "SimSun", serif'
    : '"PingFang SC", "HarmonyOS Sans SC", "MiSans", "Source Han Sans SC", "Microsoft YaHei", sans-serif'
}

export function readerContentWidth(width: number, gutter = '0px'): string {
  // 桌面新增宽度档位，但原有 1000 以内的窄窗排版比例保持不变。
  const fraction = 0.72 + widthRatio(width, READER_WIDTH.min, COMPACT_READER_MAX_WIDTH) * 0.28
  return `min(calc(${clampReaderWidth(width)}px + 2 * ${gutter}), calc(${fraction * 100}% + ${2 * (1 - fraction)} * ${gutter}))`
}

export function readerSideGutter(width: number, normal: string): string {
  const progress = widthRatio(width, 800, COMPACT_READER_MAX_WIDTH)
  const compact = 'clamp(10px, 2.5vw, 14px)'
  if (progress === 0) return normal
  if (progress === 1) return compact
  return `calc(${(1 - progress).toFixed(3)} * ${normal} + ${progress.toFixed(3)} * ${compact})`
}
