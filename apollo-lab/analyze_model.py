from __future__ import annotations

import argparse
import collections
import gzip
import json
import math
import pathlib
import struct
import sys
import xml.etree.ElementTree as ET

ROOT = pathlib.Path(__file__).resolve().parent.parent
ASSET = ROOT / "apollo-mujoco-assets"
XML_PATH = ASSET / "apptronik_apollo.xml"
MODEL_PATH = ASSET / "apollo-model.json"
GLB_PATH = ASSET / "apollo-menagerie.glb.gz"
MAP_PATH = pathlib.Path(__file__).resolve().parent / "apollo-rig-map.json"
GUIDE_PATH = pathlib.Path(__file__).resolve().parent / "APOLLO_MODEL_GUIDE.md"
RAD = 180.0 / math.pi


def numbers(text: str | None, width: int | None = None, fill: float = 0.0) -> list[float]:
    if not text:
        return [] if width is None else [fill] * width
    values = [float(part) for part in text.replace(",", " ").split()]
    if width is not None and len(values) == 1:
        values *= width
    return values


def pretty_deg(value: float | None) -> float | None:
    return None if value is None else round(value * RAD, 3)


def euler_xyz_to_quat_zyx(euler: list[float]) -> list[float]:
    x, y, z = euler
    cx, sx = math.cos(x / 2), math.sin(x / 2)
    cy, sy = math.cos(y / 2), math.sin(y / 2)
    cz, sz = math.cos(z / 2), math.sin(z / 2)
    return [
        sx * cy * cz - cx * sy * sz,
        cx * sy * cz + sx * cy * sz,
        cx * cy * sz - sx * sy * cz,
        cx * cy * cz + sx * sy * sz,
    ]


def mesh_key(path: str) -> str:
    return pathlib.PurePosixPath(path).stem


def verify_glb() -> dict:
    packed = gzip.decompress(GLB_PATH.read_bytes())
    if packed[:4] != b"glTF" or struct.unpack_from("<I", packed, 4)[0] != 2:
        raise ValueError("Converted Apollo asset is not a glTF 2.0 binary file.")
    total = struct.unpack_from("<I", packed, 8)[0]
    json_size, json_type = struct.unpack_from("<II", packed, 12)
    if total != len(packed) or json_type != 0x4E4F534A:
        raise ValueError("Apollo GLB has an invalid length or JSON chunk header.")
    document = json.loads(packed[20:20 + json_size].decode("utf-8").rstrip(" \x00"))
    declared = document.get("buffers", [{}])[0].get("byteLength", -1)
    bin_header_at = 20 + json_size
    binary_size, binary_type = struct.unpack_from("<II", packed, bin_header_at)
    if binary_type != 0x004E4942 or binary_size + bin_header_at + 8 != len(packed):
        raise ValueError("Apollo GLB has an invalid binary chunk.")
    if declared > binary_size:
        raise ValueError("Apollo GLB accessors extend beyond the binary chunk.")
    return {
        "bytes": len(packed),
        "nodes": len(document.get("nodes", [])),
        "meshVariants": len(document.get("meshes", [])),
        "animations": len(document.get("animations", [])),
        "rootNames": [document["nodes"][i].get("name", f"node-{i}") for i in document.get("scenes", [{}])[0].get("nodes", [])],
        "nodeNames": [node.get("name", "") for node in document.get("nodes", [])],
        "meshNodeNames": [node.get("name", "") for node in document.get("nodes", []) if "mesh" in node],
        "frameNodeNames": [node.get("name", "") for node in document.get("nodes", []) if node.get("name", "").startswith("MJCF frame ")],
        "materialNames": [material.get("name", "") for material in document.get("materials", [])],
    }


