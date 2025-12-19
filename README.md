# Climb Game & Level Editor (AI-Powered)

这是一个基于物理引擎的高难度攀爬游戏，类似《Getting Over It》，但集成了强大的关卡编辑器和 AI 辅助的 UGC（用户生成内容）功能。

## 🎮 核心功能

### 1. 双重游戏模式
*   **Hammer Mode (锤子模式)**: 经典的物理操控玩法。使用鼠标挥动锤子，利用物理摩擦力和惯性攀爬障碍。
*   **Platformer Mode (平台跳跃)**: 传统的横版过关玩法。使用键盘方向键移动和跳跃。

### 2. 强大的关卡编辑器
*   **无限画布**: 支持鼠标中键平移和滚轮缩放，摆脱窗口限制。
*   **所见即所得**: 拖拽放置物体，使用 Gizmo 手柄进行移动、旋转和缩放。
*   **属性面板**: 精确调整物体坐标、角度、大小、物理属性（静止/碰撞体）。
*   **场景管理**: 层级面板 (Hierarchy) 支持快速选中、重命名、复制 (Ctrl+D) 和删除 (Del)。
*   **保存与分享**: 关卡可保存为 JSON 文件，支持本地读取加载。

### 3. AI 驱动的 UGC 系统
*   **智能素材生成**: 用户上传任意图片，后台自动调用 AI 模型 (U2Net) 移除背景。
*   **自动碰撞体**: 使用计算机视觉算法 (OpenCV) 提取图像轮廓，自动生成精确的多边形物理碰撞体。
*   **批量处理**: 支持一次性上传多张图片，自动排队处理并导入素材库。

## 🛠️ 技术栈

*   **客户端**: Electron + HTML5 Canvas + Matter.js (物理引擎)
*   **服务端**: Python + Flask
*   **AI/图像处理**: rembg (背景移除), OpenCV (轮廓提取), NumPy

## 🚀 安装与运行

### 前置要求
*   Node.js (v16+)
*   Python (v3.8+)

### 1. 启动 Python 图片处理服务
该服务负责处理 UGC 图片上传、抠图和碰撞体生成。

```powershell
cd server
# 创建并激活虚拟环境 (Windows)
python -m venv venv
.\venv\Scripts\activate

# 安装依赖
pip install -r requirements.txt

# 启动服务 (默认端口 5000)
python app.py
```
*注意：首次运行会自动下载语义分割模型（约 170MB），请耐心等待。*

### 2. 启动游戏客户端
```powershell
cd client
# 安装依赖
npm install

# 启动应用
npm start
```

## 📖 操作指南

### 编辑器模式 (Editor Mode)
*   **平移视角**: 按住 `空格键` + 左键拖拽，或按住 `鼠标中键` 拖拽。
*   **移动视角**: `W/A/S/D` 键。
*   **缩放视角**: 鼠标滚轮。
*   **放置物体**: 从左侧素材栏拖拽物体到画布。
*   **选择物体**: 左键点击物体。
*   **操作物体**:
    *   **移动**: 拖拽物体本体。
    *   **旋转**: 拖拽上方圆形手柄。
    *   **缩放**: 拖拽四角方形手柄。
*   **复制**: `Ctrl + D`
*   **删除**: `Delete` 或 `Del`
*   **上传素材**: 点击左侧 "UGC" 旁的小加号按钮，选择图片（支持多选）。

### 游玩模式 (Play Mode)
点击顶部 "Play" 按钮切换模式。

*   **锤子模式 (Hammer)**:
    *   移动鼠标控制锤子挥舞方向。
    *   利用物理惯性钩住地形或弹跳。
*   **平台跳跃模式 (Platformer)**:
    *   `←` / `→`: 左右移动。
    *   `空格键`: 跳跃。

## 📂 项目结构
```
climb-game/
├── client/                 # Electron 客户端
│   ├── main.js            # 主进程 (窗口管理, IPC)
│   ├── renderer.js        # 渲染进程 (游戏逻辑, 编辑器, 物理引擎)
│   ├── index.html         # UI 布局
│   └── style.css          # 样式表
└── server/                 # Python 微服务
    ├── app.py             # Flask 应用入口
    ├── requirements.txt   # Python 依赖
    ├── uploads/           # 临时上传目录
    └── processed/         # 处理后的透明贴图目录
```
