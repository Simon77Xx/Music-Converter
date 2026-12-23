# MuSwitch

专注于**跨平台音乐格式转换**的轻量桌面工具，搭配可自定义形象与音效的桌面小鲸鱼贴边挂件，帮你把下载的音乐无缝转换为网易云音乐、Apple Music、车载播放等目标平台可直接导入的格式。

## 核心能力

- **跨平台一键预设**：
  - **Apple Music 无损**：FLAC / WAV / APE 等无损转 **M4A (ALAC 无损)**，完整保留内嵌专辑封面与元数据；
  - **Apple Music 轻量**：M4A (AAC 256k)，适配 iPhone / iTunes 原生导入；
  - **网易云音乐**：MP3 (320k，标准 ID3v2.3 标签) 或 FLAC 通用无损。
- **保留专辑封面、标签与 `.lrc` 歌词**：转换时保留歌名、歌手、专辑、封面图（`attached_pic`），并自动同步复制同目录的同名 `.lrc` 歌词文件。
- **整文件夹批量并发转换**：直接选择或拖入整个歌单文件夹，自动递归扫描全部音频并保留目录结构，多核并发快速完成。
- **智能无损直通**：已符合目标格式的歌曲支持直接无损复制，避免反复有损转码导致的音质劣化。
- **自动检测导入目录**：如本机存在 Apple Music / iTunes 的自动导入文件夹，界面会自动提供一键输出快捷按钮。
- **桌面小鲸鱼挂件**：平时静静贴靠在桌面边缘，拖拽音频或文件夹到小鲸鱼即可唤醒转换。

## 技术栈

- **Electron + Vite + TypeScript + React 18**
- **ffmpeg-static**：内置离线 FFmpeg 音视频处理引擎
- **Web Audio API**：桌宠交互与任务完成提示音播放

## 默认输出目录

- **Windows**：`%USERPROFILE%\MuSwitchOutput`
- **macOS / Linux**：`~/MuSwitchOutput`

也可在转换界面自由修改输出目录（自动记忆）或直接选用原文件所在目录。

## 支持的常见格式

- **可直接转换**：MP3、FLAC、WAV、AAC、M4A、ALAC、OGG、OPUS、WMA、APE、AIFF，以及 MP4 / M4V / MKV / WebM 中的音轨。
- **专有加密容器说明**：NCM、KGM、QMC、MFLAC、KWM 等平台加密文件受版权与加密限制，FFmpeg 无法直接解码；请先在拥有合法权限的前提下自行处理为通用音频后再导入本工具。

## 开发与打包

```bash
npm install
npm run dev      # 开发模式
npm run build    # 构建主进程、预加载脚本与渲染层
npm run pack     # 本地生成 Windows 免安装目录 (release/win-unpacked)
```

## 合规提示

请在合法授权范围内仅对个人拥有使用权的音频文件进行格式转换，遵守所在地区法律法规及各音乐平台服务条款。
