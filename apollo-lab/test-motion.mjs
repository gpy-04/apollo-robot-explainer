import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {gunzipSync} from 'node:zlib';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';

const dependencies = 'C:/Users/shangguan/.codex/skills/teardown/node_modules';
const require = createRequire(import.meta.url);
const {build} = require(path.join(dependencies, 'esbuild'));
const {GLTFLoader} = await import(pathToFileURL(path.join(dependencies, 'three/examples/jsm/loaders/GLTFLoader.js')));
const {Vector3} = await import(pathToFileURL(path.join(dependencies, 'three/build/three.module.js')));
const bundle = await build({entryPoints:[path.join(import.meta.dirname,'motion.js')], bundle:true, platform:'node', format:'esm', write:false, nodePaths:[dependencies]});
const {ApolloMotion, JOINTS, MOTIONS} = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const bytes = gunzipSync(fs.readFileSync(path.join(import.meta.dirname,'../apollo-mujoco-assets/apollo-menagerie.glb.gz')));
const gltf = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset+bytes.byteLength),'');
const motion = new ApolloMotion(gltf.scene);
assert.equal(motion.bindings.length,32);
const canonical = motion.snapshot();
const wrist = motion.bindings.find(binding=>binding.joint.name==='r_wrist_pitch').node;
const foot = motion.bindings.find(binding=>binding.joint.name==='l_ankle_pd').node;
const initialHand = wrist.getWorldPosition(new Vector3());
const initialFoot = foot.getWorldPosition(new Vector3());

motion.play('wave'); motion.seek(2);
assert(wrist.getWorldPosition(new Vector3()).distanceTo(initialHand)>.25,'Wave must move the hand visibly');
assert(foot.getWorldPosition(new Vector3()).distanceTo(initialFoot)<1e-10,'Upper-body motion must preserve the leg chain');
const paused = motion.snapshot(); motion.update(1);
assert.deepEqual(motion.snapshot(),paused,'Pause must freeze state and quaternions');

const gaitMetrics = {};
for (const id of ['walk', 'jump']) {
  motion.reset(); motion.play(id);
  let maxError = 0, maxHeight = 0, maxPelvis = -Infinity, minPelvis = Infinity;
  for (let time=0; time<=motion.clip.duration; time+=.01) {
    motion.seek(time);
    const actual = motion.locomotion.capture(motion.angles, motion.baseOffset);
    for (let i=0; i<2; i++) {
      maxError = Math.max(maxError, actual[i].position.distanceTo(motion.targetFeet[i].position));
      assert(actual[i].quaternion.angleTo(motion.targetFeet[i].quaternion)<1e-5,'The sole must follow its orientation target');
      assert(actual[i].position.z>=.008-1e-5,'The visible sole must stay above the floor');
      maxHeight = Math.max(maxHeight, actual[i].position.z-.008);
      // Validate against the rendered hierarchy, not only the independent IK chain.
      const leg = motion.locomotion.legs[i];
      const scenePoint = leg.chain.at(-1).node.localToWorld(leg.solePoint.clone());
      motion.base.parent.worldToLocal(scenePoint);
      assert(scenePoint.distanceTo(actual[i].position)<1e-5,'IK and source body transforms must agree');
    }
    if(id==='walk') assert(Math.min(...actual.map(foot=>foot.position.z))<.008+1e-5,'Walking always needs a planted support foot');
    maxPelvis = Math.max(maxPelvis,motion.baseOffset.z);
    minPelvis = Math.min(minPelvis,motion.baseOffset.z);
  }
  assert(maxError<1e-5,`${id} sole target error: ${maxError}`);
  assert(maxHeight>(id==='walk'?.1:.27),'The feet must lift visibly');
  if(id==='jump') {assert(minPelvis<-.14,'Jump must crouch');assert(maxPelvis>.28,'Jump must lift the whole body');}
  gaitMetrics[id] = {maxSoleErrorMetres:maxError,maxFootClearanceMetres:maxHeight,minPelvisOffset:minPelvis,maxPelvisOffset:maxPelvis};
  motion.seek(0); const start=motion.snapshot(); motion.seek(motion.clip.duration);
  assert(motion.baseOffset.distanceTo(new Vector3(...start.baseOffset))<1e-10,'Loop root must close');
  motion.snapshot().joints.forEach((joint,i)=>assert(Math.abs(joint.angleRad-start.joints[i].angleRad)<1e-7,'Loop angles must close'));
  motion.seek(id==='walk'?.45:1.43);
  const frozen=motion.snapshot(); motion.update(.3); assert.deepEqual(motion.snapshot(),frozen);
  motion.setEnabled(false); assert.deepEqual(motion.base.position.toArray(),motion.baseCanonical.toArray());
  motion.setEnabled(true); assert.equal(motion.playing,false);
  motion.play('wave'); motion.update(.5);
  assert(motion.baseOffset.length()<1e-10,'Leaving locomotion must restore the base');
  motion.reset(); assert.deepEqual(motion.baseOffset.toArray(),[0,0,0]);
  assert.deepEqual(motion.base.position.toArray(),motion.baseCanonical.toArray());
}