def build_map() -> dict:
    model = json.loads(MODEL_PATH.read_text(encoding="utf-8-sig"))
    xml = ET.parse(XML_PATH).getroot()
    world = xml.find("worldbody")
    assets = xml.find("asset")
    actuators_element = xml.find("actuator")
    key = xml.find("keyframe/key[@name='stand']")
    if world is None or assets is None or actuators_element is None or key is None:
        raise ValueError("Expected Apollo MJCF world, asset, actuator, and stand-keyframe sections.")

    mesh_files = [entry.get("file", "") for entry in assets.findall("mesh")]
    if len(mesh_files) != 44 or len(set(mesh_files)) != len(mesh_files):
        raise ValueError(f"Expected 44 unique source STL files, got {len(mesh_files)}.")
    missing = [file for file in mesh_files if not (ASSET / "assets" / file).is_file()]
    if missing:
        raise ValueError("Missing source mesh assets: " + ", ".join(missing))

    visual_mesh_names = {mesh_key(file) for file in mesh_files}
    qpos = numbers(key.get("qpos"))
    qpos_cursor = 0
    dof_cursor = 0
    joints: list[dict] = []
    bodies: list[dict] = []

    def walk(body: ET.Element, parent_path: str = "") -> None:
        nonlocal qpos_cursor, dof_cursor
        name = body.get("name", "body")
        body_path = f"{parent_path}/{name}" if parent_path else name
        attrs = body.attrib
        euler = numbers(attrs.get("euler"), 3) if attrs.get("euler") else None
        base_q = numbers(attrs.get("quat"), 4) if attrs.get("quat") else (euler_xyz_to_quat_zyx(euler) if euler else [0.0, 0.0, 0.0, 1.0])
        visual_list = []
        collider_list = []

        def scan_geometry(parent: ET.Element, frame_chain: list[dict] | None = None) -> None:
            chain = frame_chain or []
            for child in list(parent):
                if child.tag == "geom":
                    g = child.attrib
                    mesh = g.get("mesh")
                    common = {
                        "name": g.get("name", mesh or "collider"),
                        "position": numbers(g.get("pos"), 3),
                        "quaternionWXYZ": numbers(g.get("quat"), 4) if g.get("quat") else None,
                        "framePath": [frame["name"] for frame in chain],
                        "frameChain": chain,
                    }
                    if mesh:
                        if mesh not in visual_mesh_names:
                            raise ValueError(f"Visual mesh reference has no source asset: {mesh} ({body_path}).")
                        visual_list.append({
                            **common,
                            "mesh": mesh,
                            "sourceFile": next(file for file in mesh_files if mesh_key(file) == mesh),
                            "materialClass": g.get("class", "inherited"),
                        })
                    else:
                        collider_list.append({
                            **common,
                            "type": g.get("type", "sphere"),
                            "size": numbers(g.get("size")),
                            "class": g.get("class", "inherited"),
                            "group": int(g["group"]) if "group" in g else None,
                        })
                elif child.tag == "frame":
                    frame_attrs = child.attrib
                    frame_euler = numbers(frame_attrs.get("euler"), 3) if frame_attrs.get("euler") else None
                    frame_quat_wxyz = numbers(frame_attrs.get("quat"), 4) if frame_attrs.get("quat") else None
                    frame_chain_next = chain + [{
                        "name": frame_attrs.get("name", "unnamed MJCF frame"),
                        "position": numbers(frame_attrs.get("pos"), 3),
                        "quaternionWXYZ": frame_quat_wxyz,
                        "eulerZYXRad": frame_euler,
                        "rotationQuaternionXYZW": euler_xyz_to_quat_zyx(frame_euler) if frame_euler else ([frame_quat_wxyz[1], frame_quat_wxyz[2], frame_quat_wxyz[3], frame_quat_wxyz[0]] if frame_quat_wxyz else [0.0, 0.0, 0.0, 1.0]),
                    }]
                    scan_geometry(child, frame_chain_next)

        scan_geometry(body)

        body_joint_names: list[str] = []
        for joint in body.findall("joint"):
            j = joint.attrib
            jtype = j.get("type", "hinge")
            qwidth = {"free": 7, "ball": 4}.get(jtype, 1)
            vwidth = {"free": 6, "ball": 3}.get(jtype, 1)
            default_q = qpos[qpos_cursor:qpos_cursor + qwidth]
            if len(default_q) != qwidth:
                raise ValueError(f"The canonical keyframe is short at {j.get('name')}.")
            range_rad = numbers(j.get("range"), 2) if j.get("range") else None
            body_joint_names.append(j["name"])
            joints.append({
                "name": j["name"],
                "type": jtype,
                "body": name,
                "bodyPath": body_path,
                "qposAddress": qpos_cursor,
                "qposWidth": qwidth,
                "dofAddress": dof_cursor,
                "dofWidth": vwidth,
                "axisBodyLocal": numbers(j.get("axis"), 3, 0.0) if j.get("axis") else ([0.0, 0.0, 1.0] if jtype != "free" else None),
                "positionRangeRad": range_rad,
                "positionRangeDeg": [pretty_deg(r) for r in range_rad] if range_rad and qwidth == 1 else None,
                "canonicalPositionRad": default_q[0] if qwidth == 1 else None,
                "canonicalPositionDeg": pretty_deg(default_q[0]) if qwidth == 1 else None,
                "canonicalQpos": default_q if qwidth != 1 else None,
                "limited": j.get("limited", "true") != "false" and range_rad is not None,
                "damping": float(j.get("damping", 0.0)),
                "frictionLoss": float(j.get("frictionloss", 0.0)),
                "armature": float(j.get("armature", 0.0)),
            })
            qpos_cursor += qwidth
            dof_cursor += vwidth

        bodies.append({
            "name": name,
            "path": body_path,
            "parent": parent_path or None,
            "position": numbers(attrs.get("pos"), 3),
            "bodyQuaternionWXYZ": base_q,
            "joints": body_joint_names,
            "visuals": visual_list,
            "colliders": collider_list,
        })
        for child in body.findall("body"):
            walk(child, body_path)

    for top in world.findall("body"):
        walk(top)
    if qpos_cursor != len(qpos):
        raise ValueError(f"Keyframe qpos mismatch: mapped {qpos_cursor}, source contains {len(qpos)}.")

    controls: list[dict] = []
    by_joint: dict[str, dict] = {}
    for actuator in list(actuators_element):
        a = actuator.attrib
        row = {
            "name": a.get("name", ""),
            "type": actuator.tag,
            "joint": a.get("joint", ""),
            "kp": float(a["kp"]) if "kp" in a else None,
            "controlRangeRad": numbers(a.get("ctrlrange"), 2) if a.get("ctrlrange") else None,
            "controlRangeDeg": [pretty_deg(v) for v in numbers(a.get("ctrlrange"), 2)] if a.get("ctrlrange") else None,
            "forceRange": numbers(a.get("forcerange"), 2) if a.get("forcerange") else None,
        }
        controls.append(row)
        if row["joint"] in by_joint:
            raise ValueError(f"Duplicate actuator joint mapping: {row['joint']}.")
        by_joint[row["joint"]] = row
    hinge_rows = [joint for joint in joints if joint["type"] in ("hinge", "slide")]
    if len(hinge_rows) != 32 or len(controls) != 32:
        raise ValueError(f"Expected 32 hinge/slide joints and position actuators, got {len(hinge_rows)}/{len(controls)}.")
    missing_controls = [joint["name"] for joint in hinge_rows if joint["name"] not in by_joint]
    if missing_controls:
        raise ValueError("Position actuators are missing for joints: " + ", ".join(missing_controls))
    for joint in hinge_rows:
        joint["actuator"] = by_joint[joint["name"]]

    mesh_uses = collections.Counter(visual["mesh"] for body in bodies for visual in body["visuals"])
    geom_stats = collections.Counter(geom["type"] for body in bodies for geom in body["colliders"])
    visual_geoms = sum(len(body["visuals"]) for body in bodies)
    colliders = sum(len(body["colliders"]) for body in bodies)
    glb = verify_glb()
    missing_nodes = sorted(joint["body"] for joint in joints if joint["type"] != "free" and joint["body"] not in glb["nodeNames"])
    if missing_nodes:
        raise ValueError("Joint bodies missing from the converted glTF: " + ", ".join(missing_nodes))
    if len(glb["meshNodeNames"]) != visual_geoms:
        raise ValueError(f"MJCF visual meshes are not all present in the converted GLB: {visual_geoms} source instances vs {len(glb['meshNodeNames'])} glTF mesh nodes.")
    if len(glb["frameNodeNames"]) != 8:
        raise ValueError(f"Expected all eight articulated hand-finger frame nodes, got {len(glb['frameNodeNames'])}.")

    groups = {"torso": [], "headNeck": [], "leftArm": [], "rightArm": [], "leftLeg": [], "rightLeg": [], "unclassified": []}
    for joint in hinge_rows:
        name = joint["name"]
        key_name = "torso" if name.startswith("torso_") else "headNeck" if name.startswith("neck_") else "leftArm" if name.startswith(("l_shoulder_", "l_elbow_", "l_wrist_")) else "rightArm" if name.startswith(("r_shoulder_", "r_elbow_", "r_wrist_")) else "leftLeg" if name.startswith(("l_hip_", "l_knee_", "l_ankle_")) else "rightLeg" if name.startswith(("r_hip_", "r_knee_", "r_ankle_")) else "unclassified"
        groups[key_name].append(name)
    if any(len(groups[key]) != wanted for key, wanted in {"torso": 3, "headNeck": 3, "leftArm": 7, "rightArm": 7, "leftLeg": 6, "rightLeg": 6}.items()):
        raise ValueError("The recognized kinematic subsystem counts do not equal the 32 model actuators.")

    return {
        "source": {
            "repository": "google-deepmind/mujoco_menagerie",
            "directory": "apptronik_apollo",
            "mjcf": "apollo-mujoco-assets/apptronik_apollo.xml",
            "displayImage": "apollo-mujoco-assets/apptronik_apollo.png",
            "license": "Apache-2.0",
        },
        "units": {"position": "m", "jointAngle": "rad", "angleDisplay": "deg", "meshScale": "dimensionless"},
        "frames": {
            "source": "MuJoCo model frame is Z-up, right-handed; geom and joint axes are body-local.",
            "viewer": "Three.js scene frame is Y-up.",
            "conversionQuaternionXYZW": [-0.7071068, 0.0, 0.0, 0.7071068],
            "eulerSequence": "ZYX",
        },
        "model": {
            "sourceMeshFiles": len(mesh_files),
            "sourceTriangles": model["triangles"],
            "bodyCount": len(bodies),
            "jointCountIncludingFreeBase": len(joints),
            "positionActuatorCount": len(controls),
            "qposCount": qpos_cursor,
            "dofCount": dof_cursor,
            "visualMeshInstances": visual_geoms,
            "visualFrameNestingCount": len(glb["frameNodeNames"]),
            "collisionGeomCountInMjcf": colliders,
            "collisionGeomTypes": dict(sorted(geom_stats.items())),
            "collisionIncludedInViewerGlb": False,
            "glbBytes": glb["bytes"],
            "glbNodeCount": glb["nodes"],
            "glbMeshVariants": glb["meshVariants"],
            "glbAnimationClipCount": glb["animations"],
            "glbRootNodes": glb["rootNames"],
            "glbMaterials": glb["materialNames"],
        },
        "canonicalKeyframe": {
            "name": key.get("name", ""),
            "basePosition": qpos[:3],
            "baseQuaternionWXYZ": qpos[3:7],
            "qpos": qpos,
            "jointAnglesDegrees": {joint["name"]: joint["canonicalPositionDeg"] for joint in hinge_rows},
        },
        "subsystems": groups,
        "sourceAssets": [{"file": file, "modelName": mesh_key(file), "geomInstances": mesh_uses.get(mesh_key(file), 0)} for file in mesh_files],
        "joints": joints,
        "actuators": controls,
        "bodies": bodies,
        "sensors": [{"type": sensor.tag, **sensor.attrib} for sensor in (list(xml.find("sensor")) if xml.find("sensor") is not None else [])],
        "currentViewer": {
            "file": "apollo-lab/viewer.js",
            "liveJointAnimation": True,
            "rendererLoop": "Updates motion.js joint poses from body-local source axes and ranges, alongside camera, selection, and armor presentation transforms.",
            "currentExplodeGroups": [
                {"id": "head-neck", "root": "neck_yaw_link", "label": "头颈 / 传感总成", "maxDistanceM": 0.27},
                {"id": "torso", "root": "torso_roll_link", "label": "躯干 / 主驱动架", "maxDistanceM": 0.23},
                {"id": "pelvis", "root": "base_link geometry:pelvis_link", "label": "骨盆 / 基座网格", "maxDistanceM": 0.18},
                {"id": "left-arm", "root": "l_shoulder_aa_link", "label": "左肩至手部", "maxDistanceM": 0.30},
                {"id": "right-arm", "root": "r_shoulder_aa_link", "label": "右肩至手部", "maxDistanceM": 0.30},
                {"id": "left-leg", "root": "l_hip_ie_link", "label": "左髋至足部", "maxDistanceM": 0.24},
                {"id": "right-leg", "root": "r_hip_ie_link", "label": "右髋至足部", "maxDistanceM": 0.24},
            ],
            "explodeMotion": "Frame-rate-independent easing over the seven groups; per-group maximum offsets are shown above.",
        },
        "animationImplementationNotes": [
            "Bind joints[].bodyPath to the glTF node with mjcfNodeType=body and matching mjcfBodyPath. Do not bind a same-named visual wrapper.",
            "Store the canonical node quaternion and angle; apply a local axis-angle delta for targetAngle - canonicalAngle. Keep the source body transform and the joint transform in the correct multiplication order.",
            "Clamp target angles to positionRangeRad. Controls are target positions for position actuators, not measured motor telemetry.",
            "The current glTF is a static display asset, not the MuJoCo simulation; a Three.js pose animation is kinematic and does not include balance, torque, contact, or collision solving.",
            "The hand finger meshes are attached under the wrist-pitch assembly and have no separate position actuators in this 32-axis model.",
        ],
        "explosionImplementationNotes": [
            "The authored articulated links make useful subassembly roots: neck_yaw_link, torso_roll_link, l_shoulder_aa_link / r_shoulder_aa_link, l_hip_ie_link / r_hip_ie_link.",
            "pelvis_link and battery_mount_fix are mesh geoms on base_link, not independent MJCF bodies; group them as chassis subcomponents only if the display contract makes that explicit.",
            "battery_mount_fix is a mounting mesh; no actual battery STL is declared in this Apollo asset directory.",
            "No silicon CPU/chip geometry is declared. Do not label an invented mesh as the real onboard computer.",
            "Use a separate explode offset wrapper around each semantic assembly so the animation pose remains in its articulated local node. Restore exact wrapper transforms on reset.",
        ],
    }


