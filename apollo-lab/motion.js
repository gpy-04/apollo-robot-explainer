import * as THREE from 'three';
import rig from './apollo-rig-map.json';
import {ApolloLocomotion} from './locomotion.js';

export const JOINTS = rig.joints.filter(joint => joint.type === 'hinge');
export const MOTIONS = [
  {id:'wave', label:'挥手招呼', duration:6.4},
  {id:'walk', label:'原地走路', duration:1.8},
  {id:'jump', label:'起跳落地', duration:3.2},
  {id:'look', label:'转头观察', duration:7},
  {id:'reach', label:'双臂前伸', duration:6.8},
  {id:'idle', label:'站立待机', duration:6},
];

const smooth = value => {
  const t = THREE.MathUtils.clamp(value, 0, 1);
  return t * t * (3 - 2 * t);
};
const envelope = (time, rise, fall, duration) => smooth(time / rise) * smooth((duration - time) / fall);
const indexByName = new Map(JOINTS.map((joint, index) => [joint.name, index]));

// Angles are absolute MJCF radians. The GLB already contains the stand keyframe.
export class ApolloMotion {
  constructor(root) {
    const bodies = new Map();
    root.traverse(node => {
      if (node.userData.mjcfNodeType !== 'body') return;
      const path = node.userData.mjcfBodyPath;
      if (bodies.has(path)) throw Error(`Duplicate Apollo body path: ${path}`);
      bodies.set(path, node);
    });
    this.bindings = JOINTS.map(joint => {
      const node = bodies.get(joint.bodyPath);
      if (!node) throw Error(`Apollo joint body is missing: ${joint.name} (${joint.bodyPath})`);
      return {joint, node, canonical:node.quaternion.clone().normalize(), axis:new THREE.Vector3(...joint.axisBodyLocal).normalize()};
    });
    this.root = root;
    this.base = bodies.get('base_link');
    this.baseCanonical = this.base.position.clone();
    this.baseOffset = new THREE.Vector3();
    this.targetBaseOffset = new THREE.Vector3();
    this.transitionBaseOffset = new THREE.Vector3();
    this.angles = Float64Array.from(JOINTS, joint => joint.canonicalPositionRad);
    this.target = this.angles.slice();
    this.transitionFrom = this.angles.slice();
    this.rotation = new THREE.Quaternion();
    this.clip = MOTIONS[0];
    this.time = 0;
    this.playing = false;
    this.loop = true;
    this.speed = 1;
    this.enabled = true;
    this.manual = false;
    this.transition = 1;
    this.apply();
    this.locomotion = new ApolloLocomotion(this.base, this.bindings);
    this.transitionFeet = this.locomotion.capture(this.angles, this.baseOffset);
    this.blendedFeet = this.transitionFeet.map(foot => ({position:foot.position.clone(), quaternion:foot.quaternion.clone()}));
    this.transitionLowerBody = false;
    this.phaseLabel = '';
  }

