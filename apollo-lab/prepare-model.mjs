import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {gzipSync} from 'node:zlib';

const root=path.resolve(import.meta.dirname,'..');
const assetDir=path.join(root,'apollo-mujoco-assets');
const depDir='C:/Users/shangguan/.codex/skills/teardown/node_modules';
const {STLLoader}=await import(pathToFileURL(path.join(depDir,'three/examples/jsm/loaders/STLLoader.js')));
const {mergeVertices}=await import(pathToFileURL(path.join(depDir,'three/examples/jsm/utils/BufferGeometryUtils.js')));
const source=await fs.readFile(path.join(assetDir,'apptronik_apollo.xml'),'utf8');
// The small source parser retains the MJCF hierarchy and all authored transforms.
const doc={tag:'document',attrs:{},children:[]};let stack=[doc];
for(const m of source.matchAll(/<([^>]+)>/g)){
  const token=m[1].trim();if(token.startsWith('!')||token.startsWith('?'))continue;
  if(token.startsWith('/')){stack.pop();continue;}
  const tag=token.match(/^\S+/)[0].replace(/\/$/,'');
  const attrs=Object.fromEntries([...token.matchAll(/([\w:-]+)="([^"]*)"/g)].map(a=>[a[1],a[2]]));
  const node={tag,attrs,children:[]};stack.at(-1).children.push(node);if(!token.endsWith('/'))stack.push(node);
}
const find=(n,t)=>n.tag===t?n:n.children.map(c=>find(c,t)).find(Boolean);
const mjcf=find(doc,'mujoco'),asset=find(mjcf,'asset'),world=find(mjcf,'worldbody');
const files=asset.children.filter(n=>n.tag==='mesh').map(n=>n.attrs.file);
for(const file of files){const target=path.join(assetDir,'assets',file);const stat=await fs.stat(target).catch(()=>null);if(!stat||stat.size<84)throw Error('Missing Apollo source mesh: '+file);}
const chunks=[],meshes={};let offset=0,triangles=0;
const append=(array)=>{const bytes=Buffer.from(array.buffer,array.byteOffset,array.byteLength);const start=offset;chunks.push(bytes);offset+=bytes.length;const padding=(4-offset%4)%4;if(padding){chunks.push(Buffer.alloc(padding));offset+=padding;}return start;};
for(const file of files){
  const raw=await fs.readFile(path.join(assetDir,'assets',file));
  const stl=new STLLoader().parse(raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.byteLength));
  stl.deleteAttribute('normal');const geometry=mergeVertices(stl,0.000002);geometry.computeVertexNormals();
  const p=geometry.getAttribute('position'),n=geometry.getAttribute('normal');
  const ns=new Int16Array(n.array.length);for(let i=0;i<ns.length;i++)ns[i]=Math.round(n.array[i]*32767);
  const ix=p.count>65535?Uint32Array.from(geometry.index.array):Uint16Array.from(geometry.index.array);
  const name=path.basename(file).replace(/\.stl$/i,'');
  const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
  for(let i=0;i<p.array.length;i+=3)for(let axis=0;axis<3;axis++){min[axis]=Math.min(min[axis],p.array[i+axis]);max[axis]=Math.max(max[axis],p.array[i+axis]);}
  meshes[name]={position:append(p.array),normal:append(ns),index:append(ix),vertices:p.count,indices:ix.length,indexType:ix.BYTES_PER_ELEMENT,min,max};
  triangles+=ix.length/3;stl.dispose();geometry.dispose();
}
const packed=Buffer.concat(chunks),gz=gzipSync(packed,{level:9});
await fs.writeFile(path.join(assetDir,'apollo-meshes.bin.gz'),gz);
await fs.writeFile(path.join(assetDir,'apollo-model.json'),JSON.stringify({source:'google-deepmind/mujoco_menagerie/apptronik_apollo',license:'Apache-2.0',meshes,world:find(mjcf,'worldbody'),actuators:find(mjcf,'actuator').children.length,triangles}));
const vec=(value,fall=0)=>{if(!value)return[fall,fall,fall];const parts=value.trim().split(/\s+/).map(Number);return parts.length===3?parts:[parts[0],parts[0],parts[0]];};
const quat=(value)=>{if(!value)return[0,0,0,1];const [w,x,y,z]=value.trim().split(/\s+/).map(Number);return[x,y,z,w];};
const meshByReference=new Map(),gltfMeshes=[],bufferViews=[],accessors=[],gltfNodes=[];
const meshVariants=new Map();
for(const entry of asset.children.filter(n=>n.tag==='mesh')){
  const key=entry.attrs.name||path.basename(entry.attrs.file).replace(/\.[^.]+$/,'');
  if(meshByReference.has(key))throw Error('Ambiguous MJCF source mesh name '+key);
  const packedMesh=meshes[path.basename(entry.attrs.file).replace(/\.stl$/i,'')];
  const view=(byteOffset,byteLength,target)=>{const index=bufferViews.length;bufferViews.push({buffer:0,byteOffset,byteLength,target});return index;};
  const positionOffset=view(packedMesh.position,packedMesh.vertices*3*4,34962);
  const normalOffset=view(packedMesh.normal,packedMesh.vertices*3*2,34962);
  const indexWidth=packedMesh.indexType;
  const indexOffset=view(packedMesh.index,packedMesh.indices*indexWidth,34963);
  const accessor=(bufferView,componentType,count,type,normalized=false,min=null,max=null)=>{const a={bufferView,componentType,count,type};if(normalized)a.normalized=true;if(min)a.min=min;if(max)a.max=max;accessors.push(a);return accessors.length-1;};
  const posAccessor=accessor(positionOffset,5126,packedMesh.vertices,'VEC3',false,packedMesh.min,packedMesh.max);
  const normalAccessor=accessor(normalOffset,5122,packedMesh.vertices,'VEC3',true);
  const indexAccessor=accessor(indexOffset,indexWidth===4?5125:5123,packedMesh.indices,'SCALAR');
  const material=0;
  gltfMeshes.push({name:key,primitives:[{attributes:{POSITION:posAccessor,NORMAL:normalAccessor},indices:indexAccessor,material} ]});
  const extras={meshMin:packedMesh.min,meshMax:packedMesh.max,meshScale:vec(entry.attrs.scale,1)};
  meshByReference.set(key,{mesh:gltfMeshes.length-1,extras});
}
const materials=[{name:'Apollo · 铝合金外壳',pbrMetallicRoughness:{baseColorFactor:[0.82,0.84,0.86,1],metallicFactor:.34,roughnessFactor:.72},doubleSided:true},{name:'Apollo · 深色关节结构',pbrMetallicRoughness:{baseColorFactor:[.16,.17,.18,1],metallicFactor:.21,roughnessFactor:.8},doubleSided:true}];
function trs(attrs){const out={};if(attrs.pos)out.translation=vec(attrs.pos);if(attrs.quat)out.rotation=quat(attrs.quat);else if(attrs.euler){const [x,y,z]=vec(attrs.euler);const c=Math.cos,s=Math.sin;const cx=c(x/2),sx=s(x/2),cy=c(y/2),sy=s(y/2),cz=c(z/2),sz=s(z/2);out.rotation=[sx*cy*cz-cx*sy*sz,cx*sy*cz+sx*cy*sz,cx*cy*sz-sx*sy*cx,cx*cy*cz+sx*sy*sz];}if(attrs.scale)out.scale=vec(attrs.scale,1);return out;}
const mulQuat=(a,b)=>[a[3]*b[0]+a[0]*b[3]+a[1]*b[2]-a[2]*b[1],a[3]*b[1]-a[0]*b[2]+a[1]*b[3]+a[2]*b[0],a[3]*b[2]+a[0]*b[1]-a[1]*b[0]+a[2]*b[3],a[3]*b[3]-a[0]*b[0]-a[1]*b[1]-a[2]*b[2]];
const normVec=a=>{const length=Math.hypot(...a)||1;return a.map(x=>x/length);};
const stand=find(mjcf,'keyframe')?.children.find(node=>node.tag==='key'&&node.attrs.name==='stand');
const standQpos=(stand?.attrs.qpos||'').trim().split(/\s+/).map(Number);
const jointPose=new Map();let qposCursor=0;
function collectJointPose(body){for(const joint of body.children.filter(n=>n.tag==='joint')){const type=joint.attrs.type||'hinge';const width=type==='free'?7:type==='ball'?4:1;jointPose.set(joint.attrs.name,{type,axis:normVec(vec(joint.attrs.axis||'0 0 1')),values:standQpos.slice(qposCursor,qposCursor+width)});qposCursor+=width;}for(const child of body.children.filter(n=>n.tag==='body'))collectJointPose(child);}
for(const body of world.children.filter(n=>n.tag==='body'))collectJointPose(body);
const freePose=standQpos.length>=7?{translation:standQpos.slice(0,3),rotation:quat(standQpos.slice(3,7).join(' '))}:null;
function pushNode(node){gltfNodes.push(node);return gltfNodes.length-1;}
const rootChildren=[];
let frameIndex=0;
function visualGeomNode(geom,ownerPath){
  if(!geom.attrs.mesh||geom.attrs.group==='3')return null;
  const ref=meshByReference.get(geom.attrs.mesh);
  if(!ref)throw Error('MJCF references unknown mesh '+geom.attrs.mesh);
  const geomNode={name:geom.attrs.name||geom.attrs.mesh,...trs(geom.attrs),children:[],extras:{meshMin:ref.extras.meshMin,meshMax:ref.extras.meshMax,meshScale:ref.extras.meshScale,mjcfBodyPath:ownerPath}};
  const visual=geom.attrs.class==='visual_dark'?1:0;
  const variantKey=ref.mesh+':'+visual;
  let meshVariant=meshVariants.get(variantKey);
  if(meshVariant===undefined){const original=gltfMeshes[ref.mesh];meshVariant=gltfMeshes.length;gltfMeshes.push({...original,name:original.name+(visual?' · 深色关节':' · 浅色外壳'),primitives:original.primitives.map(primitive=>({...primitive,material:visual}))});meshVariants.set(variantKey,meshVariant);}
  const meshNode={name:geom.attrs.mesh+' · mesh',mesh:meshVariant};
  const meshDef=asset.children.find(a=>(a.attrs.name||path.basename(a.attrs.file).replace(/\.[^.]+$/,''))===geom.attrs.mesh);
  meshNode.scale=meshDef?.attrs.scale?vec(meshDef.attrs.scale,1):[1,1,1];
  if(!geom.attrs.pos)delete geomNode.translation;
  if(!geom.attrs.quat&&!geom.attrs.euler)delete geomNode.rotation;
  geomNode.children.push(pushNode(meshNode));
  return pushNode(geomNode);
}
function frameNode(frame,ownerPath){
  const frameName=frame.attrs.name||`MJCF frame ${ownerPath} ${++frameIndex}`;
  const node={name:frameName,...trs(frame.attrs),children:[]};
  for(const child of frame.children){
    if(child.tag==='geom'){const index=visualGeomNode(child,ownerPath);if(index!==null)node.children.push(index);}
    else if(child.tag==='frame')node.children.push(frameNode(child,ownerPath));
    else if(child.tag==='body')node.children.push(bodyNode(child,ownerPath));
  }
  if(node.children.length===0)return null;
  return pushNode(node);
}
function bodyNode(body,parentPath=''){
  const bodyPath=parentPath?`${parentPath}/${body.attrs.name||'body'}`:(body.attrs.name||'body');
  const node={name:body.attrs.name||'body',...trs(body.attrs),children:[],extras:{mjcfNodeType:'body',mjcfBodyPath:bodyPath}};
  if(body.attrs.name==='base_link'&&freePose){node.translation=freePose.translation;node.rotation=freePose.rotation;}
  for(const joint of body.children.filter(n=>n.tag==='joint')){const pose=jointPose.get(joint.attrs.name);if(!pose||pose.type!=='hinge')continue;const angle=pose.values[0]||0;const jointRotation=[pose.axis[0]*Math.sin(angle/2),pose.axis[1]*Math.sin(angle/2),pose.axis[2]*Math.sin(angle/2),Math.cos(angle/2)];node.rotation=mulQuat(node.rotation||[0,0,0,1],jointRotation);}
  for(const child of body.children){
    if(child.tag==='body')node.children.push(bodyNode(child,bodyPath));
    else if(child.tag==='geom'){const index=visualGeomNode(child,bodyPath);if(index!==null)node.children.push(index);}
    else if(child.tag==='frame'){const index=frameNode(child,bodyPath);if(index!==null)node.children.push(index);}
  }
  if(node.children.length===0)delete node.children;
  return pushNode(node);
}
for(const child of world.children){
  if(child.tag==='body')rootChildren.push(bodyNode(child));
  else if(child.tag==='frame'){const index=frameNode(child,'worldbody');if(index!==null)rootChildren.push(index);}
  else if(child.tag==='geom'){const index=visualGeomNode(child,'worldbody');if(index!==null)rootChildren.push(index);}
}
const modelRoot=pushNode({name:'Apollo · MJCF 原始坐标系（Z-up）',rotation:[-.7071068,0,0,.7071068],children:rootChildren});
let glbJson={asset:{version:'2.0',generator:'Apollo Study · Menagerie mesh viewer'},scene:0,scenes:[{nodes:[modelRoot]}],nodes:gltfNodes,meshes:gltfMeshes,materials,bufferViews,accessors,buffers:[{byteLength:packed.length}]};
let jsonBuffer=Buffer.from(JSON.stringify(glbJson));while(jsonBuffer.length%4)jsonBuffer=Buffer.concat([jsonBuffer,Buffer.from(' ')]);
const binaryChunk=Buffer.alloc(8);binaryChunk.writeUInt32LE(packed.length+(4-packed.length%4)%4,0);binaryChunk.writeUInt32LE(0x004E4942,4);
const binaryPadding=(4-packed.length%4)%4;const binaryData=binaryPadding?Buffer.concat([packed,Buffer.alloc(binaryPadding)]):packed;
const binaryHeader=Buffer.alloc(12);binaryHeader.write('glTF',0);binaryHeader.writeUInt32LE(2,4);binaryHeader.writeUInt32LE(12+8+jsonBuffer.length+8+binaryData.length,8);
const jsonHeader=Buffer.alloc(8);jsonHeader.writeUInt32LE(jsonBuffer.length,0);jsonHeader.writeUInt32LE(0x4E4F534A,4);
const glb=Buffer.concat([binaryHeader,jsonHeader,jsonBuffer,binaryChunk,binaryData]);
const glbGz=gzipSync(glb,{level:9});
await fs.writeFile(path.join(assetDir,'apollo-menagerie.glb.gz'),glbGz);
console.log(JSON.stringify({meshes:files.length,triangles,rawMB:(glb.length/1e6).toFixed(2),downloadMB:(glbGz.length/1e6).toFixed(2),trianglesPerJoint:Math.round(triangles/find(mjcf,'actuator').children.length)}));
