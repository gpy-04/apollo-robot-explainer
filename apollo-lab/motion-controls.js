import {ApolloMotion, JOINTS, MOTIONS} from './motion.js';
import {icon} from './icons.js';

const degrees = radians => radians * 180 / Math.PI;
const labelOf = name => {
  const labels = {torso:'腰部',neck:'头颈',shoulder:'肩',elbow:'肘',wrist:'腕',hip:'髋',knee:'膝',ankle:'踝'};
  const axes = {yaw:'转向',roll:'侧转',pitch:'俯仰',aa:'外展',ie:'内外旋',fe:'屈伸',pd:'跖屈 / 背屈'};
  const parts = name.split('_');
  const side = parts[0] === 'l' ? '左' : parts[0] === 'r' ? '右' : '';
  return side + labels[parts.at(-2)] + ' · ' + axes[parts.at(-1)];
};

export function mountMotionControls({host, setMode}) {
  const panel = document.createElement('section');
  panel.className = 'motion-panel';
  panel.setAttribute('aria-label', '机器人关节动作');
  panel.innerHTML = `
    <div class="section-heading"><h2>动作控制</h2><span>6 组预设</span></div>
    <p class="motion-subtitle">选一个动作，观察关节如何配合。</p>
    <div class="motion-presets">${MOTIONS.map(clip => `<button type="button" data-motion="${clip.id}" disabled aria-pressed="false">${icon(clip.id)}<span>${clip.label}</span></button>`).join('')}</div>
    <div class="motion-playback">
      <button type="button" id="motionPlay" disabled>${icon('play')}<span>播放</span></button>
      <button type="button" id="motionReset" disabled title="恢复初始站姿">复位</button>
      <label class="motion-speed-label"><select id="motionSpeed" aria-label="动作播放速度"><option value="0.5">0.5×</option><option value="1" selected>1×</option><option value="1.5">1.5×</option></select></label>
      <label class="motion-loop-label"><input id="motionLoop" type="checkbox" checked>循环</label>
    </div><span class="motion-status" id="motionStatus" role="status" aria-live="off">正在连接关节</span>`;
  document.getElementById('motionMount').append(panel);

  const manualPanel = document.createElement('details');
  manualPanel.className = 'joint-panel';
  manualPanel.innerHTML = `
    <summary>手动调关节 <span>32 轴</span></summary>
    <div class="joint-panel-body"><label for="jointSelect">选择关节</label>
      <select id="jointSelect" disabled>${[
        ['躯干', /^torso_/], ['头颈', /^neck_/], ['左臂', /^l_(shoulder|elbow|wrist)/],
        ['右臂', /^r_(shoulder|elbow|wrist)/], ['左腿', /^l_(hip|knee|ankle)/], ['右腿', /^r_(hip|knee|ankle)/],
      ].map(([label, pattern]) => `<optgroup label="${label}">${JOINTS.filter(joint => pattern.test(joint.name)).map(joint => `<option value="${joint.name}"${joint.name === 'r_elbow_fe' ? ' selected' : ''}>${labelOf(joint.name)}</option>`).join('')}</optgroup>`).join('')}</select>
      <div class="joint-angle-row"><code id="jointName">r_elbow_fe</code><output id="jointAngle">−22.9°</output></div>
      <input id="jointAngleRange" type="range" min="-150" max="10" step="0.1" aria-label="关节角度（度）" disabled>
      <div class="joint-limits"><span id="jointMin">−150°</span><span>原模型行程</span><span id="jointMax">10°</span></div>
      <p>拖动滑块可定格姿态；点击动作按钮恢复演示。</p>
    </div>`;
  document.getElementById('jointMount').append(manualPanel);

  const find = id => document.getElementById(id);
  const play = find('motionPlay'), reset = find('motionReset');
  const status = find('motionStatus');
  const jointSelect = find('jointSelect'), range = find('jointAngleRange');
  const buttons = [...panel.querySelectorAll('[data-motion]')];
  let motion = null;
  let lastStatus = '';
  let uiElapsed = 0;

  function refresh() {
    if (!motion) return;
    const enabled = motion.enabled;
    panel.classList.toggle('is-suspended', !enabled);
    panel.classList.toggle('is-playing', motion.playing && enabled);
    for (const button of buttons) {
      button.disabled = false;
      button.setAttribute('aria-pressed', String(!motion.manual && button.dataset.motion === motion.clip.id));
    }
    play.disabled = !enabled;
    reset.disabled = !enabled;
    jointSelect.disabled = !enabled;
    range.disabled = !enabled;
    const playLabel = motion.playing ? '暂停' : '播放';
    if (play.querySelector('span').textContent !== playLabel) play.innerHTML = icon(motion.playing ? 'pause' : 'play') + `<span>${playLabel}</span>`;
    play.setAttribute('aria-label', motion.playing ? '暂停关节动作' : '播放关节动作');
    const text = !enabled ? '选择动作即可返回整机' : motion.manual ? '手动姿态 · 已暂停动作' : `${motion.playing ? '播放中' : '已暂停'} · ${motion.phaseLabel || motion.clip.label}`;
    if (text !== lastStatus) {status.textContent = text; lastStatus = text;}
    const index = JOINTS.findIndex(joint => joint.name === jointSelect.value);
    const joint = JOINTS[index];
    find('jointName').textContent = joint.name;
    range.min = String(degrees(joint.positionRangeRad[0]));
    range.max = String(degrees(joint.positionRangeRad[1]));
    range.value = String(degrees(motion.angles[index]));
    find('jointAngle').value = `${degrees(motion.angles[index]).toFixed(1)}°`;
    find('jointMin').textContent = `${degrees(joint.positionRangeRad[0]).toFixed(1)}°`;
    find('jointMax').textContent = `${degrees(joint.positionRangeRad[1]).toFixed(1)}°`;
  }

  for (const button of buttons) button.addEventListener('click', () => {
    if (!motion) return;
    setMode('model');
    motion.play(button.dataset.motion);
    refresh();
  });
  play.addEventListener('click', () => {motion?.toggle(); refresh();});
  reset.addEventListener('click', () => {motion?.reset(); refresh();});
  find('motionSpeed').addEventListener('change', event => {if (motion) motion.speed = Number(event.target.value); refresh();});
  find('motionLoop').addEventListener('change', event => {if (motion) motion.loop = event.target.checked;});
  jointSelect.addEventListener('change', refresh);
  range.addEventListener('input', () => {motion?.setJoint(jointSelect.value, Number(range.value) * Math.PI / 180); refresh();});
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  reducedMotion.addEventListener('change', event => {if (event.matches && motion) motion.playing = false; refresh();});

  return {
    bind(root) {
      motion = new ApolloMotion(root);
      if (!reducedMotion.matches) motion.play('wave');
      refresh();
      return motion;
    },
    setMode(mode) {motion?.setEnabled(mode === 'model'); refresh();},
    update(delta) {motion?.update(delta); uiElapsed+=delta; if(uiElapsed>=.1){uiElapsed=0;refresh();}},
    reset() {motion?.reset(); refresh();},
    fail() {status.textContent = '关节连接失败，请刷新重试';},
    snapshot() {return motion?.snapshot() || null;},
  };
}
