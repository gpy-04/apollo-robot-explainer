import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
import {mountMotionControls} from './motion-controls.js';

const $=id=>document.getElementById(id);
const host=$('modelView');
const canvas=document.createElement('canvas');canvas.id='apolloCanvas';canvas.setAttribute('aria-label','Apollo官方关节模型，可拖动旋转并滚轮缩放；透视模式带电影镜头转入胸腔剖面的动画');canvas.setAttribute('role','img');host.replaceChildren(canvas);
const loading=document.createElement('div');loading.id='modelLoadState';loading.innerHTML='<span></span><b>正在读取 Apollo 原始关节网格</b><small>准备真实零件与运动链</small>';host.append(loading);
const explodeOverlay=document.createElement('div');explodeOverlay.className='explode-overlay';explodeOverlay.setAttribute('aria-hidden','true');explodeOverlay.innerHTML='<svg class="explode-leaders"></svg><div class="explode-label-layer"></div>';host.append(explodeOverlay);
const explodeSvg=explodeOverlay.querySelector('.explode-leaders'),explodeLabelLayer=explodeOverlay.querySelector('.explode-label-layer');const explodeAnnotation=new Map();
const sequencePanel=document.createElement('div');sequencePanel.className='explode-sequence-panel';sequencePanel.innerHTML='<div class="sequence-heading"><span>外壳拆解</span><b id="sequenceStatus" aria-live="off">已拆 0 / 11</b></div><div class="sequence-controls"><button type="button" id="sequencePrev" aria-label="上一片护甲">‹</button><input id="sequenceRange" type="range" min="0" max="11" step="1" value="0" aria-label="逐片拆解护甲"><button type="button" id="sequenceNext" aria-label="下一片护甲">›</button><button type="button" id="sequencePlay">暂停</button></div><div class="sequence-note">外壳依次移开，内部关节保持连接。</div>';host.append(sequencePanel);
const sequenceStatus=sequencePanel.querySelector('#sequenceStatus'),sequenceRange=sequencePanel.querySelector('#sequenceRange'),sequencePlay=sequencePanel.querySelector('#sequencePlay');
const cinematicOverlay=document.createElement('div');cinematicOverlay.className='cutaway-cinematic';cinematicOverlay.setAttribute('aria-hidden','true');cinematicOverlay.innerHTML='<div class="cutaway-letterbox top"></div><div class="cutaway-letterbox bottom"></div><div class="cutaway-title"><span>APOLLO / SECTION 01</span><b>胸腔内部剖切</b></div><div class="cutaway-scan"></div><div class="cutaway-source">ORIGINAL JOINT MESH · SOURCE-ACCURATE</div>';host.append(cinematicOverlay);
const motionControls=mountMotionControls({host,setMode});
window.apolloLab=Object.freeze({getMotionState:()=>motionControls.snapshot()});

