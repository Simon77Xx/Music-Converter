import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { copyFile, rm } from 'node:fs/promises'
import { basename, dirname, extname, join } from 'node:path'
import ffmpegPath from 'ffmpeg-static'
import type { AudioOutputFormat } from '../shared/types'
import { VIDEO_CONTAINER_EXT } from './analyze'
import { normalizeForCompare, resolveUniqueOutputPath } from './paths'

export type { AudioOutputFormat }

export interface TranscodeOptions {
  inputPath: string
  outputDir: string
  outputFormat: AudioOutputFormat
  /** 预先分配好的唯一输出路径（可选；不传则自动防冲突生成） */
  outputPath?: string
  /** 有损编码目标码率 (kbps)，仅对 mp3/m4a/aac/ogg/opus/wma 有意义 */
  audioBitrateKbps?: number
  /** 任务取消信号 */
  signal?: AbortSignal
}

const COVER_SUPPORTED_FORMATS = new Set<AudioOutputFormat>(['mp3', 'm4a', 'alac', 'flac'])

/**
 * 解析打包环境（app.asar -> app.asar.unpacked）下的 ffmpeg 可执行文件路径
 */
export function resolveFfmpegBinary(): string | null {
  if (!ffmpegPath) return null
  return ffmpegPath.replace('app.asar', 'app.asar.unpacked')
}

export function getOutputFileExt(format: AudioOutputFormat): string {
  return format === 'alac' ? '.m4a' : `.${format}`
}

export function buildOutputPath(
  inputPath: string,
  outputDir: string,
  format: AudioOutputFormat,
  avoidPaths?: Iterable<string>
): string {
  const base = basename(inputPath, extname(inputPath))
  const avoid = new Set<string>(avoidPaths ?? [])
  avoid.add(inputPath)
  return resolveUniqueOutputPath(outputDir, base, getOutputFileExt(format), { avoidPaths: avoid })
}

/**
 * 判断输入文件是否已完全符合目标容器/格式且无需重新转码（避免有损二次压缩）
 */
export function canSmartPassthrough(inputPath: string, outputFormat: AudioOutputFormat): boolean {
  const ext = extname(inputPath).slice(1).toLowerCase()
  if (VIDEO_CONTAINER_EXT.has(ext) || outputFormat === 'alac') {
    return false
  }
  if (outputFormat === 'ogg') {
    return ext === 'ogg' || ext === 'oga'
  }
  return ext === outputFormat
}

/**
 * 若原歌曲旁存在同名 .lrc 歌词文件，同步复制到输出目录，便于网易云/本地播放器识别歌词
 */
export async function copyCompanionLrc(inputPath: string, outputPath: string): Promise<boolean> {
  try {
    const srcDir = dirname(inputPath)
    const srcStem = basename(inputPath, extname(inputPath))
    const lowerCandidate = join(srcDir, `${srcStem}.lrc`)
    const upperCandidate = join(srcDir, `${srcStem}.LRC`)
    const srcLrc = existsSync(lowerCandidate)
      ? lowerCandidate
      : existsSync(upperCandidate)
        ? upperCandidate
        : null

    if (!srcLrc) return false

    const dstStem = basename(outputPath, extname(outputPath))
    const dstLrc = join(dirname(outputPath), `${dstStem}.lrc`)
    if (normalizeForCompare(srcLrc) === normalizeForCompare(dstLrc) || existsSync(dstLrc)) {
      return false
    }

    await copyFile(srcLrc, dstLrc)
    return true
  } catch {
    return false
  }
}

function buildFfmpegArgs(
  opts: TranscodeOptions,
  outputPath: string,
  preserveCover: boolean
): string[] {
  const inputExt = extname(opts.inputPath).slice(1).toLowerCase()
  const keepCover =
    preserveCover &&
    COVER_SUPPORTED_FORMATS.has(opts.outputFormat) &&
    !VIDEO_CONTAINER_EXT.has(inputExt)

  // -map_metadata 0 完整保留歌名/歌手/专辑/曲目号等元数据；Audio 容器尽可能拷贝 attached_pic 专辑封面
  const args = keepCover
    ? [
        '-y',
        '-i',
        opts.inputPath,
        '-map',
        '0:a:0',
        '-map',
        '0:v:0?',
        '-map_metadata',
        '0',
        '-c:v',
        'copy',
        '-disposition:v:0',
        'attached_pic'
      ]
    : ['-y', '-i', opts.inputPath, '-map', '0:a:0', '-vn', '-map_metadata', '0']

  switch (opts.outputFormat) {
    case 'mp3':
      args.push(
        '-c:a',
        'libmp3lame',
        '-id3v2_version',
        '3',
        '-write_id3v1',
        '1',
        '-b:a',
        `${opts.audioBitrateKbps || 320}k`
      )
      break
    case 'alac':
      args.push('-c:a', 'alac', '-movflags', '+faststart')
      break
    case 'm4a':
      args.push(
        '-c:a',
        'aac',
        '-movflags',
        '+faststart',
        '-b:a',
        `${opts.audioBitrateKbps || 256}k`
      )
      break
    case 'aac':
      args.push('-c:a', 'aac', '-b:a', `${opts.audioBitrateKbps || 256}k`)
      break
    case 'wav':
      args.push('-c:a', 'pcm_s16le')
      break
    case 'flac':
      args.push('-c:a', 'flac')
      break
    case 'ogg':
      if (opts.audioBitrateKbps) {
        args.push('-c:a', 'libvorbis', '-b:a', `${opts.audioBitrateKbps}k`)
      } else {
        args.push('-c:a', 'libvorbis', '-q:a', '6')
      }
      break
    case 'opus':
      args.push('-c:a', 'libopus', '-b:a', `${opts.audioBitrateKbps || 128}k`)
      break
    case 'wma':
      args.push('-c:a', 'wmav2', '-f', 'asf', '-b:a', `${opts.audioBitrateKbps || 128}k`)
      break
    default:
      args.push('-c:a', 'copy')
  }

  args.push(outputPath)
  return args
}

