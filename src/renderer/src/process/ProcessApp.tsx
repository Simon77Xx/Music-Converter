import { useCallback, useEffect, useState } from 'react'
import type {
  AudioOutputFormat,
  DropTask,
  PetConfig,
  PlatformImportDir,
  ProcessTabId,
  TranscodeResult
} from '../../../shared/types'
import { SoundAndRoleTab } from './SnapAndSoundTabs'

const FORMATS: {
  id: AudioOutputFormat
  label: string
  desc: string
  lossy: boolean
}[] = [
  { id: 'mp3', label: 'MP3', desc: '全平台 / 网易云', lossy: true },
  { id: 'alac', label: 'ALAC', desc: 'Apple 无损 .m4a', lossy: false },
  { id: 'm4a', label: 'M4A', desc: 'Apple AAC', lossy: true },
  { id: 'flac', label: 'FLAC', desc: '通用无损', lossy: false },
  { id: 'wav', label: 'WAV', desc: '未压缩母带', lossy: false },
  { id: 'aac', label: 'AAC', desc: '高音质流媒体', lossy: true },
  { id: 'opus', label: 'OPUS', desc: '高压缩比音频', lossy: true },
  { id: 'ogg', label: 'OGG', desc: '开源音频容器', lossy: true },
  { id: 'wma', label: 'WMA', desc: 'Windows 传统', lossy: true }
]

const PLATFORM_PRESETS: {
  id: string
  title: string
  subtitle: string
  format: AudioOutputFormat
  bitrate?: number
}[] = [
  {
    id: 'apple-alac',
    title: '🍎 Apple Music 无损',
    subtitle: 'M4A (ALAC 无损) · FLAC 无损直导，完整保封面',
    format: 'alac'
  },
  {
    id: 'apple-aac',
    title: '🍎 Apple Music 轻量',
    subtitle: 'M4A (AAC 256k) · 体积小，iPhone / iTunes 原生',
    format: 'm4a',
    bitrate: 256
  },
  {
    id: 'netease',
    title: '☁️ 网易云音乐',
    subtitle: 'MP3 (320k) · 标准 ID3v2.3 标签，云盘秒识',
    format: 'mp3',
    bitrate: 320
  },
  {
    id: 'lossless',
    title: '💎 通用无损（FLAC）',
    subtitle: 'FLAC 无损 · 网易云云盘 / QQ / 酷狗通用',
    format: 'flac'
  }
]

const BITRATES = [128, 192, 256, 320] as const

type Phase = 'idle' | 'running' | 'done' | 'error'

