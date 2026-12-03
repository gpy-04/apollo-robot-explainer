import fs from 'node:fs/promises';
import path from 'node:path';
import {gzipSync} from 'node:zlib';
import * as esbuild from 'esbuild';

const directory = import.meta.dirname;
const root = path.resolve(directory, '..');
const [template, ui, motionCss, archive] = await Promise.all([
  fs.readFile(path.join(directory, 'template.html'), 'utf8'),
  fs.readFile(path.join(directory, 'ui.css'), 'utf8'),
  fs.readFile(path.join(directory, 'motion.css'), 'utf8'),
  fs.readFile(path.join(root, 'apollo-mujoco-assets/apollo-menagerie.glb.gz')),
]);
const bundle = await esbuild.build({
  entryPoints:[path.join(directory, 'viewer.js')], bundle:true, minify:true,
  format:'iife', platform:'browser', target:'es2022', write:false, legalComments:'none',
});
const code = bundle.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const scripts = `<script id="apollo-meshes" type="application/octet-stream">${archive.toString('base64')}</script>\n<script>${code}</script>`;
const html = template.replace('/* APP_STYLES */', ui + '\n' + motionCss).replace('<!-- APP_SCRIPTS -->', () => scripts).replace(/^[ \t]+$/gm, '');
await fs.mkdir(path.join(root, 'dist'), {recursive:true});
await Promise.all([
  fs.writeFile(path.join(root, 'index.html'), html),
  fs.writeFile(path.join(root, 'Apollo机器人探索实验室.html'), html),
  fs.writeFile(path.join(root, 'dist/index.html'), html),
]);
console.log(JSON.stringify({standalone:true,frontendOnly:true,output:'dist/index.html',htmlMegabytes:(Buffer.byteLength(html)/1e6).toFixed(2),gzipMegabytes:(gzipSync(Buffer.from(html)).length/1e6).toFixed(2)}));