const MAX_STDERR_KEEP = 4000

function executeFfmpeg(
  ff: string,
  args: string[],
  outputPath: string,
  signal?: AbortSignal,
  onProgress?: (ratio: number) => void
): Promise<{ outputPath: string }> {
  return new Promise((resolve, reject) => {
    const proc = spawn(ff, args, { windowsHide: true })
    let durationSec = 0
    let stderrTail = ''
    let carryBuffer = ''
    let settled = false

    const cleanupPartialFile = async () => {
      try {
        await rm(outputPath, { force: true })
      } catch {
        // ignore cleanup error
      }
    }

    const onAbort = () => {
      if (settled) return
      settled = true
      try {
        proc.kill('SIGKILL')
      } catch {
        // ignore kill error
      }
      void cleanupPartialFile().finally(() => {
        reject(new Error('任务已取消'))
      })
    }

    signal?.addEventListener('abort', onAbort, { once: true })

    proc.stderr?.on('data', (chunk: Buffer) => {
      const s = chunk.toString()
      stderrTail = (stderrTail + s).slice(-MAX_STDERR_KEEP)

      // 保留上一次末尾 64 字符拼接，防止 Duration 或 time= 跨 chunk 断裂
      const combined = carryBuffer + s
      carryBuffer = s.slice(-64)

      if (durationSec === 0) {
        const durMatch = combined.match(/Duration:\s*(\d{2}):(\d{2}):(\d{2}\.\d{2})/)
        if (durMatch) {
          const h = Number(durMatch[1])
          const m = Number(durMatch[2])
          const sec = Number(durMatch[3])
          durationSec = h * 3600 + m * 60 + sec
        }
      }

      if (durationSec > 0 && onProgress) {
        const timeMatches = [...combined.matchAll(/time=(\d{2}):(\d{2}):(\d{2}\.\d{2})/g)]
        if (timeMatches.length > 0) {
          const lastMatch = timeMatches[timeMatches.length - 1]
          const h = Number(lastMatch[1])
          const m = Number(lastMatch[2])
          const sec = Number(lastMatch[3])
          const cur = h * 3600 + m * 60 + sec
          onProgress(Math.min(0.99, Math.max(0, cur / durationSec)))
        }
      }
    })

    proc.on('error', (err) => {
      if (settled) return
      settled = true
      signal?.removeEventListener('abort', onAbort)
      void cleanupPartialFile().finally(() => reject(err))
    })

    proc.on('close', (code) => {
      if (settled) return
      settled = true
      signal?.removeEventListener('abort', onAbort)

      if (code === 0) {
        onProgress?.(1)
        resolve({ outputPath })
      } else {
        void cleanupPartialFile().finally(() => {
          reject(new Error(`ffmpeg 退出码 ${code}\n${stderrTail.slice(-2000)}`))
        })
      }
    })
  })
}

/** 从 stderr 解析进度，自动保留封面并在兼容异常时回退为纯音频模式 */
export async function runFfmpeg(
  opts: TranscodeOptions,
  onProgress?: (ratio: number) => void
): Promise<{ outputPath: string }> {
  const ff = resolveFfmpegBinary()
  if (!ff) {
    return Promise.reject(new Error('未找到 ffmpeg 可执行文件（ffmpeg-static）'))
  }

  if (opts.signal?.aborted) {
    return Promise.reject(new Error('任务已取消'))
  }

  const outputPath =
    opts.outputPath ?? buildOutputPath(opts.inputPath, opts.outputDir, opts.outputFormat)

  const inputExt = extname(opts.inputPath).slice(1).toLowerCase()
  const tryCover =
    COVER_SUPPORTED_FORMATS.has(opts.outputFormat) && !VIDEO_CONTAINER_EXT.has(inputExt)

  try {
    return await executeFfmpeg(
      ff,
      buildFfmpegArgs(opts, outputPath, tryCover),
      outputPath,
      opts.signal,
      onProgress
    )
  } catch (err) {
    if (tryCover && !opts.signal?.aborted) {
      return executeFfmpeg(
        ff,
        buildFfmpegArgs(opts, outputPath, false),
        outputPath,
        opts.signal,
        onProgress
      )
    }
    throw err
  }
}

export function buildOutputPathFor(
  inputPath: string,
  outputDir: string,
  format: AudioOutputFormat
): string {
  return buildOutputPath(inputPath, outputDir, format)
}