const renderer=new THREE.WebGLRenderer({canvas,antialias:true,alpha:false,powerPreference:'high-performance'});
renderer.setPixelRatio(Math.min(devicePixelRatio||1,1.55));renderer.setSize(host.clientWidth,host.clientHeight,false);renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.0;renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;renderer.localClippingEnabled=true;
const scene=new THREE.Scene();scene.background=new THREE.Color('#e9edf3');
const sectionPlane=new THREE.Plane(new THREE.Vector3(-1,0,0),.28);let cameraFlight=null,perspectiveHome=null,cutawayOverlayTimer=0;
const camera=new THREE.PerspectiveCamera(29,host.clientWidth/Math.max(host.clientHeight,1),.025,80);camera.position.set(2.5,2,-5.4);camera.up.set(0,1,0);
const controls=new OrbitControls(camera,canvas);controls.enableDamping=true;controls.dampingFactor=.065;controls.minDistance=1.4;controls.maxDistance=8;controls.minPolarAngle=.28;controls.maxPolarAngle=Math.PI-.18;controls.target.set(0,.98,0);controls.autoRotate=false;controls.autoRotateSpeed=.42;
scene.add(new THREE.HemisphereLight('#ffffff','#8e9ab0',1.08));
const key=new THREE.DirectionalLight('#fff6e8',1.8);key.position.set(-3.5,5.8,-2.6);key.castShadow=true;key.shadow.mapSize.set(1024,1024);key.shadow.camera.near=.2;key.shadow.camera.far=11;key.shadow.normalBias=.026;key.shadow.bias=-.0003;scene.add(key);
const fill=new THREE.DirectionalLight('#d5dcde',.72);fill.position.set(3.2,3.6,3);scene.add(fill);
const rim=new THREE.DirectionalLight('#b7d1d3',.95);rim.position.set(0,3,-4);scene.add(rim);
const floor=new THREE.Mesh(new THREE.CircleGeometry(2.5,80),new THREE.ShadowMaterial({opacity:.14}));floor.rotation.x=-Math.PI/2;floor.position.y=.006;floor.receiveShadow=true;scene.add(floor);
const stageGrid=new THREE.GridHelper(8,32,'#aebbd1','#b9c5d8');stageGrid.position.y=.005;stageGrid.material.transparent=true;stageGrid.material.opacity=.24;scene.add(stageGrid);
let robot=null,rootBasis=null,modelHeight=1.8,elapsed=0,dragging=false,activeTopic='overview',activeMode='model',explodeProgress=0,explodeTarget=0,autoSequence=true;const meshes=[];const raycaster=new THREE.Raycaster();const pointer=new THREE.Vector2();
const explodeSpecs=[
  {id:'head',label:'头部外壳',body:'neck_pitch_link',side:'right',direction:[0,1,.12],distance:.36},
  {id:'chest',label:'胸腔外壳',body:'torso_link',side:'right',direction:[.32,.12,1],distance:.40},
  {id:'pelvis',label:'骨盆外壳',body:'base_link',side:'left',direction:[0,-.9,.42],distance:.34},
  {id:'left-shoulder',label:'左上臂护甲',body:'l_shoulder_fe_link',side:'left',direction:[0,.18,-1],distance:.38},
  {id:'right-shoulder',label:'右上臂护甲',body:'r_shoulder_fe_link',side:'right',direction:[0,.18,1],distance:.38},
  {id:'left-forearm',label:'左前臂外壳',body:'l_wrist_roll_link',side:'left',direction:[0,.08,-1],distance:.38},
  {id:'right-forearm',label:'右前臂外壳',body:'r_wrist_roll_link',side:'right',direction:[0,.08,1],distance:.38},
  {id:'left-thigh',label:'左大腿护甲',body:'l_hip_fe_link',side:'left',direction:[0,-.1,-1],distance:.42},
  {id:'right-thigh',label:'右大腿护甲',body:'r_hip_fe_link',side:'right',direction:[0,-.1,1],distance:.42},
  {id:'left-knee',label:'左膝外壳',body:'l_knee_fe_link',side:'left',direction:[0,-.24,-1],distance:.34},
  {id:'right-knee',label:'右膝外壳',body:'r_knee_fe_link',side:'right',direction:[0,-.24,1],distance:.34}
];
const descriptions={overview:{title:'Apollo 人形机器人',number:'01 / 05',summary:'这是 Apptronik Apollo 开源模型的真实关节网格。拖动模型，从前、后、侧面观察它的身体结构。',label:'全尺寸人形平台 · 官方运动链',facts:[['逐片护甲','原模型的 11 片浅色外壳按顺序移开，头、胸、骨盆、四肢外壳各自对应真实网格。'],['内部保持装配','49 个深色关节/连接网格留在身体上，便于看清外壳与运动结构的相邻关系。'],['模型边界','外壳来自 Apollo 原始网格；内部电机细节不在这份模型中。']],tip:'用下方进度条或左右箭头逐片拆开；按“整机”可复位，拖动模型可绕到不同侧面。'},senses:{title:'传感器',number:'02 / 05',summary:'视觉部件位于头部；躯干还装有感知自身方向与运动的惯性传感器。',label:'VISION · IMU · JOINT FEEDBACK',facts:[['视觉部件','头部模型显示 Apollo 配置的视觉传感器和传感器外壳。'],['惯性测量','躯干内的惯性传感器测量角速度与加速度。'],['关节反馈','控制器可通过关节状态知道部件移动了多少。']],tip:'点击头部或下方“传感器”，在机器人上找它的观察位置。'},brain:{title:'控制系统',number:'03 / 05',summary:'模型记录了位置驱动器如何连接到各个运动关节，演示动作目标怎样分配。',label:'SENSING → CONTROL → JOINTS',facts:[['接收信息','控制系统从视觉、惯性与关节信息了解机器人状态。'],['计算指令','程序把动作转化为各个关节的角度目标。'],['一同运动','不同关节配合，机器人才能伸手、弯膝或保持姿态。']],tip:'选一个关节，观察它属于哪条身体运动链。'},power:{title:'躯干剖切',number:'04 / 05',summary:'镜头切入胸腔剖面，打开原模型的躯干外壳，显示真实存在的电池安装架、颈部安装件与躯干关节网格。',label:'TORSO SECTION · SOURCE MESH',facts:[['电池安装架','battery_mount_fix 是开源模型中的真实支架网格，不包含电芯。'],['颈部连接件','neck_mount_fix_link 与 neck_yaw_link 位于胸腔上方，连接头颈关节链。'],['模型边界','Apollo 源文件没有电芯、CPU 或执行器内部 CAD；剖切以外壳开口和原有关节网格呈现。']],tip:'点击“整机”会拉远镜头；再次点“透视”重播剖切入场。'},joints:{title:'电机与关节',number:'05 / 05',summary:'机器人用电机驱动关节，再靠反馈了解肢体位置。Apollo 开源模型包含 32 组位置驱动器。',label:'ACTUATOR · JOINT · POSITION',facts:[['灵活的双臂','肩、肘与腕部的多轴关节允许手臂改变方向。'],['双腿与平衡','髋、膝和踝部共同支撑身体并调整步态。'],['躯干运动','腰部及头部关节帮助机器人调整方向和姿势。']],tip:'点击肩、肘、髋、膝或脚踝部位，查看对应的运动功能。'}};
descriptions.overview.summary='32 个关节沿原始运动链连接。播放一个动作，或点选模型，看看身体的不同部分如何配合。';
descriptions.overview.tip='选择「原地走路」观察双腿与摆臂配合，也可以展开「手动调关节」自己试试。';
descriptions.joints.tip='在“手动调关节”中选择肩、肘、髋、膝或脚踝，再拖动角度滑块；源模型限位会限制可用行程。';
function topicOfName(name){const n=(name||'').toLowerCase();if(/neck|sensor|camera|imu|head|afh/.test(n))return'senses';if(/l_|r_|shoulder|elbow|wrist|hip|knee|ankle|foot|hand/.test(n))return'joints';if(/torso|pelvis|battery/.test(n))return'power';return'overview';}
function setTopic(id){if(!descriptions[id])return;activeTopic=id;const d=descriptions[id];$('inspectTitle').textContent=d.title;$('inspectSummary').textContent=d.summary;$('tryText').textContent=d.tip;$('factList').innerHTML=d.facts.map(f=>`<div class="fact"><strong>${f[0]}</strong><p>${f[1]}</p></div>`).join('');document.querySelectorAll('.chain-step').forEach(b=>{b.classList.toggle('active',b.dataset.topic===id);b.setAttribute('aria-pressed',String(b.dataset.topic===id));});for(const m of meshes){const selected=id!=='overview'&&topicOfName(m.userData.bodyName)===id;m.material.emissive.set(selected?'#3152b5':'#000000');m.material.emissiveIntensity=selected?.16:0;}const region=meshes.find(m=>topicOfName(m.userData.bodyName)===id);if(id!=='overview'&&region){region.getWorldPosition(focusIndicator.position);focusIndicator.visible=true}else focusIndicator.visible=false;}
const focusIndicator=new THREE.Group();const focusRing=new THREE.Mesh(new THREE.TorusGeometry(.052,.0028,4,40),new THREE.MeshBasicMaterial({color:'#2f5bea',transparent:true,opacity:.83}));focusRing.rotation.x=Math.PI/2;focusIndicator.add(focusRing);const centerMark=new THREE.Mesh(new THREE.SphereGeometry(.012,10,8),new THREE.MeshBasicMaterial({color:'#2f5bea'}));focusIndicator.add(centerMark);scene.add(focusIndicator);focusIndicator.visible=false;
function refreshSequenceUi(){
  const count=explodeSpecs.length,completed=Math.min(count,Math.floor(explodeProgress+1e-3)),activeIndex=Math.min(count-1,Math.floor(explodeProgress));
  const moving=explodeProgress<count&&explodeProgress-activeIndex>.02;
  sequenceStatus.textContent=moving?`正在拆第 ${String(activeIndex+1).padStart(2,'0')} / ${count} 件 · ${explodeSpecs[activeIndex].label}`:completed===count?`已拆完 ${count} 件外壳`:`已拆 ${completed} / ${count} · 下一件：${explodeSpecs[completed]?.label||'完成'}`;
  sequenceRange.value=String(Math.max(0,Math.min(count,Math.round(autoSequence?explodeProgress:explodeTarget))));
  sequencePlay.textContent=autoSequence?'暂停':completed===count?'重播':'逐片播放';
}
function applyVisualMode(mode){
  const cutaway=mode==='xray';sectionPlane.constant=cutaway?.005:.28;
  for(const m of meshes){
    const material=m.material,isCutSurface=cutaway&&(m.userData.bodyName==='torso_link'||m.userData.bodyName==='base_link');
    const ghostShell=cutaway&&!m.userData.dark&&!isCutSurface;
    const revealCore=cutaway&&/(torso_roll_link|torso_pitch_link|battery_mount_fix|neck_mount_fix_link|neck_yaw_link)/.test(m.userData.bodyName||'');
    material.clippingPlanes=isCutSurface?[sectionPlane]:null;
    material.transparent=ghostShell;material.opacity=ghostShell?.14:1;material.depthWrite=!ghostShell;
    material.emissive.set(revealCore?'#174c47':'#000000');material.emissiveIntensity=revealCore?.48:0;material.needsUpdate=true;
  }
}
function startPerspectiveShot(preserveHome=false){
  if(!robot)return;
  clearTimeout(cutawayOverlayTimer);cinematicOverlay.classList.remove('is-settled');cinematicOverlay.classList.add('is-active');
  if(!preserveHome||!perspectiveHome)perspectiveHome={position:camera.position.clone(),target:controls.target.clone(),fov:camera.fov};
  const shell=meshes.find(m=>m.userData.bodyName==='torso_link');const focus=shell? shell.geometry.boundingBox.getCenter(new THREE.Vector3()).applyMatrix4(shell.matrixWorld):new THREE.Vector3(0,1.26,0);
  const startOffset=camera.position.clone().sub(controls.target),spherical=new THREE.Spherical().setFromVector3(startOffset);
  const endSpherical=new THREE.Spherical(Math.max(modelHeight*1.08,1.9),1.38,spherical.theta+.42),endPosition=focus.clone().add(new THREE.Vector3().setFromSpherical(endSpherical));
  sectionPlane.constant=.28;controls.enabled=false;
  const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
  cameraFlight={kind:'in',elapsed:0,duration:reduced?.01:2.65,startPosition:camera.position.clone(),startTarget:controls.target.clone(),startFov:camera.fov,endPosition,endTarget:focus,startSpherical:spherical,endSpherical,startClip:.28,endClip:.005};
}
function startPerspectiveReturn(){
  if(!perspectiveHome){applyVisualMode(activeMode);return;}
  clearTimeout(cutawayOverlayTimer);controls.enabled=false;
  const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
  cameraFlight={kind:'out',elapsed:0,duration:reduced?.01:1.25,startPosition:camera.position.clone(),startTarget:controls.target.clone(),startFov:camera.fov,endPosition:perspectiveHome.position.clone(),endTarget:perspectiveHome.target.clone(),endFov:perspectiveHome.fov,startClip:sectionPlane.constant,endClip:.28};
}
function replayPerspectiveShot(){
  if(!perspectiveHome||cameraFlight)return;
  clearTimeout(cutawayOverlayTimer);controls.enabled=false;
  cameraFlight={kind:'replay-out',elapsed:0,duration:1.15,startPosition:camera.position.clone(),startTarget:controls.target.clone(),startFov:camera.fov,endPosition:perspectiveHome.position.clone(),endTarget:perspectiveHome.target.clone(),endFov:perspectiveHome.fov,startClip:sectionPlane.constant,endClip:.28};
}
function finishCameraFlight(){
  if(!cameraFlight)return;
  const flight=cameraFlight;camera.position.copy(flight.endPosition);controls.target.copy(flight.endTarget);camera.fov=flight.endFov??flight.startFov;camera.updateProjectionMatrix();camera.lookAt(controls.target);sectionPlane.constant=flight.endClip;cameraFlight=null;
  if(flight.kind==='replay-out'){controls.enabled=false;cinematicOverlay.classList.remove('is-settled');startPerspectiveShot(true);return;}
  controls.enabled=true;
  if(flight.kind==='out'){applyVisualMode(activeMode);perspectiveHome=null;cinematicOverlay.classList.remove('is-active','is-settled');}
  else{cinematicOverlay.classList.add('is-settled');cutawayOverlayTimer=setTimeout(()=>cinematicOverlay.classList.remove('is-active','is-settled'),1100);}
}
function animateCameraFlight(dt){
  const f=cameraFlight;if(!f)return;
  f.elapsed+=dt;const t=THREE.MathUtils.clamp(f.elapsed/f.duration,0,1),ease=t*t*(3-2*t);
  const target=f.startTarget.clone().lerp(f.endTarget,ease);controls.target.copy(target);
  if(f.kind==='in'){
    const r=THREE.MathUtils.lerp(f.startSpherical.radius,f.endSpherical.radius,ease),phi=THREE.MathUtils.lerp(f.startSpherical.phi,f.endSpherical.phi,ease),theta=THREE.MathUtils.lerp(f.startSpherical.theta,f.endSpherical.theta,ease);
    camera.position.copy(target).add(new THREE.Vector3().setFromSpherical(new THREE.Spherical(r,phi,theta)));
  }else camera.position.copy(f.startPosition).lerp(f.endPosition,ease).add(new THREE.Vector3(0,Math.sin(Math.PI*t)*.11*modelHeight,0));
  camera.fov=THREE.MathUtils.lerp(f.startFov,f.endFov??f.startFov,ease);camera.updateProjectionMatrix();camera.lookAt(target);sectionPlane.constant=THREE.MathUtils.lerp(f.startClip,f.endClip,ease);
  if(t>=1)finishCameraFlight();
}
function setMode(mode){
  const previousMode=activeMode;if(mode===previousMode){if(mode==='xray'&&!cameraFlight)replayPerspectiveShot();return;}activeMode=mode;
  motionControls.setMode(mode);
  if(mode==='explode'&&(previousMode!=='explode'||explodeProgress>=explodeSpecs.length-.01)){explodeProgress=0;explodeTarget=explodeSpecs.length;autoSequence=true;}
  else if(mode!=='explode'){explodeTarget=0;autoSequence=false;}
  $('viewModeLabel').textContent=mode==='model'?'整机模型':mode==='explode'?'外壳拆解':'躯干剖切';
  $('stageTitle').textContent=mode==='model'?'拖动旋转，点选部件':mode==='explode'?'11 片外壳，逐件展开':'观察原始安装件与关节';
  $('modelCaption').textContent=mode==='explode'?'逐片打开外壳，观察连接关系':mode==='xray'?'拖动视角，观察躯干内部':'拖动旋转 · 滚轮缩放 · 点选部件';
  host.parentElement.classList.toggle('is-sequencing',mode==='explode');
  explodeOverlay.classList.toggle('is-active',mode==='explode');sequencePanel.classList.toggle('is-active',mode==='explode');
  document.querySelectorAll('.stage-actions [data-mode]').forEach(b=>{b.classList.toggle('selected',b.dataset.mode===mode);b.setAttribute('aria-pressed',b.dataset.mode===mode)});
  controls.autoRotate=false;refreshSequenceUi();
  if(!robot)return;
  if(mode==='xray'&&previousMode!=='xray'){setTopic('power');applyVisualMode('xray');startPerspectiveShot();}
  else if(previousMode==='xray'&&mode!=='xray'){startPerspectiveReturn();}
  else applyVisualMode(mode);
}
document.querySelectorAll('.stage-actions [data-mode]').forEach(b=>b.addEventListener('click',()=>setMode(b.dataset.mode)));
sequenceRange.addEventListener('input',()=>{autoSequence=false;explodeTarget=Number(sequenceRange.value);refreshSequenceUi();});
sequencePanel.querySelector('#sequencePrev').addEventListener('click',()=>{autoSequence=false;explodeTarget=Math.max(0,Math.ceil(explodeProgress-1e-3)-1);refreshSequenceUi();});
sequencePanel.querySelector('#sequenceNext').addEventListener('click',()=>{autoSequence=false;explodeTarget=Math.min(explodeSpecs.length,Math.floor(explodeProgress+1e-3)+1);refreshSequenceUi();});
sequencePlay.addEventListener('click',()=>{if(autoSequence){autoSequence=false;explodeTarget=Math.round(explodeProgress);}else{if(explodeProgress>=explodeSpecs.length-.01)explodeProgress=0;explodeTarget=explodeSpecs.length;autoSequence=true;}refreshSequenceUi();});
document.querySelectorAll('.chain-step').forEach(b=>b.addEventListener('click',()=>setTopic(b.dataset.topic)));
document.querySelectorAll('.part-nav').forEach(b=>b.addEventListener('click',()=>setTopic(b.dataset.topic)));
document.getElementById('tourBtn').addEventListener('click',()=>{const ids=['overview','senses','brain','power','joints'];const next=(ids.indexOf(activeTopic)+1)%ids.length;setTopic(ids[next]);document.querySelector('.model-details').open=true;});
const helpDialog=$('helpDialog');
$('helpOpen').addEventListener('click',()=>helpDialog.showModal());
for(const id of ['helpClose','helpDone']) $(id).addEventListener('click',()=>helpDialog.close());
helpDialog.addEventListener('click',event=>{if(event.target!==helpDialog)return;const rect=helpDialog.getBoundingClientRect();if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)helpDialog.close();});
function animateExplode(dt){
  const step=Number.isFinite(dt)?Math.min(Math.max(dt,0),.5):1/60;
  if(autoSequence){explodeProgress=Math.min(explodeTarget,explodeProgress+step*2.7);if(explodeProgress>=explodeTarget-.001){explodeProgress=explodeTarget;autoSequence=false;}}
  else{const response=1-Math.exp(-9*step);explodeProgress+=(explodeTarget-explodeProgress)*response;if(Math.abs(explodeTarget-explodeProgress)<.0005)explodeProgress=explodeTarget;}
  for(const group of rootBasis?.userData.explodeParts||[]){const local=THREE.MathUtils.clamp(explodeProgress-group.userData.order,0,1),eased=local*local*(3-2*local);group.position.copy(group.userData.originalPosition).addScaledVector(group.userData.localDirection,group.userData.distance*eased);}
  refreshSequenceUi();
}
function layoutExplodeAnnotations(){
  const active=activeMode==='explode'&&explodeProgress>.03;
  explodeOverlay.classList.toggle('is-active',active);
  if(!active||!rootBasis)return;
  const width=host.clientWidth,height=host.clientHeight;
  explodeSvg.setAttribute('viewBox',`0 0 ${width} ${height}`);
  const projected=[];
  for(const group of rootBasis.userData.explodeParts||[]){
    const annotation=explodeAnnotation.get(group.userData.id);if(!annotation)continue;
    const panelProgress=THREE.MathUtils.clamp(explodeProgress-group.userData.order,0,1),visible=panelProgress>.025;
    annotation.badge.style.visibility=visible?'visible':'hidden';annotation.badge.style.opacity=visible?'1':'0';
    const world=group.localToWorld(group.userData.anchor.clone());const point=world.project(camera);
    projected.push({annotation,side:group.userData.side,order:group.userData.order,visible,x:(point.x*.5+.5)*width,y:(-.5*point.y+.5)*height,depth:point.z});
  }
  const padTop=61,padBottom=112;
  for(const side of ['left','right']){
    const lane=projected.filter(entry=>entry.side===side).sort((a,b)=>a.order-b.order);
    const badgeHeight=28,maxY=Math.max(padTop,height-padBottom-badgeHeight),rowGap=lane.length>1?(maxY-padTop)/(lane.length-1):0;
    lane.forEach((entry,index)=>{
      const {annotation,x,y,depth,visible}=entry,labelY=padTop+rowGap*index;
      const badgeWidth=width<740?116:142,badgeX=side==='left'?12:Math.max(12,width-badgeWidth-12);
      annotation.badge.style.left=`${badgeX}px`;annotation.badge.style.top=`${labelY}px`;
      const edgeX=side==='left'?badgeX+badgeWidth:badgeX,railX=side==='left'?edgeX+15:edgeX-15,midY=labelY+14;
      annotation.line.setAttribute('points',`${x.toFixed(1)},${y.toFixed(1)} ${railX.toFixed(1)},${y.toFixed(1)} ${railX.toFixed(1)},${midY.toFixed(1)} ${edgeX.toFixed(1)},${midY.toFixed(1)}`);
      annotation.line.setAttribute('opacity',visible&&depth<=1?.86:0);
      annotation.dot.setAttribute('cx',x.toFixed(1));annotation.dot.setAttribute('cy',y.toFixed(1));annotation.dot.setAttribute('opacity',visible&&depth<=1?.95:0);
    });
  }
}
function makeParts(root){
  for(const old of explodeAnnotation.values()){old.badge.remove();old.line.remove();old.dot.remove();}
  explodeAnnotation.clear();const groups=[];
  for(const spec of explodeSpecs){
    const mesh=meshes.find(item=>item.userData.bodyName===spec.body&&!item.userData.dark),visualNode=mesh?.parent,parent=visualNode?.parent;
    if(!mesh||!visualNode||!parent){console.warn('Apollo armor shell missing:',spec.body);continue;}
    const wrapper=new THREE.Group();wrapper.name='Armor release / '+spec.id;
    wrapper.position.copy(visualNode.position);wrapper.quaternion.copy(visualNode.quaternion);wrapper.scale.copy(visualNode.scale);parent.add(wrapper);
    visualNode.position.set(0,0,0);visualNode.quaternion.identity();visualNode.scale.set(1,1,1);wrapper.add(visualNode);
    wrapper.userData.originalPosition=wrapper.position.clone();wrapper.userData.id=spec.id;wrapper.userData.label=spec.label;wrapper.userData.side=spec.side;wrapper.userData.distance=spec.distance;wrapper.userData.order=groups.length;
    mesh.geometry.computeBoundingBox();mesh.updateMatrix();wrapper.userData.anchor=mesh.geometry.boundingBox.getCenter(new THREE.Vector3()).applyMatrix4(mesh.matrix);
    parent.updateWorldMatrix(true,false);const inverse=new THREE.Matrix4().copy(parent.matrixWorld).invert();wrapper.userData.localDirection=new THREE.Vector3(...spec.direction).normalize().transformDirection(inverse);
    groups.push(wrapper);
    const badge=document.createElement('div');badge.className='explode-badge '+spec.side;badge.style.visibility='hidden';badge.style.opacity='0';badge.innerHTML=`<span class="explode-badge-number">${String(groups.length).padStart(2,'0')}</span><span>${spec.label}</span>`;explodeLabelLayer.append(badge);
    const line=document.createElementNS('http://www.w3.org/2000/svg','polyline');line.setAttribute('class','explode-leader');explodeSvg.append(line);
    const dot=document.createElementNS('http://www.w3.org/2000/svg','circle');dot.setAttribute('class','explode-dot');dot.setAttribute('r','3.5');explodeSvg.append(dot);
    explodeAnnotation.set(spec.id,{badge,line,dot});
  }
  if(groups.length!==explodeSpecs.length)console.warn(`Apollo armor sequence has ${groups.length}/${explodeSpecs.length} source shell meshes.`);
  root.userData.explodeParts=groups;
}
async function decode(){const el=$('apollo-meshes');const text=el.textContent.trim();el.remove();const base=atob(text),compressed=new Uint8Array(base.length);for(let i=0;i<base.length;i++)compressed[i]=base.charCodeAt(i);loading.querySelector('small').textContent='读取真实零件 · 按官方运动链装配';const chunks=[];const reader=new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();let received=0;for(;;){const r=await reader.read();if(r.done)break;chunks.push(r.value);received+=r.value.length;}const total=new Uint8Array(received);let off=0;for(const c of chunks){total.set(c,off);off+=c.length;}return total.buffer;}
function labelMesh(mesh){let n=mesh.parent;while(n&&n!==robot){if(n.userData?.mjcfBodyPath){mesh.userData.mjcfBodyPath=n.userData.mjcfBodyPath;mesh.userData.bodyName=n.userData.mjcfBodyPath.split('/').at(-1);return;}n=n.parent;}mesh.userData.bodyName=mesh.name;}
async function boot(){try{
  const pmrem=new THREE.PMREMGenerator(renderer);
  const environment=pmrem.fromScene(new RoomEnvironment(),.05);
  scene.environment=environment.texture;
  const bytes=await decode();
  new GLTFLoader().parse(bytes,'',gltf=>{
    robot=gltf.scene;
    robot.name='Apptronik Apollo · Google DeepMind MuJoCo Menagerie';
    rootBasis=robot.getObjectByName('Apollo · MJCF 原始坐标系（Z-up）')||robot;
    scene.add(robot);
    robot.traverse(o=>{
      if(!o.isMesh)return;
      o.castShadow=true;o.receiveShadow=true;o.frustumCulled=true;labelMesh(o);
      o.userData.baseMaterial=o.material;o.material=o.material.clone();
      o.material.metalness=o.material.metalness??.12;
      o.material.roughness=Math.max(o.material.roughness??.68,.64);
      o.userData.dark=o.material.name.includes('深色');o.material.userData.dark=o.userData.dark;
      meshes.push(o);
    });
    motionControls.bind(robot);
    rootBasis.updateWorldMatrix(true,true);
    const sourceBounds=new THREE.Box3().setFromObject(rootBasis);
    const center=sourceBounds.getCenter(new THREE.Vector3());
    controls.target.copy(center);
    makeParts(rootBasis);
    rootBasis.updateWorldMatrix(true,true);
    const bounds=new THREE.Box3().setFromObject(rootBasis);
    const size=bounds.getSize(new THREE.Vector3());
    modelHeight=Math.max(size.y,size.x,.4);
    size.add(new THREE.Vector3(.36,.34,.30));
    const halfVertical=THREE.MathUtils.degToRad(camera.fov*.5);
    const halfHorizontal=Math.atan(Math.tan(halfVertical)*camera.aspect);
    const distance=Math.max(size.y/(2*Math.tan(halfVertical)*.82),size.x/(2*Math.tan(halfHorizontal)*.72),size.z/(2*Math.tan(halfHorizontal)*.72));
    const direction=new THREE.Vector3(.85,.23,.48).normalize();
    camera.position.copy(center).addScaledVector(direction,distance);
    camera.near=Math.max(.025,distance*.002);camera.far=distance*18;camera.updateProjectionMatrix();controls.saveState();
    environment.dispose();pmrem.dispose();
    loading.classList.add('is-hidden');host.classList.add('is-loaded');setTopic('overview');$('stageTitle').textContent='拖动旋转，点选部件';$('modelCaption').textContent='拖动旋转 · 滚轮缩放 · 点选部件';
  },error=>{motionControls.fail();console.error('Apollo source model could not be loaded.',error);loading.classList.add('is-error');loading.innerHTML='<b>Apollo 三维模型没有加载</b><small>可以刷新页面重试。</small>';});
}catch(error){motionControls.fail();console.error('Apollo source model could not be loaded.',error);loading.classList.add('is-error');loading.innerHTML='<b>Apollo 三维模型没有加载</b><small>可以刷新页面重试。</small>';}}
boot();
function resetView(){
  if(cameraFlight)finishCameraFlight();
  if(activeMode!=='model')setMode('model');
  if(cameraFlight)finishCameraFlight();
  perspectiveHome=null;controls.reset();
}
$('viewReset').addEventListener('click',resetView);
const resize=new ResizeObserver(entries=>{for(const entry of entries){const {width,height}=entry.contentRect;if(width<1||height<1)continue;renderer.setSize(width,height,false);camera.aspect=width/height;camera.updateProjectionMatrix();}});resize.observe(host);
function selectAt(event){if(dragging||!robot)return;const rect=canvas.getBoundingClientRect();pointer.set(((event.clientX-rect.left)/rect.width)*2-1,-((event.clientY-rect.top)/rect.height)*2+1);raycaster.setFromCamera(pointer,camera);const hit=raycaster.intersectObject(robot,true)[0];if(hit){let n=hit.object;while(n&&n!==robot&&!n.isMesh){if(n.userData?.bodyName)break;n=n.parent;}setTopic(topicOfName(n?.userData.bodyName||hit.object.userData.bodyName||n?.name||''));}}
let down=null;canvas.tabIndex=0;canvas.addEventListener('pointerdown',e=>{down=[e.clientX,e.clientY];dragging=false;});canvas.addEventListener('pointermove',e=>{if(down&&Math.hypot(e.clientX-down[0],e.clientY-down[1])>5)dragging=true;});canvas.addEventListener('pointerup',e=>{if(down&&!dragging)selectAt(e);down=null;});canvas.addEventListener('pointercancel',()=>{down=null;});canvas.addEventListener('keydown',e=>{if(e.key==='Escape'){setTopic('overview');setMode('model');motionControls.reset();controls.reset();}});
let previousFrameTime=performance.now();document.addEventListener('visibilitychange',()=>{previousFrameTime=performance.now();});renderer.setAnimationLoop(()=>{const now=performance.now(),rawDt=document.hidden?0:Math.max((now-previousFrameTime)/1000,0),dt=Math.min(rawDt,.1);previousFrameTime=now;elapsed+=dt;motionControls.update(dt);if(cameraFlight)animateCameraFlight(Math.min(rawDt,.35));else controls.update();animateExplode(dt);if(focusIndicator.visible&&robot){const m=meshes.find(x=>topicOfName(x.userData.bodyName)===activeTopic);if(m){m.getWorldPosition(focusIndicator.position);focusRing.rotation.y=elapsed*.22;}}layoutExplodeAnnotations();renderer.render(scene,camera);});