for(const clip of MOTIONS){
  motion.play(clip.id);
  for(let time=0;time<=clip.duration;time+=.04){
    motion.seek(time);
    for(const {angleRad,rangeRad,quaternion} of motion.snapshot().joints){
      assert(Number.isFinite(angleRad));
      assert(angleRad>=rangeRad[0]&&angleRad<=rangeRad[1]);
      assert(Math.abs(Math.hypot(...quaternion)-1)<1e-9,'Joint quaternion must remain normalized');
    }
  }
}

for(const joint of JOINTS){
  motion.setJoint(joint.name,100);
  assert.equal(motion.snapshot().joints.find(item=>item.name===joint.name).angleRad,joint.positionRangeRad[1]);
  motion.setJoint(joint.name,-100);
  assert.equal(motion.snapshot().joints.find(item=>item.name===joint.name).angleRad,joint.positionRangeRad[0]);
}

motion.reset(); motion.play('reach');
for(let frame=0;frame<60;frame++)motion.update(1/30);
const at30fps = motion.snapshot();
motion.reset(); motion.play('reach');
for(let frame=0;frame<240;frame++)motion.update(1/120);
for(let i=0;i<32;i++)assert(Math.abs(motion.angles[i]-at30fps.joints[i].angleRad)<1e-10,'Pose should not depend on frame rate');
for (const id of ['walk','jump']) {
  motion.reset(); motion.play(id);
  for(let frame=0;frame<42;frame++) motion.update(1/30);
  const slow=motion.snapshot();
  motion.reset(); motion.play(id);
  for(let frame=0;frame<168;frame++) motion.update(1/120);
  motion.angles.forEach((angle,i)=>assert(Math.abs(angle-slow.joints[i].angleRad)<1e-7,'Locomotion must be frame-rate independent'));
}

motion.play('wave'); motion.seek(2);
motion.setEnabled(false);
for(let i=0;i<32;i++)assert.deepEqual(motion.snapshot().joints[i].quaternion,canonical.joints[i].quaternion,'Inspection modes need assembled canonical joints');
const suspended = motion.snapshot(); motion.update(3); assert.deepEqual(motion.snapshot(),suspended);
motion.setEnabled(true); assert.equal(motion.playing,false);
motion.loop=false; motion.seek(6.39); motion.toggle(); motion.update(.1);
assert.equal(motion.playing,false); assert.equal(motion.time,6.4);
for(let repetition=0;repetition<100;repetition++){motion.play('wave');motion.seek(2.4);motion.reset();}
assert.deepEqual(motion.snapshot().joints,canonical.joints,'Repeated playback/reset must not accumulate quaternion drift');
console.log(JSON.stringify({passed:true,joints:32,clips:MOTIONS.map(clip=>clip.id),gaitMetrics,checks:['source body bindings','visible hand movement','fixed leg chain','pause','limits across clips','grounded sole IK','alternating support','jump clearance','rendered FK agreement','seamless loops','base restoration','manual clamping','frame-rate independence','inspection interruption','non-loop completion','exact reset']}));