  sample(time) {
    for (let i = 0; i < JOINTS.length; i++) this.target[i] = JOINTS[i].canonicalPositionRad;
    const set = (name, angle) => {this.target[indexByName.get(name)] = angle;};
    const phase = time / this.clip.duration * Math.PI * 2;
    this.targetBaseOffset.set(0, 0, 0);
    this.targetFeet = this.locomotion.canonicalFeet;
    this.phaseLabel = '';
    this.hasFootTargets = this.clip.id === 'walk' || this.clip.id === 'jump';
    if (this.hasFootTargets) {
      this.locomotion.sample(this.clip.id, time, this.clip.duration);
      this.targetBaseOffset.copy(this.locomotion.offset);
      this.targetFeet = this.locomotion.feet;
      this.phaseLabel = this.locomotion.label;
      if (this.clip.id === 'walk') {
        const swing = Math.sin(phase);
        set('l_shoulder_fe', .1 + .28 * swing);
        set('r_shoulder_fe', .1 - .28 * swing);
        set('l_elbow_fe', -.43 - .1 * Math.max(0, -swing));
        set('r_elbow_fe', -.43 - .1 * Math.max(0, swing));
        set('torso_yaw', .035 * swing);
        set('torso_roll', .015 * swing);
        set('neck_yaw', -.02 * swing);
      } else {
        let arm = .1;
        if (time < .95) arm = .1 + .4 * smooth((time-.25)/.7);
        else if (time < 1.19) arm = THREE.MathUtils.lerp(.5, -.95, smooth((time-.95)/.24));
        else if (time < 1.67) arm = THREE.MathUtils.lerp(-.95, -.35, smooth((time-1.19)/.48));
        else if (time < 1.91) arm = THREE.MathUtils.lerp(-.35, .25, smooth((time-1.67)/.24));
        else arm = THREE.MathUtils.lerp(.25, .1, smooth((time-1.91)/.79));
        for (const side of ['l', 'r']) {
          set(`${side}_shoulder_fe`, arm);
          set(`${side}_elbow_fe`, -.4 - .22 * smooth((-arm)/.95));
        }
        set('torso_pitch', .09 * smooth((.028-this.targetBaseOffset.z)/.178));
        set('neck_pitch', -.035 * smooth((.028-this.targetBaseOffset.z)/.178));
      }
    } else if (this.clip.id === 'wave') {
      const lift = envelope(time, 1.2, 1.4, this.clip.duration);
      const swing = Math.sin((time - 1.2) * Math.PI * 2 * 1.05) * smooth((time - 1.2) / .55) * lift;
      set('r_shoulder_aa', -.2 - .25 * lift);
      set('r_shoulder_ie', -.35 * lift);
      set('r_shoulder_fe', .1 - 1.05 * lift);
      set('r_elbow_fe', -.4 - 1.8 * lift);
      set('r_wrist_roll', .15 * lift + .35 * swing);
      set('r_wrist_pitch', .08 * lift + .14 * swing);
      set('neck_yaw', -.12 * lift);
      set('neck_roll', -.04 * lift);
    } else if (this.clip.id === 'look') {
      const ease = envelope(time, .8, .8, this.clip.duration);
      set('neck_yaw', .58 * Math.sin(phase) * ease);
      set('neck_pitch', .1 * Math.sin(phase * 2) * ease);
      set('torso_yaw', .1 * Math.sin(phase) * ease);
    } else if (this.clip.id === 'reach') {
      const extend = envelope(time, 1.6, 1.6, this.clip.duration);
      for (const side of ['l', 'r']) {
        set(`${side}_shoulder_fe`, .1 - 1.18 * extend);
        set(`${side}_shoulder_aa`, (side === 'l' ? 1 : -1) * (.2 + .08 * extend));
        set(`${side}_elbow_fe`, -.4 + .19 * extend);
        set(`${side}_wrist_pitch`, -.12 * extend);
      }
      set('neck_pitch', .04 * extend);
    } else {
      const ease = envelope(time, .8, .8, this.clip.duration);
      set('torso_pitch', .014 * Math.sin(phase) * ease);
      set('neck_pitch', .025 * Math.sin(phase) * ease);
      set('l_elbow_fe', -.4 + .025 * Math.sin(phase) * ease);
      set('r_elbow_fe', -.4 - .025 * Math.sin(phase) * ease);
    }
  }

  apply() {
    this.base.position.copy(this.baseCanonical);
    if (this.enabled) this.base.position.add(this.baseOffset);
    for (let i = 0; i < this.bindings.length; i++) {
      const {joint, node, canonical, axis} = this.bindings[i];
      const angle = THREE.MathUtils.clamp(this.angles[i], ...joint.positionRangeRad);
      this.angles[i] = angle;
      const visibleAngle = this.enabled ? angle : joint.canonicalPositionRad;
      this.rotation.setFromAxisAngle(axis, visibleAngle - joint.canonicalPositionRad);
      node.quaternion.copy(canonical).multiply(this.rotation);
    }
    this.root.updateMatrixWorld(true);
  }

