# Apollo 模型研究笔记

> 更新：2026-12-03。用途：按原始模型的真实关节轴、稳定 body 路径和安全行程驱动动作、点选说明和爆炸图。

## 结论与模型边界

- 来源是 Google DeepMind 的 MuJoCo Menagerie `apptronik_apollo`。网页使用该模型的 **44 个原始 STL 文件**，渲染图也是原模型网格装配，不是新画的机器人外形。
- 从 MJCF 提取：**36 个 body、33 个关节（其中 1 个 floating base + 32 个转动关节）、32 个位置驱动器**。32 个可动轴按躯干 3、颈部 3、双臂各 7、双腿各 6 分组，合计 `3+3+7+7+6+6=32`。
- 关节角在源文件中以 rad 保存；表中把机械行程和初始姿态转换成度，供网页控件和人工审阅。
- 原始 GLB 约 22.83 MB、165 个节点、88 个 PBR 网格变体、60 个可视网格实例、1,424,169 个三角面。没有 glTF 动画片段。
- STL 提供的是几何网格，不带原始 PBR 纹理；网页转换器按 MJCF 的深浅结构类别指派了两种展示材质。因此**形状来自 Apollo 原网格，当前金属度、粗糙度和表面着色是网页展示近似**。
- MJCF 中另有 18 个碰撞形状（box×4、capsule×14）。**当前网页 GLB 没有带入这些碰撞形状；页面也没有运行 MuJoCo**。因此后续用 Three.js 动关节时属于运动学演示，不代表重心、落足、扭矩或行走稳定性经过求解。
- 每只手有 4 个原来躲在 `<frame>` 变换里的指尖网格；旧转换器漏掉了它们，现已保留其 MJCF frame 层级，因此完整模型共有 60 个视觉网格实例。手指有独立外观网格，但这份 32 轴模型**没有独立手指驱动器**。可以摆手腕，不能说手指正在被模型驱动。
- `battery_mount_fix` 是电池安装件的网格，**不是电芯**。该 Apollo 模型没有独立 CPU 芯片网格，不应把后加示意件说成原厂模型内部部件。

## 运动链

| 模块 | 驱动轴数 | 原始关节名 |
|---|---:|---|
| 躯干 | 3 | `torso_yaw, torso_roll, torso_pitch` |
| 颈部 | 3 | `neck_yaw, neck_roll, neck_pitch` |
| 左臂 | 7 | `l_shoulder_aa, l_shoulder_ie, l_shoulder_fe, l_elbow_fe, l_wrist_roll, l_wrist_yaw, l_wrist_pitch` |
| 右臂 | 7 | `r_shoulder_aa, r_shoulder_ie, r_shoulder_fe, r_elbow_fe, r_wrist_roll, r_wrist_yaw, r_wrist_pitch` |
| 左腿 | 6 | `l_hip_ie, l_hip_aa, l_hip_fe, l_knee_fe, l_ankle_ie, l_ankle_pd` |
| 右腿 | 6 | `r_hip_ie, r_hip_aa, r_hip_fe, r_knee_fe, r_ankle_ie, r_ankle_pd` |

下表使用 MJCF 机身局部轴；姿势是 XML `stand` keyframe 的 qpos，不是我按截图估出来的值。

