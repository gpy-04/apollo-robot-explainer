import * as THREE from 'three';

const clamp = THREE.MathUtils.clamp;
const smooth = t => {t = clamp(t, 0, 1); return t * t * (3 - 2 * t);};
const mix = THREE.MathUtils.lerp;
const hermite = (a, b, va, vb, t, duration) => {
  const u = clamp(t / duration, 0, 1), u2 = u * u, u3 = u2 * u;
  return (2*u3-3*u2+1)*a + (u3-2*u2+u)*duration*va + (-2*u3+3*u2)*b + (u3-u2)*duration*vb;
};
const jointSuffixes = ['hip_ie', 'hip_aa', 'hip_fe', 'knee_fe', 'ankle_ie', 'ankle_pd'];

// Solve (JᵀJ + λ²I) Δq = Jᵀe with pivoting. The six rows combine
// sole translation and orientation; all frames here are MJCF Z-up metres.
function leastSquares(jacobian, error, work, result) {
  for (let i = 0; i < 6; i++) {
    for (let j = 0; j < 6; j++) {
      let value = i === j ? 1e-7 : 0;
      for (let k = 0; k < 6; k++) value += jacobian[k*6+i] * jacobian[k*6+j];
      work[i*7+j] = value;
    }
    work[i*7+6] = 0;
    for (let k = 0; k < 6; k++) work[i*7+6] += jacobian[k*6+i] * error[k];
  }
  for (let i = 0; i < 6; i++) {
    let pivot = i;
    for (let j = i+1; j < 6; j++) if (Math.abs(work[j*7+i]) > Math.abs(work[pivot*7+i])) pivot = j;
    for (let k = i; k < 7; k++) [work[i*7+k], work[pivot*7+k]] = [work[pivot*7+k], work[i*7+k]];
    const divisor = work[i*7+i];
    for (let k = i; k < 7; k++) work[i*7+k] /= divisor;
    for (let j = 0; j < 6; j++) {
      if (j === i) continue;
      const factor = work[j*7+i];
      for (let k = i; k < 7; k++) work[j*7+k] -= factor * work[i*7+k];
    }
  }
  for (let i = 0; i < 6; i++) result[i] = clamp(work[i*7+6], -.22, .22);
}

