# Apollo 机器人模型实验室

一个纯前端的机器人模型交互页面。浏览器直接完成 Three.js 渲染、32 轴关节控制、预设动作、外壳拆解和躯干剖切，无需后端、数据库、账号或远程 API。

## 直接使用

下载根目录 `index.html` 或 `Apollo机器人探索实验室.html`，用支持 WebGL 和 `DecompressionStream` 的现代浏览器打开。JavaScript、CSS 与压缩 GLB 均嵌入 HTML，打开时不依赖 CDN 或其他网络请求。

页面提供挥手、原地走路、起跳落地、转头、前伸、待机六组动作，以及暂停、复位、速度、循环和手动关节控制。拖动模型旋转、滚轮缩放；触屏支持单指旋转与双指缩放。可切换整机、剖切和拆解。动作进度条按需求移除。

## 本地开发

使用 Node.js 22 或更高版本：

```sh
npm ci
npm run build
npm run preview
```

预览默认地址为 `http://127.0.0.1:4786`。端口冲突时可设置 `PORT`。预览脚本仅用于本地静态文件访问，交付页面不依赖此进程。

修改 `apollo-lab` 下的源码后重新运行 `npm run build`。不要直接修改生成的 HTML；构建会同步更新两个根目录页面和 `dist/index.html`。

## 静态部署

执行 `npm ci && npm run build`，将 `dist/` 作为静态站点发布目录，入口为 `index.html`。也可以直接将根目录已生成的 `index.html` 发布到 GitHub Pages 等静态托管服务。页面使用相对定位与内嵌资源，可部署到仓库子路径。

Node.js 和 npm 只用于开发与构建，访问者无需安装。

## 源码结构

| 文件 | 职责 |
| --- | --- |
| `apollo-lab/template.html` | 页面结构、说明对话框与基础语义 |
| `apollo-lab/ui.css` | 配色、排版、布局及响应式界面 |
| `apollo-lab/motion.css` | 动作与关节控制样式 |
| `apollo-lab/viewer.js` | 三维场景、视角、点选、拆解与剖切 |
| `apollo-lab/motion-controls.js` | 动作播放与手动关节控件 |
| `apollo-lab/motion.js` | 六组预设动作和关节状态 |
| `apollo-lab/locomotion.js` | 走路与起跳的脚底轨迹和逆运动学 |
| `apollo-lab/build.mjs` | 打包脚本并生成离线 HTML |
| `apollo-mujoco-assets/` | 原模型、资源、许可证与压缩 GLB |

## 验证

```sh
npm test
npx playwright install chromium
npm run test:ui
```

已安装 Chrome 时可设置 `CHROME_PATH` 使用现有浏览器。数值测试检查关节限位、脚底接触、步态、循环及复位；浏览器检查控件、走路/起跳、拆解/剖切、键盘对话框、320–1920px 布局以及离线页面无外部请求。

## 模型与演示边界

模型来自 Google DeepMind MuJoCo Menagerie 的 Apptronik Apollo，原始资源许可证见 `apollo-mujoco-assets/LICENSE`。详细映射见 `apollo-lab/APOLLO_MODEL_GUIDE.md`。

页面按源模型关节轴和限位进行预设运动学展示，没有运行 MuJoCo 动力学、碰撞或自平衡求解，不能用于真机控制。