def make_guide(rig: dict) -> str:
    model = rig["model"]
    subs = rig["subsystems"]
    rows = []
    for group, label in [("torso", "躯干"), ("headNeck", "颈部"), ("leftArm", "左臂"), ("rightArm", "右臂"), ("leftLeg", "左腿"), ("rightLeg", "右腿")]:
        names = subs[group]
        rows.append(f"| {label} | {len(names)} | `{', '.join(names)}` |")
    joints = []
    for entry in rig["joints"]:
        if entry["type"] == "free":
            continue
        rng = entry["positionRangeDeg"] or [None, None]
        start = entry["canonicalPositionDeg"]
        joints.append(f"| `{entry['name']}` | `{entry['body']}` | `{entry['axisBodyLocal']}` | {rng[0]:.1f}° 至 {rng[1]:.1f}° | {start:.1f}° |")
    collider = "、".join(f"{name}×{count}" for name, count in rig["model"]["collisionGeomTypes"].items())
    explode_groups = "；".join(f"{group['label']} {group['maxDistanceM']:.2f} m" for group in rig["currentViewer"]["currentExplodeGroups"])
    return f'''# Apollo 模型研究笔记

> 更新：2026-12-02。用途：后续做机器人动作、关节点选说明和爆炸图时，直接按原始模型的真实节点名和安全行程工作。

## 结论与模型边界

- 来源是 Google DeepMind 的 MuJoCo Menagerie `apptronik_apollo`。网页使用该模型的 **44 个原始 STL 文件**，渲染图也是原模型网格装配，不是新画的机器人外形。
- 从 MJCF 提取：**36 个 body、33 个关节（其中 1 个 floating base + 32 个转动关节）、32 个位置驱动器**。32 个可动轴按躯干 3、颈部 3、双臂各 7、双腿各 6 分组，合计 `3+3+7+7+6+6=32`。
- 关节角在源文件中以 rad 保存；表中把机械行程和初始姿态转换成度，供网页控件和人工审阅。
- 原始 GLB 约 {model['glbBytes']/1e6:.2f} MB、{model['glbNodeCount']} 个节点、{model['glbMeshVariants']} 个 PBR 网格变体、{model['visualMeshInstances']} 个可视网格实例、{model['sourceTriangles']:,} 个三角面。没有 glTF 动画片段。
- STL 提供的是几何网格，不带原始 PBR 纹理；网页转换器按 MJCF 的深浅结构类别指派了两种展示材质。因此**形状来自 Apollo 原网格，当前金属度、粗糙度和表面着色是网页展示近似**。
- MJCF 中另有 {model['collisionGeomCountInMjcf']} 个碰撞形状（{collider}）。**当前网页 GLB 没有带入这些碰撞形状；页面也没有运行 MuJoCo**。因此后续用 Three.js 动关节时属于运动学演示，不代表重心、落足、扭矩或行走稳定性经过求解。
- 每只手有 4 个原来躲在 `<frame>` 变换里的指尖网格；旧转换器漏掉了它们，现已保留其 MJCF frame 层级，因此完整模型共有 {model['visualMeshInstances']} 个视觉网格实例。手指有独立外观网格，但这份 32 轴模型**没有独立手指驱动器**。可以摆手腕，不能说手指正在被模型驱动。
- `battery_mount_fix` 是电池安装件的网格，**不是电芯**。该 Apollo 模型没有独立 CPU 芯片网格，不应把后加示意件说成原厂模型内部部件。

## 运动链

| 模块 | 驱动轴数 | 原始关节名 |
|---|---:|---|
{chr(10).join(rows)}

下表使用 MJCF 机身局部轴；姿势是 XML `stand` keyframe 的 qpos，不是我按截图估出来的值。

| 关节 | 对应 glTF body 节点 | 局部转轴 | 允许范围 | `stand` 姿势 |
|---|---|---|---|---|
{chr(10).join(joints)}

完整清单含关节地址、初始 qpos、轴、驱动器 `kp`、`ctrlrange`、`forcerange` 和父 body 路径，见 [`apollo-rig-map.json`](./apollo-rig-map.json)。该文件由 [`analyze_model.py`](./analyze_model.py) 从 XML 重新提取并校验，不需要手工复制每个角度。

## 机器人坐标与姿势

MJCF 使用 **Z-up**。转换 GLB 时在最外层 root 加了四元数 `[-0.7071068, 0, 0, 0.7071068]`，把模型转到 Three.js 的 **Y-up**。子 body 的局部关节轴仍沿自己的 MJCF body 局部坐标走。动画应围绕 body 节点的本地关节轴旋转，不能用屏幕上下左右猜轴。

XML 中名为 `stand` 的 keyframe 就是现网页显示的起始姿势：腿有弯曲、双脚维持原始姿态，不是直腿军姿，也不是可站稳走路的物理证明。32 个关节初始角和准确范围均在 `apollo-rig-map.json`。

## 真动画怎么接

1. 用关节名查 `joints[].bodyPath`，通过 `mjcfNodeType: body` 与 `mjcfBodyPath` 定位真正的 body 节点；不要按重复的外观网格名称绑定。`positionRangeRad` 是唯一行程限制来源。
2. 开始播放时缓存该节点的原始 `quaternion`。按目标关节角与 canonical 角的差值，用局部轴角增量与原姿态组合；每帧重置为 `canonicalQuaternion × jointDelta`，不要逐帧不断乘新的 quat，不然误差会累计。
3. 统一用秒为时间单位：`elapsedSeconds` 驱动整段姿势曲线，`deltaSeconds` 只服务时间步；动作完成、暂停或重播要恢复相同初始姿势。手臂挥手可以先做克制、明确的教学演示。
4. 如果制作双足步态，应把步态接触、脚底高度和躯干摆动当成一个整段动作一起审查。没有 MuJoCo dynamics 或其他物理求解器时，把作品标为「预设运动学演示」，不要宣称机器人能靠该姿势真实自平衡。

当前 `viewer.js` 已接入 `motion.js`，用源模型局部轴、限位和 canonical 四元数驱动 32 个 body 关节。提供挥手、转头、双臂前伸与待机，支持暂停、复位、进度、速度、循环及全部 32 轴手动调整；拆解与剖切模式暂停动作并恢复装配姿态。页面仅做运动学演示。

## 爆炸图怎么做

观察角度采用 MJCF 主跟踪相机的转换方向（相机位置 1.69, -2.93, 1.232 经 Z-up→Y-up 后近似映射到观察方向 .46, 0.34, 0.80），所以头颈、胸腔和两侧臂组能同时读清。

### 已经做到的部分

当前预览按真实 body/geom 节点分七组渐进分离：{explode_groups}。分离方向按目标部件相对机身中心求得，再变换到各自父节点局部坐标；节点旁显示对应名称与 leader 线。它是七组宏观模块演示，不是逐螺钉或逐齿轮拆解。

### 扩充时使用的真实边界

- 颈/头：`base_link/torso_roll_link/torso_pitch_link/torso_link/neck_yaw_link` 起的 neck body 链；`afh_2_1_link` 是头部可视网格。
- 躯干：`torso_roll_link → torso_pitch_link → torso_link`；`battery_mount_fix` 与 `pelvis_link` 是直接附在 chassis body 上的网格件。
- 左臂和右臂：分别从 `l_shoulder_aa_link` / `r_shoulder_aa_link` 开始，层级一直包含肘、腕和手部网格。
- 左腿和右腿：分别从 `l_hip_ie_link` / `r_hip_ie_link` 开始，连续包含髋、膝、踝与 `l_foot_link` / `r_foot_link`。

拆分时保持七组真实主组件。**不拆散 STL 网格来伪造新电机内部件**。独立 `Explosion / ...` wrapper 负责爆炸距离，原有 articulated body 继续负责动作姿态。重置时只把 wrapper 恢复到 cached translation/quaternion/scale，避免爆炸偏移和关节转角互相污染。拆开和拼回使用同一个 0→1 进度值反向播放。

所有点选标签必须连到源 `bodyPath`/geom 路径。真实外形可标“原模型网格”；供电/芯片如果后续加作示意件，应显式标“科普示意”，并且不得与原装 STL 混淆。

## 源文件与生成路径

- 原始结构与驱动：[`apptronik_apollo.xml`](../apollo-mujoco-assets/apptronik_apollo.xml)
- 几何文件：`../apollo-mujoco-assets/assets/` 内 44 份 STL，许可证复制件在同目录的 `LICENSE`。
- 网页加载器与 Three.js 场景：[`viewer.js`](./viewer.js)
- 可复现 GLB 构建：`node .\\apollo-lab\\prepare-model.mjs`
- 重新从 MJCF 输出、验证清单：`python .\\apollo-lab\\analyze_model.py`

来源：Google DeepMind [MuJoCo Menagerie · Apptronik Apollo](https://github.com/google-deepmind/mujoco_menagerie/tree/main/apptronik_apollo)。本地研究笔记根据所载 XML、44 份 STL 和生成的 GLB 核实，不将渲染观感当成动力学证据。
'''