export class ApolloLocomotion {
  constructor(base, bindings) {
    this.base = base;
    this.origin = base.position.clone();
    this.baseQuaternion = base.quaternion.clone().normalize();
    this.legs = ['l', 'r'].map(side => {
      const sign = side === 'l' ? 1 : -1;
      const chain = jointSuffixes.map(suffix => {
        const index = bindings.findIndex(binding => binding.joint.name === `${side}_${suffix}`);
        const binding = bindings[index];
        return {...binding, index, position:binding.node.position.clone(), worldPosition:new THREE.Vector3(), worldQuaternion:new THREE.Quaternion(), worldAxis:new THREE.Vector3()};
      });
      // Authored collision-sole orientation from apptronik_apollo.xml.
      const soleQuaternion = new THREE.Quaternion(-.0797175*sign, -.132426, -.0326442*sign, .987443).normalize();
      const soleCentre = new THREE.Vector3(.0646931, -.00550529*sign, -.03843);
      // Calibrate the visible STL sole, which extends below the collision box.
      const foot = chain.at(-1).node;
      const inverse = foot.matrixWorld.clone().invert();
      const inverseSole = soleQuaternion.clone().invert();
      const point = new THREE.Vector3();
      let bottom = Infinity;
      foot.traverse(node => {
        if (!node.isMesh) return;
        const transform = inverse.clone().multiply(node.matrixWorld);
        const positions = node.geometry.attributes.position;
        for (let i = 0; i < positions.count; i++) {
          point.fromBufferAttribute(positions, i).applyMatrix4(transform).sub(soleCentre).applyQuaternion(inverseSole);
          bottom = Math.min(bottom, point.z);
        }
      });
      const solePoint = new THREE.Vector3(0, 0, bottom).applyQuaternion(soleQuaternion).add(soleCentre);
      return {side, chain, soleQuaternion, solePoint, position:new THREE.Vector3(), quaternion:new THREE.Quaternion()};
    });
    this.tempPosition = new THREE.Vector3();
    this.tempQuaternion = new THREE.Quaternion();
    this.deltaQuaternion = new THREE.Quaternion();
    this.positionError = new THREE.Vector3();
    this.orientationError = new THREE.Quaternion();
    this.cross = new THREE.Vector3();
    this.jacobian = new Float64Array(36);
    this.error = new Float64Array(6);
    this.work = new Float64Array(42);
    this.step = new Float64Array(6);
    const angles = Float64Array.from(bindings, binding => binding.joint.canonicalPositionRad);
    this.canonicalFeet = this.capture(angles, new THREE.Vector3());
    this.flatFeet = this.canonicalFeet.map(foot => {
      const forward = new THREE.Vector3(1, 0, 0).applyQuaternion(foot.quaternion);
      return {
        position:new THREE.Vector3(foot.position.x, foot.position.y, .008),
        quaternion:new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.atan2(forward.y, forward.x)),
      };
    });
    this.feet = this.flatFeet.map(foot => ({position:foot.position.clone(), quaternion:foot.quaternion.clone()}));
    this.offset = new THREE.Vector3();
    this.label = '';
  }

  forward(leg, angles, offset) {
    this.tempPosition.copy(this.origin).add(offset);
    this.tempQuaternion.copy(this.baseQuaternion);
    for (const bone of leg.chain) {
      bone.worldPosition.copy(bone.position).applyQuaternion(this.tempQuaternion).add(this.tempPosition);
      this.deltaQuaternion.setFromAxisAngle(bone.axis, angles[bone.index] - bone.joint.canonicalPositionRad);
      bone.worldQuaternion.copy(this.tempQuaternion).multiply(bone.canonical).multiply(this.deltaQuaternion).normalize();
      bone.worldAxis.copy(bone.axis).applyQuaternion(bone.worldQuaternion);
      this.tempPosition.copy(bone.worldPosition);
      this.tempQuaternion.copy(bone.worldQuaternion);
    }
    leg.position.copy(leg.solePoint).applyQuaternion(this.tempQuaternion).add(this.tempPosition);
    leg.quaternion.copy(this.tempQuaternion).multiply(leg.soleQuaternion).normalize();
  }

  capture(angles, offset) {
    return this.legs.map(leg => {
      this.forward(leg, angles, offset);
      return {position:leg.position.clone(), quaternion:leg.quaternion.clone()};
    });
  }

  sample(id, time, duration) {
    this.offset.set(0, 0, .028);
    for (let i = 0; i < 2; i++) {
      this.feet[i].position.copy(this.flatFeet[i].position);
      this.feet[i].quaternion.copy(this.flatFeet[i].quaternion);
    }
    if (id === 'walk') {
      const phase = time / duration;
      this.offset.y = -.045 * Math.sin(phase * Math.PI * 2);
      this.offset.z += .006 * (1 - Math.cos(phase * Math.PI * 4));
      this.label = '双脚接地';
      for (let i = 0; i < 2; i++) {
        const u = (phase - (.08 + i * .5)) / .34;
        if (u <= 0 || u >= 1) continue;
        const lift = Math.sin(Math.PI * u) ** 2;
        this.feet[i].position.x += .11 * lift;
        this.feet[i].position.z += .105 * lift;
        this.label = i === 0 ? '右脚支撑 · 左脚迈步' : '左脚支撑 · 右脚迈步';
      }
    } else {
      const t = time, flightDuration = .48, velocity = 9.81 * flightDuration / 2;
      this.label = '准备起跳';
      if (t < .25) return;
      if (t < .95) {
        this.offset.z = mix(.028, -.15, smooth((t-.25)/.7));
        this.label = '下蹲蓄力';
      } else if (t < 1.19) {
        this.offset.z = hermite(-.15, .055, 0, velocity, t-.95, .24);
        this.label = '蹬地起跳';
      } else if (t < 1.67) {
        const flight = t - 1.19;
        const height = .5 * 9.81 * flight * (flightDuration - flight);
        this.offset.z = .055 + height - .045 * Math.sin(Math.PI * flight / flightDuration) ** 2;
        for (const foot of this.feet) foot.position.z += height;
        this.label = '腾空';
      } else if (t < 1.91) {
        this.offset.z = hermite(.055, -.13, -velocity, 0, t-1.67, .24);
        this.label = '落地缓冲';
      } else {
        this.offset.z = mix(-.13, .028, smooth((t-1.91)/.79));
        this.label = t < 2.7 ? '恢复站立' : '站稳';
      }
    }
  }

  solve(angles, offset, feet) {
    for (let side = 0; side < 2; side++) {
      const leg = this.legs[side], target = feet[side];
      for (let iteration = 0; iteration < 36; iteration++) {
        this.forward(leg, angles, offset);
        this.positionError.copy(target.position).sub(leg.position);
        this.orientationError.copy(leg.quaternion).invert().premultiply(target.quaternion).normalize();
        if (this.orientationError.w < 0) this.orientationError.set(-this.orientationError.x, -this.orientationError.y, -this.orientationError.z, -this.orientationError.w);
        const sine = Math.hypot(this.orientationError.x, this.orientationError.y, this.orientationError.z);
        const factor = sine < 1e-9 ? 2 : 2 * Math.atan2(sine, this.orientationError.w) / sine;
        const e = this.error;
        e[0] = this.positionError.x; e[1] = this.positionError.y; e[2] = this.positionError.z;
        e[3] = .3 * factor * this.orientationError.x;
        e[4] = .3 * factor * this.orientationError.y;
        e[5] = .3 * factor * this.orientationError.z;
        if (Math.hypot(...e) < 1e-8) break;
        for (let j = 0; j < 6; j++) {
          const bone = leg.chain[j];
          this.cross.copy(leg.position).sub(bone.worldPosition).crossVectors(bone.worldAxis, this.cross);
          this.jacobian[j] = this.cross.x;
          this.jacobian[6+j] = this.cross.y;
          this.jacobian[12+j] = this.cross.z;
          this.jacobian[18+j] = .3 * bone.worldAxis.x;
          this.jacobian[24+j] = .3 * bone.worldAxis.y;
          this.jacobian[30+j] = .3 * bone.worldAxis.z;
        }
        leastSquares(this.jacobian, e, this.work, this.step);
        for (let j = 0; j < 6; j++) {
          const bone = leg.chain[j];
          angles[bone.index] = clamp(angles[bone.index] + this.step[j], ...bone.joint.positionRangeRad);
        }
      }
    }
  }
}