| 关节 | 对应 glTF body 节点 | 局部转轴 | 允许范围 | `stand` 姿势 |
|---|---|---|---|---|
| `torso_yaw` | `torso_roll_link` | `[0.0, 0.0, -1.0]` | -47.5° 至 47.5° | 0.0° |
| `torso_roll` | `torso_pitch_link` | `[1.0, 0.0, 0.0]` | -12.0° 至 12.0° | 0.0° |
| `torso_pitch` | `torso_link` | `[0.0, 1.0, 0.0]` | -17.5° 至 77.5° | 0.0° |
| `neck_yaw` | `neck_yaw_link` | `[0.0, 0.0, 1.0]` | -95.0° 至 95.0° | 0.0° |
| `neck_roll` | `neck_roll_link` | `[1.0, 0.0, 0.0]` | -45.0° 至 45.0° | 0.0° |
| `neck_pitch` | `neck_pitch_link` | `[0.0, 1.0, 0.0]` | -15.0° 至 30.0° | 0.0° |
| `l_shoulder_aa` | `l_shoulder_aa_link` | `[1.0, 0.0, 0.0]` | -7.0° 至 92.0° | 11.5° |
| `l_shoulder_ie` | `l_shoulder_ie_link` | `[0.0, 0.0, 1.0]` | -27.0° 至 27.0° | 0.0° |
| `l_shoulder_fe` | `l_shoulder_fe_link` | `[0.0, 1.0, 0.0]` | -125.0° 至 35.0° | 5.7° |
| `l_elbow_fe` | `l_elbow_fe_link` | `[0.0, 1.0, 0.0]` | -150.0° 至 10.0° | -22.9° |
| `l_wrist_roll` | `l_wrist_roll_link` | `[0.0, 0.0, 1.0]` | -95.0° 至 95.0° | 0.0° |
| `l_wrist_yaw` | `l_wrist_yaw_link` | `[1.0, 0.0, 0.0]` | -40.0° 至 40.0° | 0.0° |
| `l_wrist_pitch` | `l_wrist_pitch_link` | `[1.0, 0.0, 0.0]` | -43.0° 至 91.0° | 0.0° |
| `r_shoulder_aa` | `r_shoulder_aa_link` | `[1.0, 0.0, 0.0]` | -92.0° 至 7.0° | -11.5° |
| `r_shoulder_ie` | `r_shoulder_ie_link` | `[0.0, 0.0, 1.0]` | -27.0° 至 27.0° | 0.0° |
| `r_shoulder_fe` | `r_shoulder_fe_link` | `[0.0, 1.0, 0.0]` | -125.0° 至 35.0° | 5.7° |
| `r_elbow_fe` | `r_elbow_fe_link` | `[0.0, 1.0, 0.0]` | -150.0° 至 10.0° | -22.9° |
| `r_wrist_roll` | `r_wrist_roll_link` | `[0.0, 0.0, 1.0]` | -95.0° 至 95.0° | 0.0° |
| `r_wrist_yaw` | `r_wrist_yaw_link` | `[1.0, 0.0, 0.0]` | -40.0° 至 40.0° | 0.0° |
| `r_wrist_pitch` | `r_wrist_pitch_link` | `[1.0, 0.0, 0.0]` | -91.0° 至 43.0° | 0.0° |
| `l_hip_ie` | `l_hip_ie_link` | `[0.0, 0.0, 1.0]` | -32.5° 至 62.5° | 4.6° |
| `l_hip_aa` | `l_hip_aa_link` | `[1.0, 0.0, 0.0]` | -12.5° 至 42.5° | 5.7° |
| `l_hip_fe` | `l_hip_fe_link` | `[0.0, 1.0, 0.0]` | -106.0° 至 27.3° | -27.3° |
| `l_knee_fe` | `l_knee_fe_link` | `[0.0, 1.0, 0.0]` | 0.0° 至 150.0° | 59.2° |
| `l_ankle_ie` | `l_ankle_ie_link` | `[1.0, 0.0, 0.0]` | -37.5° 至 17.5° | -1.7° |
| `l_ankle_pd` | `l_foot_link` | `[0.0, 1.0, 0.0]` | -90.0° 至 25.0° | -33.2° |
| `r_hip_ie` | `r_hip_ie_link` | `[0.0, 0.0, 1.0]` | -62.5° 至 32.5° | -4.6° |
| `r_hip_aa` | `r_hip_aa_link` | `[1.0, 0.0, 0.0]` | -42.5° 至 12.5° | -5.7° |
| `r_hip_fe` | `r_hip_fe_link` | `[0.0, 1.0, 0.0]` | -106.0° 至 27.3° | -27.3° |
| `r_knee_fe` | `r_knee_fe_link` | `[0.0, 1.0, 0.0]` | 0.0° 至 150.0° | 59.2° |
| `r_ankle_ie` | `r_ankle_ie_link` | `[1.0, 0.0, 0.0]` | -17.5° 至 37.5° | 1.7° |
| `r_ankle_pd` | `r_foot_link` | `[0.0, 1.0, 0.0]` | -90.0° 至 25.0° | -33.2° |

完整清单含关节地址、初始 qpos、轴、驱动器 `kp`、`ctrlrange`、`forcerange` 和父 body 路径，见 [`apollo-rig-map.json`](./apollo-rig-map.json)。该文件由 [`analyze_model.py`](./analyze_model.py) 从 XML 重新提取并校验，不需要手工复制每个角度。

