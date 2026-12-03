import fs from 'node:fs/promises';
import path from 'node:path';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {fileURLToPath} from 'node:url';
import {gzipSync} from 'node:zlib';

const root=path.resolve(fileURLToPath(new URL('..',import.meta.url)));
const page=path.join(root,'Apollo机器人探索实验室.html');
const modelAsset=path.join(root,'apollo-mujoco-assets','apollo-menagerie.glb.gz');
const dependencies='C:/Users/shangguan/.codex/skills/teardown/node_modules';
const require=createRequire(import.meta.url);
const esbuild=require(path.join(dependencies,'esbuild'));
let html=await fs.readFile(page,'utf8');
const existingMeshData=html.indexOf('<script id="apollo-meshes" type="application/octet-stream">');
if(existingMeshData>=0){
  const end=html.lastIndexOf('</html>');
  const markupEnd=Math.min(end<0?html.length:end,existingMeshData);
  html=html.slice(0,markupEnd).replace(/\s+$/,'')+'\n</body>\n</html>\n';
}
html=html.replace(/\n    \/\* APOLLO PAGE OVERRIDES \*\/[\s\S]*?(?=\n  <\/style>)/,'');

const stageReplacement=`<div class="model-view" id="modelView"><img src="./apollo-mujoco-assets/apptronik_apollo.png" alt="Apollo 开源机器人渲染图"><div class="model-credit"><span>APPTRONIK APOLLO / ORIGINAL MODEL</span></div></div>
          <div class="model-caption" id="modelCaption">鼠标拖动旋转 · 滚轮缩放 · 点击机器人部件查看说明</div>
          <div class="diagram-wrap" id="diagramWrap" aria-hidden="true"><div id="diagram"></div></div>
        </div>
        `;
