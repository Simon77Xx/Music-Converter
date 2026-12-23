import { readdir, stat } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import type { DropTask } from '../shared/types'

/** 包含视频流的容器扩展名：提取音轨时不应把视频流当作专辑封面拷贝 */
export const VIDEO_CONTAINER_EXT = new Set(['mp4', 'm4v', 'mkv', 'webm'])

/** FFmpeg 常见可直接解码的扩展（含各大音乐平台常见的无损/有损与音视频容器） */
export const COMMON_AUDIO_EXT = new Set([
  'mp3',
  'flac',
  'wav',
  'aac',
  'm4a',
  'ogg',
  'oga',
  'opus',
  'wma',
  'ape',
  'aiff',
  'aif',
  'alac',
  'webm',
  'mp4',
  'm4v',
  'mkv'
])

/** 已知专有/加密容器：需额外解密步骤，FFmpeg 通常无法直接解码 */
export const PROPRIETARY_EXT = new Set([
  'ncm',
  'kgm',
  'kgma',
  'kwm',
  'tkm',
  'qmc',
  'qmc3',
  'mflac',
  'mgg',
  'mggl'
])

interface ScanBucket {
  convertible: string[]
  proprietary: string[]
  ignoredCount: number
}

async function collectFromDirectory(dirPath: string, bucket: ScanBucket): Promise<void> {
  const entries = await readdir(dirPath, { withFileTypes: true })
  entries.sort((a, b) => a.name.localeCompare(b.name))

  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue
    const fullPath = join(dirPath, entry.name)
    if (entry.isDirectory()) {
      await collectFromDirectory(fullPath, bucket)
    } else if (entry.isFile()) {
      const ext = extname(entry.name).slice(1).toLowerCase()
      if (PROPRIETARY_EXT.has(ext)) {
        bucket.proprietary.push(fullPath)
      } else if (COMMON_AUDIO_EXT.has(ext)) {
        bucket.convertible.push(fullPath)
      } else {
        bucket.ignoredCount += 1
      }
    }
  }
}

export async function analyzePaths(paths: string[]): Promise<DropTask> {
  const normalized = [...new Set(paths.filter(Boolean))]
  if (normalized.length === 0) {
    throw new Error('没有可用的文件路径')
  }

  let sourceRootDir: string | undefined
  if (normalized.length === 1) {
    const singleStat = await stat(normalized[0])
    if (singleStat.isDirectory()) {
      sourceRootDir = normalized[0]
    }
  }

  const bucket: ScanBucket = {
    convertible: [],
    proprietary: [],
    ignoredCount: 0
  }

  for (const p of normalized) {
    const st = await stat(p)
    if (st.isDirectory()) {
      await collectFromDirectory(p, bucket)
    } else if (st.isFile()) {
      const ext = extname(p).slice(1).toLowerCase()
      if (PROPRIETARY_EXT.has(ext)) {
        bucket.proprietary.push(p)
      } else if (COMMON_AUDIO_EXT.has(ext)) {
        bucket.convertible.push(p)
      } else {
        bucket.ignoredCount += 1
      }
    }
  }

  const convertible = [...new Set(bucket.convertible)].sort((a, b) => a.localeCompare(b))
  const proprietary = [...new Set(bucket.proprietary)].sort((a, b) => a.localeCompare(b))
  const ignoredCount = bucket.ignoredCount || undefined
  const proprietaryCount = proprietary.length || undefined

  if (convertible.length > 0) {
    return {
      kind: convertible.length === 1 ? 'audio' : 'batch-audio',
      paths: convertible,
      label: sourceRootDir
        ? `${basename(sourceRootDir)}（${convertible.length} 首音乐）`
        : convertible.length === 1
          ? basename(convertible[0])
          : `${convertible.length} 首音乐`,
      proprietary: proprietary.length > 0,
      proprietaryCount,
      ignoredCount,
      sourceRootDir
    }
  }

  if (proprietary.length > 0) {
    return {
      kind: 'unsupported',
      paths: [],
      label: sourceRootDir
        ? `${basename(sourceRootDir)}（仅含 ${proprietary.length} 个加密文件）`
        : proprietary.length === 1
          ? basename(proprietary[0])
          : `${proprietary.length} 个加密文件`,
      proprietary: true,
      proprietaryCount,
      ignoredCount,
      sourceRootDir
    }
  }

  return {
    kind: 'unsupported',
    paths: [],
    label: sourceRootDir
      ? `${basename(sourceRootDir)}（未找到可转换的音乐文件）`
      : normalized.length === 1
        ? basename(normalized[0])
        : `${normalized.length} 个非音频文件`,
    ignoredCount,
    sourceRootDir
  }
}
