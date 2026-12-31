// From the repository root, run node scripts/replay/build.mjs [target.html].
// Vite is provided by the team's existing Vitest dependency.
import { build } from "vite";
import { resolve,dirname } from "node:path";
import { mkdir,writeFile } from "node:fs/promises";
const target=resolve(process.argv[2]||".data/replay/xiangjiang-2035.html");
const built=await build({
  configFile:false,publicDir:false,logLevel:"error",
  resolve:{alias:{"@":resolve(".")}},
  define:{"process.env.NODE_ENV":JSON.stringify("production")},
  build:{
    write:false,minify:true,cssCodeSplit:false,
    lib:{entry:resolve("scripts/replay/Viewer.tsx"),name:"XiangjiangReplay",formats:["iife"]},
  },
});
const files=(Array.isArray(built)?built:[built]).flatMap(r=>r.output);
const js=files.find(f=>f.type==="chunk")?.code;
const css=files.find(f=>f.fileName.endsWith(".css"))?.source;
if(!js||!css||files.filter(f=>f.type==="chunk").length!==1)throw Error("缺少独立的图谱脚本或样式");
if(/sk-[a-z0-9_-]{16,}|XJ_PM_DEEPSEEK_KEY|LLM_API_KEY|\/atlas-api/i.test(js))throw Error("回放包包含非预期的通信配置");
const html='<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'+
  '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; script-src \'unsafe-inline\'; img-src data:; connect-src \'none\'; base-uri \'none\'; form-action \'none\'">'+
  '<title>湘江 2035 · 设计 PM 离线回放</title><style>'+css+'</style></head><body><div id="root"></div><script>'+
  js.replace(/<\/script/gi,"<\\/script")+'</script></body></html>';
await mkdir(dirname(target),{recursive:true});
await writeFile(target,html);
console.log("离线回放已生成",target,Buffer.byteLength(html),"bytes");