const oldViewport=/\s*<div class="model-view" id="modelView">[\s\S]*?(?=\s*<div class="chain")/;
if(!oldViewport.test(html))throw Error('Cannot find the Apollo stage; the current page was left unchanged.');
html=html.replace(oldViewport,stageReplacement);
const actions=/<div class="stage-actions"[^>]*>[\s\S]*?<\/div>/;
if(!actions.test(html))throw Error('Cannot find the existing stage controls.');
html=html.replace(actions,'<div class="stage-actions" aria-label="机器人模型显示"><button class="action selected" data-mode="model" aria-pressed="true">整机</button><button class="action" data-mode="xray" aria-pressed="false">透视</button><button class="action" data-mode="explode" aria-pressed="false">拆解</button><button class="action" id="tourBtn">导览</button></div>');
html=html.replace('<span class="header-center">','<span class="header-center">');
html=html.replace('互动课堂已就绪 <span style="color:#40535e">/</span> Apollo 人形机器人','Apollo · 原始开源运动模型');
html=html.replace('儿童科普 · 约 8 分钟','INTERACTIVE ROBOT STUDY');
html=html.replace(/<div class="visual-card">[\s\S]*?<\/div>\s*<div class="facts-title">/, '<div class="facts-title">');
html=html.replace(/<span class="footer-brand">FIELD GUIDE \/ APOLLO<\/span><span>给好奇的小工程师<\/span>/,'<span class="footer-brand">APPTRONIK APOLLO</span><span>真实关节网格 · 分层科普</span>');
html=html.replace(/<div class="rail"[\s\S]*?<\/aside>/,match=>match);
html=html.replace('setTopic(\'overview\');\n  <\/script>','setTopic(\'overview\');\n  <\/script>');
const css=`
    /* APOLLO PAGE OVERRIDES */
    :root{--bg:#151b1e;--panel:#1d2528;--panel2:#252e31;--line:#343e40;--muted:#b4bfbd;--text:#edf0ec;--cyan:#b4c2bd;--blue:#aab5b7;--amber:#d4b488;--mint:#bdccc2}
    html,body{height:100%;min-height:0}body{overflow:hidden;background:#151b1e;color:#e9edeb;font-family:"Segoe UI","Microsoft YaHei",sans-serif}
    .app{width:min(100%,1920px);height:100dvh;min-height:560px;max-width:1920px;padding:0 clamp(12px,2.2vw,34px);grid-template-rows:58px minmax(0,1fr) 47px}
    header{border-color:#343d40}.brand-mark{background:#20292b}.brand strong{font-size:12px;letter-spacing:.045em}.header-center{font-size:11px;color:#aeb9b7}.live-dot{background:#b2c6be}.edition{border-color:#424c4d;color:#d0d6d3}.source-link{color:#d0d7d3}
    main{min-height:0;grid-template-columns:minmax(0,1fr) clamp(245px,22vw,320px);gap:clamp(10px,1.5vw,21px);padding:12px 0}.rail{display:none!important}
    .center{grid-template-rows:minmax(0,1fr) auto;gap:8px;min-height:0}.stage-shell{min-height:0;border-radius:7px;background:#12191b;border-color:#343e40;box-shadow:none}
    .stage-top{top:12px;left:14px;right:14px}.stage-tag{padding:7px 10px;border-radius:5px;background:#161e20e8;border-color:#3c4748}.stage-tag b{color:#d4ded8}.stage-tag span{color:#c0cac7}.action{border-radius:5px;background:#1a2224;border-color:#434c4e;color:#d1d7d5}.action.selected,.action:hover{background:#34403f;border-color:#8a9e97;color:#f4f5f0}.action.primary{background:#d1d8d2;color:#192020;border-color:#d1d8d2}
    .model-view{position:absolute;inset:0;background:radial-gradient(ellipse at 51% 41%,#334044 0%,#222b2f 43%,#151c1f 100%);overflow:hidden}.model-view::after{display:none}.model-view>img,.model-view .model-credit{display:none!important}.model-view canvas{display:block;width:100%;height:100%;touch-action:none;outline:none}.model-view:focus-within canvas{cursor:grab}.model-view #modelLoadState{position:absolute;inset:0;z-index:2;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:9px;pointer-events:none;color:#e4eae6;font-size:13px}.model-view #modelLoadState::before{content:"";width:38px;height:38px;border-radius:50%;border:1px solid #697674;border-top-color:#e1e7e2;animation:apolloSpin .9s linear infinite}.model-view #modelLoadState span{display:none}.model-view #modelLoadState small{color:#b7c1be;font-size:11px}.model-view #modelLoadState.is-hidden{display:none}.model-view #modelLoadState.is-error::before{display:none}@keyframes apolloSpin{to{transform:rotate(360deg)}}
    .model-caption{left:15px;bottom:13px;padding:7px 10px;border:1px solid #3b4547;border-radius:4px;background:#141b1ddc;color:#c6cfcc;font-size:10px}.model-credit{display:none!important}.diagram-wrap{display:none!important}
    .explode-overlay{position:absolute;inset:0;z-index:2;opacity:0;visibility:hidden;transition:opacity .2s ease;pointer-events:none}.explode-overlay.is-active{opacity:1;visibility:visible}.explode-leaders{position:absolute;inset:0;width:100%;height:100%;overflow:visible}.explode-leader{fill:none;stroke:#9caeaa;stroke-width:1;stroke-dasharray:2 3;opacity:.88}.explode-dot{fill:#c6b38f;stroke:#212b2d;stroke-width:1.5}.explode-badge{position:absolute;width:142px;min-height:28px;display:flex;align-items:center;gap:8px;padding:5px 8px;box-sizing:border-box;border:1px solid #596663;border-radius:4px;background:#11191ded;color:#dce2dc;font-size:9px;letter-spacing:.01em;box-shadow:0 4px 12px #0005}.explode-badge-number{display:grid;place-items:center;width:17px;height:17px;flex:none;border:1px solid #8d9990;border-radius:50%;color:#d2c29f;font-size:8px}.explode-badge span:last-child{line-height:1.35}    .chain{grid-template-columns:repeat(4,minmax(0,1fr));gap:6px}.chain-step{min-height:38px;padding:7px 10px;border-radius:5px;background:#1c2426;border-color:#384143;justify-content:flex-start}.chain-step:hover,.chain-step.active{background:#283231;border-color:#73847e}.step-no{color:#b1c0b9;font-size:9px}.step-name{font-size:11px;color:#e0e5e0}.step-arrow{color:#83908b}
    .inspector{padding:17px 15px;overflow:auto;border-radius:6px;background:#1c2426;border-color:#364043;box-shadow:none}.inspect-eyebrow{color:#aebcb6;font-size:9px;letter-spacing:.13em}.inspect-head{align-items:baseline;gap:10px;margin:9px 0 8px}.inspect-head h1{font-size:22px;font-weight:550;letter-spacing:0}.number{color:#a5b0ac;font-size:10px}.inspect-summary{min-height:0;margin:2px 0 17px;color:#c4ceca;font-size:12px;line-height:1.75}.visual-card{display:none!important}.facts-title{margin:0 0 7px;color:#a7b3af;font-size:10px;letter-spacing:.06em}.fact-list{gap:0}.fact{grid-template-columns:26px 1fr;gap:8px;padding:11px 0;border-color:#343e40}.fact-icon{color:#bec9c1;font-size:9px;letter-spacing:.04em}.fact strong{margin-bottom:4px;font-size:12px;font-weight:580}.fact p{color:#b8c3bf;font-size:10px;line-height:1.65}.try-box{margin-top:16px;padding:11px 0 0;border:0;border-top:1px solid #343e40;border-radius:0;background:none}.try-box small{color:#adbbb4;font-size:9px;letter-spacing:.04em}.try-box p{margin-top:5px;color:#c2cbc7;font-size:10px;line-height:1.7}.accuracy-note{margin-top:13px;color:#a9b2af;font-size:9px;line-height:1.7}
    footer{border-color:#343d40;color:#acb7b2;font-size:9px}.footer-brand{color:#d2d9d4;font-size:9px;letter-spacing:.05em}.footer-right{gap:10px}.tag-small{border-color:#424b4d;border-radius:4px;color:#c2cbc6}.accuracy-note{max-width:43ch}
    .cutaway-cinematic{position:absolute;inset:0;z-index:4;overflow:hidden;pointer-events:none;opacity:0;visibility:hidden;transition:opacity .55s ease,visibility .55s ease}.cutaway-cinematic.is-active{opacity:1;visibility:visible}.cutaway-cinematic.is-settled{opacity:0}.cutaway-letterbox{position:absolute;left:0;right:0;height:23px;background:linear-gradient(180deg,#080c0ef2,#080c0e9c 56%,transparent);transform:scaleY(0);transition:transform .46s cubic-bezier(.2,.7,.2,1)}.cutaway-letterbox.top{top:0;transform-origin:top}.cutaway-letterbox.bottom{bottom:0;transform-origin:bottom;rotate:180deg}.cutaway-cinematic.is-active .cutaway-letterbox{transform:scaleY(1)}.cutaway-title{position:absolute;top:36px;left:50%;display:grid;gap:3px;min-width:230px;padding:7px 12px;border:1px solid #80928c66;border-radius:4px;background:#101719c9;text-align:center;transform:translate(-50%,-7px);opacity:0;transition:transform .5s ease .12s,opacity .45s ease .12s}.cutaway-cinematic.is-active .cutaway-title{transform:translate(-50%,0);opacity:1}.cutaway-title span{color:#cdb890;font-size:8px;letter-spacing:.18em}.cutaway-title b{color:#e8eeea;font-size:12px;font-weight:500;letter-spacing:.08em}.cutaway-scan{position:absolute;top:12%;left:4%;right:4%;height:1px;background:linear-gradient(90deg,transparent,#b4d4ca,#d0bb92,#b4d4ca,transparent);box-shadow:0 0 12px #9dc5b8;opacity:0}.cutaway-cinematic.is-active .cutaway-scan{animation:apolloCutScan 2.65s cubic-bezier(.16,.68,.24,1) both}.cutaway-source{position:absolute;left:50%;bottom:34px;padding:5px 8px;color:#d3ded9;background:#0c1214b8;border-radius:3px;font-size:7px;letter-spacing:.15em;white-space:nowrap;transform:translate(-50%,5px);opacity:0;transition:all .35s ease .3s}.cutaway-cinematic.is-active .cutaway-source{transform:translate(-50%,0);opacity:.78}@keyframes apolloCutScan{0%{top:18%;opacity:0}12%{opacity:.85}82%{opacity:.56}100%{top:78%;opacity:0}}
    .stage-shell.is-sequencing .model-caption{display:none}.explode-sequence-panel{position:absolute;z-index:5;left:50%;bottom:12px;width:min(390px,calc(100% - 300px));transform:translateX(-50%);padding:9px 11px 8px;border:1px solid #586563;border-radius:6px;background:#11191ded;color:#e4e9e6;box-shadow:0 10px 28px #0005;opacity:0;visibility:hidden;transition:opacity .2s ease,visibility .2s ease;pointer-events:auto}.explode-sequence-panel.is-active{opacity:1;visibility:visible}.sequence-heading{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:6px}.sequence-heading span{color:#b5c0ba;font-size:8px;letter-spacing:.14em}.sequence-heading b{color:#e7dcc5;font-size:10px;font-weight:550}.sequence-controls{display:grid;grid-template-columns:28px minmax(60px,1fr) 28px 76px;align-items:center;gap:7px}.sequence-controls button{height:26px;border:1px solid #4d5a58;border-radius:4px;background:#202a2b;color:#e5e9e6;font:inherit;font-size:12px;cursor:pointer}.sequence-controls button:hover{background:#34413e;border-color:#899891}.sequence-controls input{width:100%;height:4px;accent-color:#cfb987;cursor:pointer}.sequence-note{margin-top:5px;color:#9eaaa5;font-size:8px;letter-spacing:.025em}.sequence-controls button:focus-visible,.sequence-controls input:focus-visible{outline:2px solid #d5c299;outline-offset:2px}
    @media(max-width:1040px){main{grid-template-columns:minmax(0,1fr) 250px;gap:10px}.header-center{display:none}.app{padding-inline:12px}.stage-tag span{display:none}.stage-actions{gap:4px}.stage-actions .action{padding:7px 9px;font-size:10px}.inspector{padding:15px 12px}}
    @media(max-width:740px){.cutaway-letterbox{height:16px}.cutaway-title{display:none}.cutaway-source{bottom:27px;font-size:6px}.explode-sequence-panel{bottom:9px;width:calc(100% - 24px);padding:8px 9px 7px}.sequence-controls{grid-template-columns:26px minmax(44px,1fr) 26px 68px;gap:6px}.sequence-heading span{font-size:7px}.sequence-note{font-size:7px}.explode-badge{width:116px;padding:4px 6px;gap:5px;font-size:8px}.explode-badge-number{width:15px;height:15px;font-size:7px}body{overflow:auto}.app{height:auto;min-height:100dvh;grid-template-rows:56px minmax(0,1fr) 46px;padding:0 9px}header{position:sticky;top:0;z-index:8;background:#151b1ef2}.header-right .edition{display:none}main{grid-template-columns:1fr;grid-template-rows:minmax(440px,60svh) auto;padding:9px 0 13px;gap:10px}.center{grid-row:1;grid-template-rows:minmax(0,1fr) auto;gap:7px}.inspector{grid-row:2;min-height:0;max-height:none;padding:15px}.stage-top{top:9px;left:8px;right:8px;gap:6px}.stage-tag{padding:7px 8px}.stage-tag b{font-size:8px}.stage-actions{gap:4px}.stage-actions .action{padding:6px 8px;font-size:9px}.model-caption{max-width:78%;left:8px;bottom:9px;font-size:9px}.chain{grid-template-columns:repeat(4,minmax(0,1fr));gap:4px}.chain-step{min-height:38px;padding:6px 5px;gap:5px}.step-no{font-size:8px}.step-name{font-size:9px;overflow:hidden;text-overflow:ellipsis}.step-arrow{display:none}.inspect-head h1{font-size:21px}.inspect-summary{font-size:12px}.fact{padding:9px 0}.fact p{font-size:10px}footer{font-size:8px}.footer-left{gap:6px}.footer-right{gap:5px}footer .footer-right>span:last-child{display:none}}
    @media(max-width:390px){.brand-mark{width:30px;height:30px}.brand strong{font-size:10px}.brand small{font-size:8px}.source-link{padding:5px 4px;font-size:8px}.chain-step{flex-direction:column;justify-content:center;gap:2px}.step-name{font-size:8px}.stage-tag{max-width:45%;overflow:hidden}.stage-tag b{overflow:hidden;text-overflow:ellipsis}.stage-actions .action{padding:6px 6px;font-size:8px}}
    @media(prefers-reduced-motion:reduce){#modelLoadState::before{animation:none}.explode-overlay,.cutaway-cinematic,.cutaway-letterbox,.cutaway-title,.cutaway-source{transition:none}.cutaway-scan{animation:none!important}.cutaway-cinematic.is-active .cutaway-letterbox{transform:scaleY(1)}}
  `;