export function ProcessApp(): JSX.Element {
  const initialParams = new URLSearchParams(window.location.search)
  const rawTab = initialParams.get('tab')
  const [activeTab, setActiveTab] = useState<'converter' | 'sound-role'>(
    rawTab === 'sound-role' ? 'sound-role' : 'converter'
  )
  const [taskId, setTaskId] = useState<string>(initialParams.get('taskId') || 'manual-task')

  const [task, setTask] = useState<DropTask | null>(null)
  const [petConfig, setPetConfig] = useState<PetConfig | null>(null)
  const [outputDir, setOutputDir] = useState<string>('')
  const [defaultOutputDir, setDefaultOutputDir] = useState<string>('')
  const [sourceParentDir, setSourceParentDir] = useState<string>('')
  const [platformImportDirs, setPlatformImportDirs] = useState<PlatformImportDir[]>([])

  const [selectedPreset, setSelectedPreset] = useState<string>('netease')
  const [format, setFormat] = useState<AudioOutputFormat>('mp3')
  const [bitrate, setBitrate] = useState<number>(320)
  const [smartPassthrough, setSmartPassthrough] = useState<boolean>(true)
  const [copyLrc, setCopyLrc] = useState<boolean>(true)
  const [preserveFolderStructure, setPreserveFolderStructure] = useState<boolean>(true)

  const [phase, setPhase] = useState<Phase>('idle')
  const [progressInfo, setProgressInfo] = useState<{
    ratio: number
    completed: number
    total: number
  }>({ ratio: 0, completed: 0, total: 0 })
  const [error, setError] = useState<string | null>(null)
  const [doneResult, setDoneResult] = useState<TranscodeResult | null>(null)

  const updateSourceParent = useCallback(async (t: DropTask) => {
    const targetPath = t.sourceRootDir || t.paths[0]
    if (!targetPath) {
      setSourceParentDir('')
      return
    }
    const parent = await window.softcreate.getParentDir(targetPath)
    setSourceParentDir(parent)
  }, [])

  const loadTaskById = useCallback(
    async (id: string) => {
      const t = await window.softcreate.getTask(id)
      if (t) {
        setTask(t)
        setPhase('idle')
        setError(null)
        setDoneResult(null)
        await updateSourceParent(t)
      }
    },
    [updateSourceParent]
  )

  useEffect(() => {
    void loadTaskById(taskId)
    void window.softcreate.getOutputDir().then(setOutputDir)
    void window.softcreate.getDefaultOutputDir().then(setDefaultOutputDir)
    void window.softcreate.getPlatformImportDirs().then(setPlatformImportDirs)
    void window.softcreate.getPetConfig().then(setPetConfig)

    const unsubNav = window.softcreate.onStudioNavigate(
      (payload: { tab: ProcessTabId; taskId?: string | null }) => {
        setActiveTab(payload.tab === 'sound-role' ? 'sound-role' : 'converter')
        if (payload.taskId) {
          setTaskId(payload.taskId)
          void loadTaskById(payload.taskId)
        }
      }
    )

    const unsubCfg = window.softcreate.onPetConfigUpdated((cfg) => {
      setPetConfig(cfg)
    })

    return () => {
      unsubNav()
      unsubCfg()
    }
  }, [loadTaskById, taskId])

  useEffect(() => {
    return window.softcreate.onJobProgress((payload) => {
      if (payload.taskId !== taskId) return
      setProgressInfo({
        ratio: payload.ratio,
        completed: payload.completed,
        total: payload.total
      })
    })
  }, [taskId])

  const handleSavePetConfig = async (partial: Partial<PetConfig>) => {
    const saved = await window.softcreate.savePetConfig(partial)
    setPetConfig(saved)
  }

  const handlePickFiles = async (mode: 'audio' | 'folder') => {
    const res = await window.softcreate.pickFilesForStudio(mode)
    if (!res) return
    setTaskId(res.taskId)
    setTask(res.task)
    setPhase('idle')
    setError(null)
    setDoneResult(null)
    await updateSourceParent(res.task)
  }

  const handleDropInStudio = async (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    const files = Array.from(e.dataTransfer?.files ?? [])
    if (files.length === 0) return
    const paths = files.map((f) => window.softcreate.getPathForFile(f))
    try {
      const analyzed = await window.softcreate.analyzeDrop(paths)
      const newId = await window.softcreate.openTask(analyzed)
      setTaskId(newId)
      setTask(analyzed)
      setPhase('idle')
      setError(null)
      setDoneResult(null)
      await updateSourceParent(analyzed)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      setPhase('error')
    }
  }

  const handlePickOutputDir = async () => {
    const picked = await window.softcreate.pickOutputDir()
    if (picked) setOutputDir(picked)
  }

  const handleSetCustomDir = async (dir: string) => {
    const saved = await window.softcreate.setOutputDir(dir)
    setOutputDir(saved)
  }

  const handleResetDefaultDir = async () => {
    const saved = await window.softcreate.setOutputDir(null)
    setOutputDir(saved)
  }

  const activeFormatMeta = FORMATS.find((f) => f.id === format)
  const isLossyFormat = Boolean(activeFormatMeta?.lossy)
  const canStart = Boolean(task && task.kind !== 'unsupported' && task.paths.length > 0)

  const runTranscode = async () => {
    if (!canStart || !task) return
    setError(null)
    setDoneResult(null)
    setPhase('running')
    setProgressInfo({ ratio: 0, completed: 0, total: task.paths.length })
    try {
      const result = await window.softcreate.transcode({
        taskId,
        paths: task.paths,
        outputFormat: format,
        outputDir,
        bitrateKbps: isLossyFormat ? bitrate : undefined,
        sourceRootDir: task.sourceRootDir,
        preserveFolderStructure: Boolean(task.sourceRootDir && preserveFolderStructure),
        smartPassthrough,
        copyLrc
      })
      setDoneResult(result)
      setOutputDir(result.outputDir)
      setPhase('done')
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setPhase('error')
    }
  }

  const handleCancelJob = async () => {
    await window.softcreate.cancelJob(taskId)
  }

  const isDefaultDir =
    !defaultOutputDir || outputDir.toLowerCase() === defaultOutputDir.toLowerCase()
  const isSourceDir =
    Boolean(sourceParentDir) &&
    outputDir.toLowerCase() === sourceParentDir.toLowerCase()
  const progressPct = Math.round(progressInfo.ratio * 100)

  return (
    <div
      className="wstudio-root"
      onDragOver={(e) => {
        e.preventDefault()
        e.stopPropagation()
      }}
      onDrop={(e) => void handleDropInStudio(e)}
    >
      {/* 顶部清爽双 Tab 导航栏：音乐转换主功能 + 桌宠设置 */}
      <div className="wstudio-navbar">
        <div className="wstudio-nav-tabs">
          <button
            type="button"
            className={`wstudio-nav-tab ${activeTab === 'converter' ? 'active' : ''}`}
            onClick={() => setActiveTab('converter')}
          >
            🎵 音乐格式转换
          </button>
          <button
            type="button"
            className={`wstudio-nav-tab ${activeTab === 'sound-role' ? 'active' : ''}`}
            onClick={() => setActiveTab('sound-role')}
          >
            🐳 桌宠形象 & 音效设置
          </button>
        </div>
      </div>

      {/* TAB 1: 音乐格式转换（单一核心功能） */}
      {activeTab === 'converter' && (
        <div className="wstudio-panel">
          {/* 文件与文件夹投喂区 */}
          <div className="wstudio-card wstudio-pick-card">
            <div className="wstudio-card-head">
              <div className="wstudio-card-title">
                {task
                  ? `🎵 已载入：${task.label}`
                  : '🎵 选择或拖入音乐文件 / 整个音乐文件夹'}
              </div>
              {task && (
                <span className="wstudio-badge">
                  {task.paths.length > 0
                    ? `共 ${task.paths.length} 首音乐${
                        task.ignoredCount ? ` · 忽略 ${task.ignoredCount} 个非音频` : ''
                      }`
                    : '未找到可转换音乐'}
                </span>
              )}
            </div>

            <div className="wstudio-pick-actions">
              <button
                type="button"
                className="wstudio-primary-btn"
                onClick={() => void handlePickFiles('audio')}
              >
                ＋ 选择音乐文件（可多选）
              </button>
              <button
                type="button"
                className="wstudio-secondary-btn"
                onClick={() => void handlePickFiles('folder')}
              >
                📁 选择音乐文件夹（整批扫描）
              </button>
              {task && (
                <button
                  type="button"
                  className="wstudio-mini-btn"
                  onClick={() => {
                    setTask(null)
                    setPhase('idle')
                    setError(null)
                    setDoneResult(null)
                    setSourceParentDir('')
                  }}
                >
                  清空重选
                </button>
              )}
            </div>

            {task?.proprietary && (
              <div className="wstudio-warn">
                {task.paths.length > 0
                  ? `⚠️ 检测到 ${task.proprietaryCount ?? ''} 首平台加密格式（如 QMC / MFLAC / NCM / KGM），已自动跳过；其余 ${task.paths.length} 首可正常转换。`
                  : '⚠️ 检测到平台加密容器（如 QMC / MFLAC / NCM / KGM）。FFmpeg 无法直接解码加密流，请先解锁为通用音频或下载非加密格式后再导入转换。'}
              </div>
            )}
          </div>

          {/* 目标平台预设 & 音频格式设置 */}
          {phase === 'idle' && (
            <div className="wstudio-card">
              <div className="wstudio-sec-label">
                🎯 目标平台一键适配（完整保留专辑封面、歌名 / 歌手 / 专辑标签）
              </div>
              <div className="wstudio-preset-grid">
                {PLATFORM_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className={`wstudio-preset-card ${
                      selectedPreset === p.id && format === p.format ? 'active' : ''
                    }`}
                    onClick={() => {
                      setSelectedPreset(p.id)
                      setFormat(p.format)
                      if (p.bitrate) setBitrate(p.bitrate)
                    }}
                  >
                    <div className="wstudio-preset-title">{p.title}</div>
                    <div className="wstudio-preset-sub">{p.subtitle}</div>
                  </button>
                ))}
              </div>

              <div className="wstudio-sec-label" style={{ marginTop: 12 }}>
                或自由选择目标输出格式
              </div>
              <div className="wstudio-format-grid">
                {FORMATS.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    className={`wstudio-fmt-card ${format === f.id ? 'active' : ''}`}
                    onClick={() => {
                      setSelectedPreset('custom')
                      setFormat(f.id)
                    }}
                  >
                    <span className="wstudio-fmt-name">{f.label}</span>
                    <span className="wstudio-fmt-desc">{f.desc}</span>
                  </button>
                ))}
              </div>

              {isLossyFormat && (
                <div className="wstudio-bitrate-row">
                  <span className="wstudio-sec-label" style={{ margin: 0 }}>
                    音质码率：
                  </span>
                  <div className="wstudio-chip-row">
                    {BITRATES.map((b) => (
                      <button
                        key={b}
                        type="button"
                        className={`wstudio-chip ${bitrate === b ? 'active' : ''}`}
                        onClick={() => {
                          setSelectedPreset('custom')
                          setBitrate(b)
                        }}
                      >
                        {b} kbps
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="wstudio-opt-row">
                <label className="wstudio-opt-check">
                  <input
                    type="checkbox"
                    checked={smartPassthrough}
                    onChange={(e) => setSmartPassthrough(e.target.checked)}
                  />
                  <span>已符合目标格式时直接复制（不二次压缩）</span>
                </label>
                <label className="wstudio-opt-check">
                  <input
                    type="checkbox"
                    checked={copyLrc}
                    onChange={(e) => setCopyLrc(e.target.checked)}
                  />
                  <span>同步复制同名 .lrc 歌词</span>
                </label>
                {task?.sourceRootDir && (
                  <label className="wstudio-opt-check">
                    <input
                      type="checkbox"
                      checked={preserveFolderStructure}
                      onChange={(e) => setPreserveFolderStructure(e.target.checked)}
                    />
                    <span>保留原文件夹目录结构</span>
                  </label>
                )}
              </div>
            </div>
          )}

          {/* 输出目录自由选择卡片 */}
          <div className="wstudio-card">
            <div className="wstudio-card-head">
              <div className="wstudio-card-title">📂 输出位置（自动记忆）</div>
              <div className="wstudio-add-bar">
                <button
                  type="button"
                  className="wstudio-mini-btn active"
                  onClick={() => void handlePickOutputDir()}
                >
                  📁 选择目录…
                </button>
                {platformImportDirs.map((dir) => {
                  const active = outputDir.toLowerCase() === dir.path.toLowerCase()
                  return (
                    <button
                      key={dir.id}
                      type="button"
                      className={`wstudio-mini-btn ${active ? 'active' : ''}`}
                      title={`设为：${dir.path}`}
                      onClick={() => void handleSetCustomDir(dir.path)}
                    >
                      {dir.label}
                    </button>
                  )
                })}
                {sourceParentDir && !isSourceDir && (
                  <button
                    type="button"
                    className="wstudio-mini-btn"
                    title={`设为：${sourceParentDir}`}
                    onClick={() => void handleSetCustomDir(sourceParentDir)}
                  >
                    📍 原文件目录
                  </button>
                )}
                {!isDefaultDir && (
                  <button
                    type="button"
                    className="wstudio-mini-btn"
                    onClick={() => void handleResetDefaultDir()}
                  >
                    ↺ 默认目录
                  </button>
                )}
                {outputDir && (
                  <button
                    type="button"
                    className="wstudio-mini-btn"
                    onClick={() => void window.softcreate.openPath(outputDir)}
                  >
                    ↗ 打开
                  </button>
                )}
              </div>
            </div>
            <div className="wstudio-path-box">{outputDir}</div>
          </div>

          {/* 底部执行按钮 / 进度条 / 完成结果 */}
          {phase === 'idle' && (
            <div className="wstudio-cta-bar">
              <button
                type="button"
                className="wstudio-cta-btn"
                disabled={!canStart}
                onClick={() => void runTranscode()}
              >
                {canStart && task
                  ? `▶ 开始转换为 ${format === 'alac' ? 'M4A (ALAC 无损)' : format.toUpperCase()}（共 ${task.paths.length} 首）`
                  : task
                    ? '当前没有可直接转换的音乐文件，请重新选择'
                    : '请先选择音乐文件 / 文件夹，或直接拖入窗口'}
              </button>
            </div>
          )}

          {phase === 'running' && (
            <div className="wstudio-card">
              <div className="wstudio-card-head">
                <span className="wstudio-card-title">
                  ⏳ 正在多核高速转换中… {progressInfo.completed} / {progressInfo.total} 首（
                  {progressPct}%）
                </span>
                <button
                  type="button"
                  className="wstudio-mini-btn danger"
                  onClick={() => void handleCancelJob()}
                >
                  取消任务
                </button>
              </div>
              <div className="wstudio-progress-track">
                <div
                  className="wstudio-progress-fill"
                  style={{ width: `${Math.min(100, progressPct)}%` }}
                />
              </div>
            </div>
          )}

          {phase === 'error' && (
            <div className="wstudio-card">
              <div className="wstudio-err">{error}</div>
              <div className="wstudio-pick-actions" style={{ marginTop: 10 }}>
                <button
                  type="button"
                  className="wstudio-primary-btn"
                  onClick={() => {
                    setError(null)
                    setPhase('idle')
                  }}
                >
                  返回重试
                </button>
              </div>
            </div>
          )}

          {phase === 'done' && doneResult && (
            <div className="wstudio-card">
              <div className="wstudio-card-title">
                ✅ 转换完成！共处理 {doneResult.outputPaths.length} 首（转码{' '}
                {doneResult.convertedCount} 首
                {doneResult.copiedCount > 0 ? `、无损直通 ${doneResult.copiedCount} 首` : ''}
                {doneResult.lrcCopiedCount > 0
                  ? `、同步歌词 ${doneResult.lrcCopiedCount} 份`
                  : ''}
                ），可直接导入音乐软件
              </div>
              <div className="wstudio-path-box" style={{ marginTop: 8 }}>
                {doneResult.outputPaths.length > 12
                  ? `${doneResult.outputPaths.slice(0, 10).join('\n')}\n… 等共 ${doneResult.outputPaths.length} 首`
                  : doneResult.outputPaths.join('\n')}
              </div>
              <div className="wstudio-pick-actions" style={{ marginTop: 10 }}>
                <button
                  type="button"
                  className="wstudio-primary-btn"
                  onClick={() => void window.softcreate.openPath(doneResult.outputDir)}
                >
                  📂 打开输出目录
                </button>
                {doneResult.outputPaths.length > 0 && (
                  <button
                    type="button"
                    className="wstudio-secondary-btn"
                    onClick={() =>
                      void window.softcreate.showItemInFolder(doneResult.outputPaths[0])
                    }
                  >
                    🔍 在文件夹中定位首曲
                  </button>
                )}
                <button
                  type="button"
                  className="wstudio-mini-btn"
                  onClick={() => setPhase('idle')}
                >
                  继续转换其他音乐
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: 桌宠形象 & 音效设置 */}
      {activeTab === 'sound-role' && petConfig && (
        <SoundAndRoleTab config={petConfig} onSave={handleSavePetConfig} />
      )}
    </div>
  )
}
