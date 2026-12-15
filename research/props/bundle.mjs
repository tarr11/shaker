// Pack the prop bench into a folder that can be hosted anywhere: index.html with its script inlined, plus props/*.json.
// usage: node bundle.mjs <out dir>     (run bake.mjs first)
import fs from 'fs';import {build} from 'esbuild';
const root=new URL('../../',import.meta.url).pathname,out=process.argv[2];fs.mkdirSync(out+'/props',{recursive:true});
const r=await build({entryPoints:[root+'src/hit-page.js'],bundle:true,format:'iife',minify:true,write:false,target:'es2022'});
const js=r.outputFiles[0].text.replace(/<\/script/g,'<\\/script');
fs.writeFileSync(out+'/index.html',fs.readFileSync(root+'hit.html','utf8').replace('<script type="module" src="/src/hit-page.js"></script>',()=>`<script>${js}</script>`));
for(const f of fs.readdirSync(root+'public/props'))fs.copyFileSync(root+'public/props/'+f,out+'/props/'+f);
console.log(fs.readdirSync(out+'/props'),fs.statSync(out+'/index.html').size);