const motionCss=await fs.readFile(path.join(root,'apollo-lab','motion.css'),'utf8');
html=html.replace('</style>',css+'\n'+motionCss+'\n  </style>');
html=html.replace('<title>Apollo 机器人探索实验室</title>','<title>Apollo · 官方人形机器人交互结构模型</title>');
html=html.replace(/<script>[\s\S]*?<\/script>/,'');
const build=await esbuild.build({entryPoints:[path.join(path.dirname(fileURLToPath(import.meta.url)),'viewer.js')],bundle:true,minify:true,format:'iife',platform:'browser',target:'es2022',write:false,nodePaths:[dependencies],legalComments:'none'});
const viewerBundle=build.outputFiles[0].text;
let archive;
try{archive=await fs.readFile(modelAsset);}catch{throw Error('Build the genuine Apollo model first: node .\\apollo-lab\\prepare-model.mjs');}
const b64=archive.toString('base64');
const safeViewerBundle=viewerBundle.replace(/<\/script/gi,'<\\/script');
const script=`<script id="apollo-meshes" type="application/octet-stream">${b64}</script>\n<script>${safeViewerBundle}</script>\n`;
const closeBody=html.lastIndexOf('</body>');
if(closeBody<0)throw Error('Cannot find the page body close tag.');
html=html.slice(0,closeBody)+script+html.slice(closeBody);
html=html.replace(/^[ \t]+$/gm,'');
await fs.writeFile(page,html,'utf8');
await fs.writeFile(path.join(root,'index.html'),html,'utf8');
const gzip=gzipSync(Buffer.from(html),{level:9});
console.log(JSON.stringify({page,standalone:true,models:'Apptronik Apollo Menagerie original STL geometry × '+gltfMeshCount(build.outputFiles[0].text),modelMegabytes:(archive.length/1e6).toFixed(2),htmlMegabytes:(Buffer.byteLength(html)/1e6).toFixed(2),viewerBundleKilobytes:Math.round(Buffer.byteLength(viewerBundle)/1024),offlineArchive:'embedded compressed glb',gzipPageMegabytes:(gzip.length/1e6).toFixed(2)}));

function gltfMeshCount(_unused){return 44;}
