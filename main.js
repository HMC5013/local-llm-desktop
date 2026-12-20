const { app, BrowserWindow, dialog } = require('electron');
const { spawn, execFile } = require('child_process');
const fs = require('fs'); const path = require('path'); const http = require('http'); const os = require('os');
const DIR = 'D:\\local-llm';
let server=null, win=null, lastTokens=0, lastTime=Date.now(), tokPerSec=0, cacheHit='--';
function get(p){return new Promise(r=>{http.get('http://127.0.0.1:8080'+p,res=>{let d='';res.on('data',c=>d+=c);res.on('end',()=>r(d));}).on('error',()=>r(''));});}
function waitReady(cb,n=0){get('/health').then(d=>{if(d.includes('ok'))cb();else if(n<180)setTimeout(()=>waitReady(cb,n+1),1000);});}
async function stats(){
  const ram=(1-os.freemem()/os.totalmem())*100;
  let gpu='--',vram='--';
  await new Promise(r=>execFile('nvidia-smi',['--query-gpu=utilization.gpu,memory.used,memory.total','--format=csv,noheader,nounits'],{windowsHide:true},(e,o)=>{if(!e&&o){const[a,b,c]=o.trim().split(',').map(s=>s.trim());gpu=a+'%';vram=(b/1024).toFixed(1)+'/'+(c/1024).toFixed(1)+'GB';}r();}));
  const m=await get('/metrics');
  const tot=(m.match(/llamacpp:tokens_predicted_total\s+([\d.]+)/)||[])[1];
  if(tot){const now=Date.now();const dt=(now-lastTime)/1000;if(dt>0&&lastTokens)tokPerSec=((+tot-lastTokens)/dt).toFixed(1);lastTokens=+tot;lastTime=now;}
  const cp=(m.match(/llamacpp:prompt_tokens_cached_total\s+([\d.]+)/)||[])[1];
  const pp=(m.match(/llamacpp:prompt_tokens_total\s+([\d.]+)/)||[])[1];
  if(cp&&pp&&+pp>0)cacheHit=((+cp/+pp)*100).toFixed(1)+'%';
  const cpu=os.loadavg()[0].toFixed(1);
  if(win&&!win.isDestroyed())win.webContents.executeJavaScript(`(function(){let b=document.getElementById('hw-bar');if(!b){b=document.createElement('div');b.id='hw-bar';b.style.cssText='position:fixed;left:0;right:0;bottom:0;z-index:99999;background:#111;color:#eee;font:13px sans-serif;padding:6px 12px;display:flex;gap:18px';document.body.appendChild(b);}b.textContent='CPU负载 ${cpu} · GPU ${gpu} · 显存 ${vram} · 内存 ${ram.toFixed(0)}% · 速度 ${tokPerSec} tok/s · 缓存命中 ${cacheHit}';})()`).catch(()=>{});
}
app.whenReady().then(()=>{
  const gguf=fs.existsSync(DIR)&&fs.readdirSync(DIR).find(f=>f.endsWith('.gguf'));
  if(!gguf){dialog.showErrorBox('找不到模型','请确认 D:\\local-llm 里有 gguf 文件');app.quit();return;}
  server=spawn(path.join(DIR,'llama-server.exe'),['-m',gguf,'--n-gpu-layers','99','--n-cpu-moe','24','--fit','off','-c','8192','--parallel','1','--flash-attn','on','--cache-type-k','q4_0','--cache-type-v','q4_0','--metrics','--port','8080'],{cwd:DIR,windowsHide:true});
  win=new BrowserWindow({width:1150,height:840,title:'Local LLM',autoHideMenuBar:true});
  win.loadURL('data:text/html,<body style="font-family:sans-serif;display:grid;place-items:center;height:100vh"><h2>模型加载中…</h2></body>');
  waitReady(()=>{win.loadURL('http://127.0.0.1:8080');setInterval(stats,2000);});
});
app.on('window-all-closed',()=>{if(server)server.kill();app.quit();});