def main() -> None:
    parser = argparse.ArgumentParser(description="Rebuild and validate an engineering map of the Apptronik Apollo source model.")
    parser.add_argument("--check", action="store_true", help="validate the model and regenerate the map without modifying the web page")
    args = parser.parse_args()
    rig = build_map()
    MAP_PATH.write_text(json.dumps(rig, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    GUIDE_PATH.write_text(make_guide(rig), encoding="utf-8")
    summary = rig["model"]
    print(json.dumps({
        "mode": "validation" if args.check else "study",
        "guide": str(GUIDE_PATH),
        "map": str(MAP_PATH),
        "sourceSTL": summary["sourceMeshFiles"],
        "triangles": summary["sourceTriangles"],
        "bodies": summary["bodyCount"],
        "jointsIncludingFloatingBase": summary["jointCountIncludingFreeBase"],
        "positionActuators": summary["positionActuatorCount"],
        "qpos": summary["qposCount"],
        "dof": summary["dofCount"],
        "visualMeshInstances": summary["visualMeshInstances"],
        "collisionShapesExcludedFromViewer": summary["collisionGeomCountInMjcf"],
        "glbHasAnimationClips": summary["glbAnimationClipCount"] > 0,
    }, ensure_ascii=False, indent=2))
    print("Apollo MJCF → actuator, pose, body-node, source-mesh and GLB validation passed.")


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print(f"Apollo model validation failed: {error}", file=sys.stderr)
        raise