  evaluate() {
    if (!this.manual) {
      this.sample(this.time);
      const weight = smooth(this.transition);
      for (let i = 0; i < this.angles.length; i++) {
        this.angles[i] = THREE.MathUtils.lerp(this.transitionFrom[i], this.target[i], weight);
      }
      this.baseOffset.lerpVectors(this.transitionBaseOffset, this.targetBaseOffset, weight);
      if (this.hasFootTargets || (this.transitionLowerBody && weight < 1)) {
        for (let i = 0; i < 2; i++) {
          this.blendedFeet[i].position.lerpVectors(this.transitionFeet[i].position, this.targetFeet[i].position, weight);
          this.blendedFeet[i].quaternion.slerpQuaternions(this.transitionFeet[i].quaternion, this.targetFeet[i].quaternion, weight);
        }
        this.locomotion.solve(this.angles, this.baseOffset, this.blendedFeet);
      }
    }
    this.apply();
  }

  play(id = this.clip.id) {
    const clip = MOTIONS.find(motion => motion.id === id);
    if (!clip) return;
    this.transitionFrom.set(this.angles);
    this.transitionBaseOffset.copy(this.baseOffset);
    this.transitionFeet = this.locomotion.capture(this.angles, this.baseOffset);
    this.transitionLowerBody = this.baseOffset.lengthSq() > 1e-12;
    this.clip = clip;
    this.time = 0;
    this.transition = 0;
    this.manual = false;
    this.playing = true;
    this.evaluate();
  }

  toggle() {
    if (!this.enabled) return;
    if (this.manual || (!this.playing && (this.time === 0 || this.time >= this.clip.duration))) this.play();
    else this.playing = !this.playing;
  }

  reset() {
    this.playing = false;
    this.manual = false;
    this.time = 0;
    this.transition = 1;
    this.baseOffset.set(0, 0, 0);
    this.transitionBaseOffset.set(0, 0, 0);
    this.phaseLabel = '';
    for (let i = 0; i < JOINTS.length; i++) this.angles[i] = JOINTS[i].canonicalPositionRad;
    this.apply();
  }

  setEnabled(enabled) {
    if (enabled === this.enabled) return;
    this.enabled = enabled;
    if (!enabled) this.playing = false;
    this.apply();
  }

  seek(time) {
    if (!Number.isFinite(time)) return;
    this.time = THREE.MathUtils.clamp(time, 0, this.clip.duration);
    this.playing = false;
    this.manual = false;
    this.transition = 1;
    this.evaluate();
  }

  setJoint(name, radians) {
    const index = indexByName.get(name);
    if (index === undefined || !Number.isFinite(radians) || !this.enabled) return;
    this.playing = false;
    this.manual = true;
    this.angles[index] = THREE.MathUtils.clamp(radians, ...JOINTS[index].positionRangeRad);
    this.apply();
  }

  update(delta) {
    if (!this.enabled || !this.playing || !Number.isFinite(delta) || delta <= 0) return;
    this.time += delta * this.speed;
    this.transition = Math.min(1, this.transition + delta / .45);
    if (this.time >= this.clip.duration) {
      if (this.loop) this.time %= this.clip.duration;
      else {this.time = this.clip.duration; this.playing = false;}
    }
    this.evaluate();
  }

  snapshot() {
    return {
      clip:this.clip.id, time:this.time, duration:this.clip.duration, playing:this.playing,
      loop:this.loop, speed:this.speed, manual:this.manual, enabled:this.enabled,
      phase:this.manual ? '手动姿态' : this.phaseLabel,
      baseOffset:this.baseOffset.toArray(),
      feet:this.locomotion.capture(this.enabled ? this.angles : Float64Array.from(JOINTS, joint => joint.canonicalPositionRad), this.enabled ? this.baseOffset : new THREE.Vector3()).map((foot, index) => ({side:index === 0 ? 'l' : 'r', position:foot.position.toArray(), quaternion:foot.quaternion.toArray()})),
      joints:this.bindings.map(({joint, node}, index) => ({
        name:joint.name, bodyPath:joint.bodyPath, angleRad:this.angles[index],
        rangeRad:[...joint.positionRangeRad], quaternion:node.quaternion.toArray(),
      })),
    };
  }
}