## 连杆是怎样运动的

Apollo 这份 MJCF 描述的是**开链串联关节骨架**：每个可动 body 有一个局部转轴，子 body 继承父 body 的位置和姿态。求某个零件的世界姿态时，按“父级世界变换 × 子级固定安装变换 × 该关节绕本地轴的旋转”逐级相乘。转动肩关节时，肘、腕和手会随下游层级一起移动；只转肘关节时，躯干不会跟着动。

源码核对结果：33 个 joint 由 1 个浮动基座和 32 个 `hinge` 旋转关节组成；32 个 actuator 都是 MuJoCo 的 `position` 位置目标控制器。模型没有 `slide` 直线关节、tendon 或 equality 连接约束。因此它定义的是关节如何转、控制器追踪什么角度，不是液压缸、齿轮箱或滚珠丝杆的内部 CAD。39 个 `qpos` 数值中，浮动基座占 7 个（位置加四元数），其余 32 个是关节角；38 个速度自由度中，浮动基座占 6 个，合计 32+6。

| 运动链 | 由近端到远端的转轴 | 运动结果 |
|---|---|---|
| 躯干 | `torso_yaw → torso_roll → torso_pitch` | 骨盆上方的腰部依次可转向、侧倾和前后俯仰。 |
| 颈部 | `neck_yaw → neck_roll → neck_pitch` | 头部在躯干之上转向、侧倾和点头；后两节 body 在层级里存在，但没有独立外观网格。 |
| 每条手臂 | `shoulder_aa → shoulder_ie → shoulder_fe → elbow_fe → wrist_roll → wrist_yaw → wrist_pitch` | 肩部三轴、肘部屈伸、腕部三轴依次传递姿态。手指网格固定挂在腕部总成下，没有手指驱动关节。 |
| 每条腿 | `hip_ie → hip_aa → hip_fe → knee_fe → ankle_ie → ankle_pd` | 髋部三轴、膝屈伸和踝部两轴串联到脚。单独转膝会连带改变脚的位置；踝关节可补偿脚掌角度。 |

关节轴在各自 body 的**局部坐标**里定义，并不是统一的世界坐标方向。转轴名称里的 `aa / ie / fe / pd` 分别表示外展/内收、内旋/外旋、屈曲/伸展、跖屈/背屈。身体上游先转过后，下游关节的世界朝向也随之改变，所以网页动作要沿节点层级算，不能把所有零件直接绕世界 X/Y/Z 旋转。

### 执行器与“液压杆”怎么区分

Apptronik 与 TI 的[公开案例](https://www.ti.com/zh-tw/about-ti/company/case-study/apptronik.html)说 Apollo 使用 Apptronik 自研的**电动直线执行器和旋转执行器**；这说明“有伸缩动作”可以作为电动直线执行器原理来科普，但不等于本地 MJCF 给出了哪一个关节的执行器安装点或内部结构。这里的 `position` 是仿真控制器类型，不能据此认定关节由液压缸驱动，也不能反推出里面一定是丝杆。故后续拆解可以分三层标注：原模型真实连杆/关节网格、源文件未提供的执行器内部 CAD、单独标为“电动执行器原理示意”的教学件。不要把后两者伪装成 Apollo 原厂零件。

如果展示连杆推动关节的动画，现阶段应以关节角为准：从 `stand` keyframe 起步，驱动一个目标关节到合法范围内的角度，再让父子变换自然带动下游部件。例如左肘从 `-22.9°` 缓慢弯到 `-60°`（源范围 `-150°..10°`），前臂和手随肘一起移动；胸腔与双腿保持原姿势。这是由原模型关节树驱动的运动学演示，不是把执行器内部构造还原出来，也不包含 MuJoCo 的力矩、碰撞与平衡求解。

### 动画绑定的实现注意

网页 GLB 在关节节点和同名 visual geom wrapper 之间存在重复名称；加载器会给部分重复名加 `_1` 等后缀。做动作时不能只按 `Object3D.name` 猜节点。应在 GLB 转换器给每个 body 节点写入稳定的 `mjcfBodyPath`（如 `base_link/torso_roll_link/torso_pitch_link/torso_link/l_elbow_fe_link`），再按该路径建立节点索引；否则容易把角度写到外壳 mesh wrapper 上，出现部件转轴错位。

## 机器人坐标与姿势

MJCF 使用 **Z-up**。转换 GLB 时在最外层 root 加了四元数 `[-0.7071068, 0, 0, 0.7071068]`，把模型转到 Three.js 的 **Y-up**。子 body 的局部关节轴仍沿自己的 MJCF body 局部坐标走。动画应围绕 body 节点的本地关节轴旋转，不能用屏幕上下左右猜轴。

XML 中名为 `stand` 的 keyframe 就是现网页显示的起始姿势：腿有弯曲、双脚维持原始姿态，不是直腿军姿，也不是可站稳走路的物理证明。32 个关节初始角和准确范围均在 `apollo-rig-map.json`。

## 真动画怎么接

1. 用关节名查 `joints[].bodyPath`，通过 GLB 中稳定的 `mjcfBodyPath` 元数据定位原 body 节点；不要依赖可能重复的 `Object3D.name`。`positionRangeRad` 是唯一行程限制来源。
2. 保存每个 body 的 canonical 姿态与 canonical 角。每帧将节点姿态重算为 `canonicalQuaternion × axisAngle(axisBodyLocal, targetAngle - canonicalAngle)`；不要逐帧累乘新的 quat，不然误差会累计。
3. 统一用秒为时间单位：`elapsedSeconds` 驱动整段姿势曲线，`deltaSeconds` 只服务时间步；动作完成、暂停或重播要恢复相同初始姿势。手臂挥手可以先做克制、明确的教学演示。
4. 如果制作双足步态，应把步态接触、脚底高度和躯干摆动当成一个整段动作一起审查。没有 MuJoCo dynamics 或其他物理求解器时，把作品标为「预设运动学演示」，不要宣称机器人能靠该姿势真实自平衡。

当前 `viewer.js` 的 `setAnimationLoop` 已接入 [`motion.js`](./motion.js)：通过 `mjcfNodeType: body` 与 `mjcfBodyPath` 精确绑定 32 个关节，归一化起始四元数，逐帧按局部轴和源模型行程写入真实 body 的 quaternion。外壳、连接件和下游肢体随原层级运动。提供挥手、原地走路、起跳落地、转头、双臂前伸、待机六段动作，支持播放、暂停、复位、速度、循环及全部 32 轴手动调整。动作进度条与秒数读数已按需求移除；拆解模式的逐片装甲控制条仍用于结构查看。切入拆解或剖切时暂停动作并显示原始装配姿态；返回整机后仍保持暂停，用户可主动恢复。减少动态效果偏好会关闭自动播放。以上均为运动学展示，没有运行 MuJoCo 动力学。

[`locomotion.js`](./locomotion.js) 按原模型的六轴腿链建立独立正向运动学，并用带阻尼的雅可比逆运动学匹配脚底的位置和朝向。脚底方向沿源 XML 的 sole frame，接触高度由原始 STL 的最低可见顶点校准到地面上方约 2 mm。原地走路每周期 1.8 秒，左右脚交替抬高约 10.5 cm；支撑脚固定，骨盆向支撑侧移动，手臂反向摆动。起跳落地每周期 3.2 秒，包含下蹲、蹬地、双脚腾空、落地缓冲及恢复站立；腾空轨迹按给定重力加速度和 0.48 秒飞行时间编排，脚底最高约 28 cm。这些是预设运动学轨迹，不是动力学求解或 Apollo 真机控制策略。切换动作时混合骨盆和脚底目标后再解腿部角度；复位会精确恢复基座位置和全部关节，避免累积位移。

控件在 [`motion-controls.js`](./motion-controls.js)，控件样式在 [`motion.css`](./motion.css)。`npm test` 检查关节绑定、限位、脚底轨迹与渲染层级的一致性、交替支撑、腾空高度、周期衔接、帧率独立性及基座复位；`npm run test:ui` 检查离线网页、六组动作控件、进度条移除、拆解/剖切、帮助对话框键盘焦点、视角复位、320–1920px 布局及减少动态效果偏好。

## 纯前端页面架构

界面结构独立存放于 [`template.html`](./template.html)，全局设计样式在 [`ui.css`](./ui.css)，不再从上一次生成的 HTML 中提取并叠加覆盖样式。浅灰模型视窗占据桌面主体，右侧白色面板依次提供动作控制、可折叠的手动关节面板和结构标签页；手机页面按模型、控制、结构信息顺序单列显示。动作进度条保持移除。

项目通过 `package.json` 与锁文件声明 Three.js、esbuild 和 Playwright，无需指向开发者本机的工具目录。`npm ci` 安装开发依赖后，`npm run build` 将 JavaScript、CSS 和压缩 GLB 全部嵌入 `dist/index.html`，并同步根目录的两份 HTML。生成页面直接在浏览器运行，不需要后端、数据库、远程 API 或 CDN，也支持 `file://` 离线打开。`npm run preview` 仅提供本地静态预览，部署时直接发布 `dist/` 即可。

## 爆炸图怎么做

默认观察方向为 Three.js 场景坐标的 `[.85, .23, .48]`，以正面略偏侧方的角度看清挥手、头颈和双臂动作；用户仍可自由拖动视角。

### 已核实的可视零件清单

- 当前 GLB 由 44 个原始 STL 资源实例化为 60 个可视网格：核心头颈/躯干 8 件、双臂与双手 40 件、双腿与双脚 12 件。
- 核心 8 件：`pelvis_link`（骨盆基座外壳）、`torso_roll_link`、`torso_pitch_link`（躯干关节连接网格）、`torso_link`（胸腔外壳）、`neck_mount_fix_link`（颈部安装件）、`battery_mount_fix`（电池安装架，不是电芯）、`neck_yaw_link`（颈部关节连接网格）、`afh_2_1_link`（头部视觉外壳）。
- 每条手臂有 7 个肩、肘、腕关节链接网格和 13 个手部网格：腕部转接件、腕壳、掌部、四组食指两节、拇指两节。左右手共享部分 STL 资源，因此可视实例数高于唯一文件数。
- 每条腿有 6 个髋、膝、踝与脚部网格。`neck_roll_link` 与 `neck_pitch_link` 在运动学树中存在，但没有独立视觉网格。
- MJCF 还定义了 32 个位置驱动轴和 IMU/角速度/加速度/磁场等传感器数据；这些定义不等于 CPU、电芯或独立电机 STL。关节处的外观是链接/关节网格，不能把它描述成已拆出的电机内部结构。

### 当前内部爆炸图策略

当前采用有序的逐片装甲释放效果：按头部、胸腔、骨盆、左右肩臂、前臂、大腿和膝部顺序，将 11 个原模型浅色外壳网格向外拉开约 0.34–0.42 m；左右护甲成对向两侧展开，头胸向上/前方、骨盆和膝部向下/外侧，形成分层留白。49 个深色关节、手部和连接网格留在原装配层级。标注分左右两列按拆解序号固定排列，并用正交引线回连零件。每片仅包在独立变换 wrapper 中，不把它的位移传给相邻 body，因此移动一块护甲时，不会牵走同一运动链的下游整肢。点击“拆解”后自动播放约 4 秒，用户也可逐片前进/后退、拖动进度条或暂停；“整机”按钮收回外壳。标签只在对应护甲开始移动时出现，并指向其原网格几何中心。

这是把原模型已有浅色链接网格作为“外壳片”展示的科普视觉编排，不能保证这些颜色/网格正好等于产品真实可拆卸装甲边界。模型没有单独的护甲紧固件或电机内部 CAD；不切割 STL 来伪造齿轮、电机、电芯或 CPU。

## 源文件与生成路径

- 原始结构与驱动：[`apptronik_apollo.xml`](../apollo-mujoco-assets/apptronik_apollo.xml)
- 几何文件：`../apollo-mujoco-assets/assets/` 内 44 份 STL，许可证复制件在同目录的 `LICENSE`。
- 网页加载器与 Three.js 场景：[`viewer.js`](./viewer.js)
- 可复现 GLB 构建：`node .\apollo-lab\prepare-model.mjs`
- 重新从 MJCF 输出、验证清单：`python .\apollo-lab\analyze_model.py`

来源：Google DeepMind [MuJoCo Menagerie · Apptronik Apollo](https://github.com/google-deepmind/mujoco_menagerie/tree/main/apptronik_apollo)。本地研究笔记根据所载 XML、44 份 STL 和生成的 GLB 核实，不将渲染观感当成动力学证据。
