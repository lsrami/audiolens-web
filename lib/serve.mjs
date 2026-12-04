#!/usr/bin/env node
/**
 * audiolens-web — AudioLens Web 本地音频浏览服务。
 *
 * 用法:
 *   node lib/serve.mjs [audio-file] [--root DIR] [--port N] [--host IP] [--no-open]
 *
 * 两种模式:
 *   - 指定 audio-file：直接打开该文件的查看器（兼容旧用法）
 *   - 只给 --root（或位置参数是目录）：打开目录浏览首页，点选文件进入查看器
 *
 * 路由:
 *   `/`               -> 单页 shell；#file=<path> 查看器 / #dir=<path> 目录
 *   `/list?dir=`      -> { dirs:[...], files:[{name,size}] }（白名单内，仅音频+目录）
 *   `/stat?file=`     -> { size }
 *   `/bytes?file=&offset=&length=` -> 原始字节
 *
 * 安全：路径规范化后必须在白名单目录内；拒绝符号链接逃逸（realpath 校验）。
 */
import http from 'node:http'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))

function parseArgs(argv) {
  const out = { file: '', port: 0, open: true, root: '', host: '127.0.0.1', free: false }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--port') out.port = Number(argv[++i])
    else if (a === '--no-open') out.open = false
    else if (a === '--root') out.root = argv[++i]
    else if (a === '--host') out.host = argv[++i]
    else if (a === '--free') out.free = true
    else if (!out.file) out.file = a
  }
  return out
}

const args = parseArgs(process.argv.slice(2))

// 语义（正交两轴）：
//   --root / 位置目录 / 默认 cwd  -> 浏览首页的默认落点（defaultDir）
//   --free                        -> 访问范围开关：开=全机只读，关=仅限 defaultDir 白名单
let startFile = ''
if (args.file) {
  const p = path.resolve(args.file)
  if (!fs.existsSync(p)) {
    console.error(`path not found: ${p}`)
    process.exit(1)
  }
  if (fs.statSync(p).isDirectory()) {
    if (!args.root) args.root = p
  } else {
    startFile = p
  }
}
if (!args.root && !startFile) {
  args.root = process.cwd()
}
const defaultDir = fs.realpathSync(args.root ? path.resolve(args.root) : path.dirname(startFile))
// 白名单：--free 时全机（只读），否则 defaultDir 递归
const allowRoot = args.free ? '/' : defaultDir
if (args.free) {
  console.error('[audiolens-web] FREE MODE: read-only access to ALL paths on this machine. Bind to trusted networks only.')
}

const AUDIO_EXT = new Set(['.wav', '.wave', '.mp3', '.flac', '.ogg', '.opus', '.pcm', '.raw'])

function resolveAllowed(fileParam) {
  if (!fileParam) return null
  let p = path.resolve(fileParam)
  let real
  try { real = fs.realpathSync(p) } catch { return null }
  if (allowRoot !== '/' && real !== allowRoot && !real.startsWith(allowRoot + path.sep)) return null
  return real
}

const clientJs = fs.readFileSync(path.join(here, 'client.js'), 'utf-8')

// 共享 UI 层：侧栏文件树 + 可拖动悬浮文本窗（查看器/浏览页共用）
const sharedUiCss = `
#shell{display:flex;height:100%}
#tree{width:260px;min-width:180px;max-width:480px;background:#0d0d0d;border-right:1px solid #2a2a2a;display:none;flex-direction:column;font:13px system-ui}
#tree.open{display:flex}
#tree .th{display:flex;align-items:center;gap:8px;padding:8px 10px;background:#141414;border-bottom:1px solid #2a2a2a}
#tree .th{flex-wrap:wrap}
#crumbs{display:flex;flex-wrap:wrap;align-items:center;gap:2px;flex:1;min-width:0;font:12px monospace}
#crumbs .seg{color:#8ab4f8;cursor:pointer;padding:2px 4px;border-radius:3px;white-space:nowrap}
#crumbs .seg:hover{background:#1a2a3a}
#crumbs .sep{color:#555}
#crumbs .dots{color:#888;cursor:pointer;padding:2px 4px}
#crumbs .edit{color:#666;cursor:pointer;padding:2px 4px;font-size:11px}
#crumbs .edit:hover{color:#aaa}
#treeDir{display:none;width:100%;background:#1a1a1a;border:1px solid #333;color:#ddd;padding:4px 8px;border-radius:4px;font:12px monospace;min-width:0;resize:vertical;min-height:24px;max-height:120px;box-sizing:border-box}
#treeDir.open{display:block}
#tree .body{flex:1;overflow:auto;padding:6px 4px}
.tn{padding:3px 6px;border-radius:4px;cursor:pointer;color:#ccc;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tn:hover{background:#1c1c1c}
.tn.dir{color:#8ab4f8}
.tn.cur{background:#1a2a3a;color:#fff}
.tn .tw{display:inline-block;width:14px;color:#666}
.tkids{margin-left:14px}
#treeGrip{width:5px;cursor:col-resize;background:transparent}
#treeGrip:hover{background:#2a4a6a}
#tv{position:fixed;left:12vw;top:8vh;width:76vw;height:80vh;background:#0d0d0d;border:1px solid #3a3a3a;border-radius:8px;display:none;flex-direction:column;z-index:100;box-shadow:0 12px 48px rgba(0,0,0,.8);overflow:hidden;min-width:320px;min-height:200px}
#tv .rz{position:absolute;z-index:5}
#tv .rz.n{top:-3px;left:8px;right:8px;height:7px;cursor:n-resize}
#tv .rz.s{bottom:-3px;left:8px;right:8px;height:7px;cursor:s-resize}
#tv .rz.w{left:-3px;top:8px;bottom:8px;width:7px;cursor:w-resize}
#tv .rz.e{right:-3px;top:8px;bottom:8px;width:7px;cursor:e-resize}
#tv .rz.nw{top:-3px;left:-3px;width:12px;height:12px;cursor:nw-resize}
#tv .rz.ne{top:-3px;right:-3px;width:12px;height:12px;cursor:ne-resize}
#tv .rz.sw{bottom:-3px;left:-3px;width:12px;height:12px;cursor:sw-resize}
#tv .rz.se{bottom:-3px;right:-3px;width:12px;height:12px;cursor:se-resize}
#tv .hd{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:8px 12px;background:#161616;border-bottom:1px solid #333;cursor:move;user-select:none}
#tv .hd b{color:#8ab4f8;font:13px monospace;word-break:break-all}
#tv .hd button{background:#222;border:1px solid #444;color:#ccc;border-radius:4px;cursor:pointer;padding:3px 10px}
#tv pre{flex:1;overflow:auto;margin:0;padding:12px 14px;white-space:pre-wrap;word-break:break-all;color:#ddd;font:12px/1.5 monospace}
#ctxmenu{position:fixed;display:none;background:#1a1a1a;border:1px solid #3a3a3a;border-radius:6px;padding:4px;z-index:200;box-shadow:0 8px 24px rgba(0,0,0,.7);font:13px system-ui;min-width:150px}
#ctxmenu .mi{padding:6px 12px;border-radius:4px;cursor:pointer;color:#ddd}
#ctxmenu .mi:hover{background:#2a3a4a;color:#fff}
#toast{position:fixed;bottom:24px;left:50%;transform:translateX(-50%);background:#1a2a3a;color:#8ab4f8;border:1px solid #2a4a6a;padding:8px 18px;border-radius:6px;font:13px system-ui;display:none;z-index:300}
`
const sharedUiHtml = `
<div id="tree">
  <div class="th"><div id="crumbs"></div><span class="edit" id="crumbEdit" title="Edit path">✎</span></div>
  <div class="th" style="border-bottom:none;padding-top:0"><textarea id="treeDir" rows="1" placeholder="Directory path, press Enter"></textarea></div>
  <div class="body" id="treeBody"></div>
</div>
<div id="treeGrip"></div>
<div id="tv"><div class="hd"><b id="tvTitle"></b><button id="tvClose">x</button></div><pre id="tvBody"></pre>
<div class="rz n"></div><div class="rz s"></div><div class="rz w"></div><div class="rz e"></div>
<div class="rz nw"></div><div class="rz ne"></div><div class="rz sw"></div><div class="rz se"></div></div>
<div id="ctxmenu"></div>
<div id="toast"></div>
`
const sharedUiJs = `
const DEFAULT_DIR = ${JSON.stringify(defaultDir)};
const FREE_MODE = ${args.free ? 'true' : 'false'};
const AUDIO_RE = /\\.(wav|wave|mp3|flac|ogg|opus|pcm|raw)$/i;
function fmtSize(n){ if(n>1048576) return (n/1048576).toFixed(1)+' MB'; if(n>1024) return (n/1024).toFixed(1)+' KB'; return n+' B'; }

// ---- 右键菜单：Copy path / Copy share link（HTTP 下用 execCommand 兜底） ----
function copyText(t){
  if(navigator.clipboard&&window.isSecureContext){navigator.clipboard.writeText(t).then(()=>toast('Copied'));return;}
  const ta=document.createElement('textarea');ta.value=t;ta.style.position='fixed';ta.style.opacity='0';
  document.body.appendChild(ta);ta.select();
  try{document.execCommand('copy');toast('Copied');}catch(e){toast('Copy failed');}
  document.body.removeChild(ta);
}
function toast(msg){
  const el=document.getElementById('toast');el.textContent=msg;el.style.display='block';
  clearTimeout(el._t);el._t=setTimeout(()=>el.style.display='none',1500);
}
function shareLink(kind,p){return location.origin+'/#'+kind+'='+encodeURIComponent(p);}
function showCtxMenu(x,y,items){
  const m=document.getElementById('ctxmenu');m.innerHTML='';
  for(const [label,fn] of items){
    const mi=document.createElement('div');mi.className='mi';mi.textContent=label;
    mi.onclick=()=>{m.style.display='none';fn();};
    m.appendChild(mi);
  }
  m.style.display='block';
  const r=m.getBoundingClientRect();
  m.style.left=Math.min(x,window.innerWidth-r.width-8)+'px';
  m.style.top=Math.min(y,window.innerHeight-r.height-8)+'px';
}
document.addEventListener('click',()=>document.getElementById('ctxmenu').style.display='none');
document.addEventListener('contextmenu',e=>{
  // 树节点
  const tn=e.target.closest('.tn');
  if(tn&&tn.textContent!=='..'){
    e.preventDefault();
    const name=tn.textContent.replace(/^[▸▾♪≡]\\s*/,'');
    // 从节点推算完整路径：目录节点带尾斜杠判断
    const base=tn.closest('.tkids')?tn.closest('.tkids')._dir:treeDir.value;
    const isDir=tn.classList.contains('dir');
    const full=(base||treeDir.value)+'/'+(isDir?name.replace(/\\/$/,''):name);
    const items=[['Copy path',()=>copyText(full)]];
    if(isDir)items.push(['Copy directory link',()=>copyText(shareLink('dir',full))]);
    else if(AUDIO_RE.test(name))items.push(['Copy share link',()=>copyText(shareLink('file',full))]);
    else items.push(['Copy share link',()=>copyText(shareLink('text',full))],['Preview',()=>openText(full,name)]);
    if(!isDir)items.push(['Download',()=>downloadFile(full)]);
    showCtxMenu(e.clientX,e.clientY,items);
    return;
  }
  // 目录列表行
  const row=e.target.closest('#dirview .row');
  if(row&&!row.classList.contains('up')){
    e.preventDefault();
    const name=row.querySelector('a').textContent.replace(/\\/$/,'');
    const dir=document.getElementById('crumb').textContent;
    const full=dir+'/'+name;
    const isDir=row.textContent.startsWith('[D]');
    const items=[['Copy path',()=>copyText(full)]];
    if(isDir)items.push(['Copy directory link',()=>copyText(shareLink('dir',full))]);
    else if(AUDIO_RE.test(name))items.push(['Copy share link',()=>copyText(shareLink('file',full))]);
    else items.push(['Copy share link',()=>copyText(shareLink('text',full))]);
    if(!isDir)items.push(['Download',()=>downloadFile(full)]);
    showCtxMenu(e.clientX,e.clientY,items);
  }
});
function downloadFile(full){
  const a=document.createElement('a');
  a.href='/download?file='+encodeURIComponent(full);
  a.download=full.slice(full.lastIndexOf('/')+1);
  document.body.appendChild(a);a.click();document.body.removeChild(a);
}

// ---- 悬浮文本窗：拖动标题栏移动，右下角 resize 调大小 ----
async function openText(full,name){
  const r=await fetch('/text?file='+encodeURIComponent(full));
  if(!r.ok){alert('text failed: HTTP '+r.status);return;}
  const t=await r.text();
  document.getElementById('tvTitle').textContent=name+(r.headers.get('X-Truncated')==='1'?' (truncated 5MB)':'');
  document.getElementById('tvBody').textContent=t;
  const tv=document.getElementById('tv');
  tv.style.display='flex';
}
(function(){
  const tv=document.getElementById('tv'), hd=tv.querySelector('.hd');
  document.getElementById('tvClose').onclick=()=>tv.style.display='none';
  let sx,sy,ox,oy,drag=false;
  hd.addEventListener('pointerdown',e=>{
    if(e.target.tagName==='BUTTON')return;
    drag=true;sx=e.clientX;sy=e.clientY;
    const r=tv.getBoundingClientRect();ox=r.left;oy=r.top;
    hd.setPointerCapture(e.pointerId);
  });
  hd.addEventListener('pointermove',e=>{
    if(!drag)return;
    tv.style.left=Math.max(0,ox+e.clientX-sx)+'px';
    tv.style.top=Math.max(0,oy+e.clientY-sy)+'px';
  });
  hd.addEventListener('pointerup',()=>drag=false);
  // 八方向 resize：四边 + 四角
  const MINW=320,MINH=200;
  tv.querySelectorAll('.rz').forEach(h=>{
    const dir=[...h.classList].find(c=>c!=='rz');
    let rz=false,sx,sy,r0;
    h.addEventListener('pointerdown',e=>{
      rz=true;sx=e.clientX;sy=e.clientY;r0=tv.getBoundingClientRect();
      h.setPointerCapture(e.pointerId);e.stopPropagation();
    });
    h.addEventListener('pointermove',e=>{
      if(!rz)return;
      const dx=e.clientX-sx,dy=e.clientY-sy;
      let l=r0.left,t=r0.top,w=r0.width,hh=r0.height;
      if(dir.includes('e')) w=Math.max(MINW,r0.width+dx);
      if(dir.includes('s')) hh=Math.max(MINH,r0.height+dy);
      if(dir.includes('w')){ w=Math.max(MINW,r0.width-dx); l=r0.right-w; }
      if(dir.includes('n')){ hh=Math.max(MINH,r0.height-dy); t=r0.bottom-hh; }
      tv.style.left=l+'px';tv.style.top=t+'px';tv.style.width=w+'px';tv.style.height=hh+'px';
    });
    h.addEventListener('pointerup',()=>rz=false);
  });
})();

// ---- 侧栏文件树：懒加载子目录，点音频切换查看器，点文本开浮窗 ----
const tree=document.getElementById('tree');
const treeBody=document.getElementById('treeBody');
const treeDir=document.getElementById('treeDir');
function toggleTree(open){
  tree.classList.toggle('open',open===undefined?!tree.classList.contains('open'):open);
  if(tree.classList.contains('open')&&!treeBody.childElementCount&&!treeBody._loading) loadDirInto(treeBody,treeDir.value||DEFAULT_DIR,true);
  // 树收起时若当前是目录视图，把列表渲染到右侧
  if(!tree.classList.contains('open')&&document.getElementById('app').style.display==='none'){
    const s=parseHash();
    if(s.kind==='dir') showDir(s.path);
  }
  // 树重新展开时目录视图回到提示态（列表只在树里）
  if(tree.classList.contains('open')&&document.getElementById('app').style.display==='none'){
    const s=parseHash();
    if(s.kind==='dir'){
      const el=document.getElementById('dirview');
      el.innerHTML='<div id="welcome"><h1>AudioLens <span>Web</span></h1><p>Select an audio or text file from the file tree</p></div>';
    }
  }
  window.dispatchEvent(new Event('resize'));
}
async function fetchList(dir){
  const r=await fetch('/list?dir='+encodeURIComponent(dir));
  if(!r.ok) return null;
  return r.json();
}
async function loadDirInto(container,dir,isRoot){
  // 竞态防护：同一容器并发加载只认最后一次
  const seq=(container._seq=(container._seq||0)+1);
  container._loading=true;
  container.innerHTML='';
  treeDir.value=dir;
  renderCrumbs(dir);
  const d=await fetchList(dir);
  if(seq!==container._seq) return;
  container._loading=false;
  if(!d){const e=document.createElement('div');e.className='tn';e.textContent='(unreadable)';container.appendChild(e);return;}
  // 每个非根层级（含展开的子目录）都放 ..：点击把整树重定位到父级
  if(!isRoot){
    const up=document.createElement('div');up.className='tn dir';up.textContent='..';
    up.onclick=()=>{const p=dir.slice(0,dir.lastIndexOf('/'))||'/';loadDirInto(treeBody,p,false);};
    container.appendChild(up);
  }
  for(const name of d.dirs){
    const row=document.createElement('div');row.className='tn dir';
    row.innerHTML='<span class="tw">▸</span>'+name;
    const kids=document.createElement('div');kids.className='tkids';kids.style.display='none';
    kids._dir=dir+'/'+name;
    let loaded=false;
    row.onclick=async()=>{
      const open=kids.style.display==='none';
      kids.style.display=open?'block':'none';
      row.querySelector('.tw').textContent=open?'▾':'▸';
      if(open&&!loaded){loaded=true;await loadDirInto(kids,dir+'/'+name,false);}
    };
    container.appendChild(row);container.appendChild(kids);
  }
  const cur=decodeURIComponent(new URLSearchParams(location.search).get('file')||'');
  for(const f of d.files){
    const full=dir+'/'+f.name;
    const row=document.createElement('div');row.className='tn'+(full===cur?' cur':'');
    row.innerHTML='<span class="tw">♪</span>'+f.name;
    row.title=full+' ('+fmtSize(f.size)+')';
    row.onclick=()=>{ if(window.__openFile) window.__openFile(full); };
    container.appendChild(row);
  }
  for(const f of (d.others||[])){
    const full=dir+'/'+f.name;
    const row=document.createElement('div');row.className='tn';
    row.innerHTML='<span class="tw">≡</span>'+f.name;
    row.title=full+' ('+fmtSize(f.size)+')';
    row.onclick=()=>openText(full,f.name);
    container.appendChild(row);
  }
}
treeDir.addEventListener('keydown',async e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();const v=treeDir.value.trim();if(!v)return;
  if(AUDIO_RE.test(v)){ if(window.__openFile) window.__openFile(v); return;}
  // 非音频后缀：先试目录；400（是文件）则开文本浮窗
  const r=await fetch('/list?dir='+encodeURIComponent(v));
  if(r.ok){loadDirInto(treeBody,v,false);closeCrumbEdit();return;}
  if(r.status===400){openText(v,v.slice(v.lastIndexOf('/')+1));closeCrumbEdit();return;}
  loadDirInto(treeBody,v,false);closeCrumbEdit();}});
// ---- 面包屑：分段可点跳转，长路径中间折叠；✎ 展开多行编辑 ----
const crumbs=document.getElementById('crumbs');
function renderCrumbs(dir){
  crumbs.innerHTML='';
  const parts=dir.split('/').filter(Boolean);
  const mk=(label,path,title)=>{
    const s=document.createElement('span');s.className='seg';s.textContent=label;
    if(title)s.title=title;
    s.onclick=()=>loadDirInto(treeBody,path,false);
    return s;
  };
  const sep=()=>{const s=document.createElement('span');s.className='sep';s.textContent='/';return s;};
  crumbs.appendChild(mk('/','/','Root'));
  // 超过 4 段：首段 + … + 末两段
  let idxs=parts.map((_,i)=>i);
  let collapsed=false;
  if(parts.length>4){idxs=[0,-1,parts.length-2,parts.length-1];collapsed=true;}
  for(const i of idxs){
    if(i===-1){
      const d=document.createElement('span');d.className='dots';d.textContent='…';
      d.title=parts.slice(1,parts.length-2).join('/');
      d.onclick=()=>renderCrumbsFull(dir);
      crumbs.appendChild(d);crumbs.appendChild(sep());
      continue;
    }
    crumbs.appendChild(mk(parts[i],'/'+parts.slice(0,i+1).join('/')));
    if(i!==parts.length-1)crumbs.appendChild(sep());
  }
}
function renderCrumbsFull(dir){
  crumbs.innerHTML='';
  const parts=dir.split('/').filter(Boolean);
  const mk=(label,path)=>{const s=document.createElement('span');s.className='seg';s.textContent=label;s.onclick=()=>loadDirInto(treeBody,path,false);return s;};
  const sep=()=>{const s=document.createElement('span');s.className='sep';s.textContent='/';return s;};
  crumbs.appendChild(mk('/','/'));
  parts.forEach((p,i)=>{crumbs.appendChild(mk(p,'/'+parts.slice(0,i+1).join('/')));if(i!==parts.length-1)crumbs.appendChild(sep());});
}
const crumbEdit=document.getElementById('crumbEdit');
function closeCrumbEdit(){treeDir.classList.remove('open');crumbEdit.style.color='';}
crumbEdit.onclick=()=>{
  const open=treeDir.classList.toggle('open');
  crumbEdit.style.color=open?'#8ab4f8':'';
  if(open){treeDir.value=treeDir.value||DEFAULT_DIR;treeDir.focus();treeDir.select();}
};
treeDir.addEventListener('blur',()=>setTimeout(closeCrumbEdit,150));
// 侧栏宽度拖拽
(function(){
  const grip=document.getElementById('treeGrip');
  let drag=false,sx,ow;
  grip.addEventListener('pointerdown',e=>{drag=true;sx=e.clientX;ow=tree.getBoundingClientRect().width;grip.setPointerCapture(e.pointerId);});
  grip.addEventListener('pointermove',e=>{if(!drag)return;tree.style.width=Math.min(480,Math.max(180,ow+e.clientX-sx))+'px';window.dispatchEvent(new Event('resize'));});
  grip.addEventListener('pointerup',()=>drag=false);
})();
`

// 单页 shell：左侧文件树常驻，右侧内容区在 目录列表 / 音频查看器 间切换。
// URL hash 记录状态（#file=<path> 或 #dir=<path>），可分享、浏览器前进后退可用。
const shellHtml = `<!doctype html>
<html><head><meta charset="utf-8"><title>AudioLens</title>
<style>
html,body{margin:0;height:100%;background:#000;color:#eee;font:14px system-ui}
#nav{height:34px;display:flex;align-items:center;gap:12px;padding:0 12px;background:#111;border-bottom:1px solid #333;font:13px system-ui}
#nav button{background:#1a2a3a;border:1px solid #2a4a6a;color:#8ab4f8;border-radius:4px;cursor:pointer;padding:3px 12px;font:12px system-ui}
#closeFile{display:none;background:#2a1a1a;border:1px solid #6a2a2a;color:#f88;border-radius:4px;cursor:pointer;padding:3px 10px;font:12px system-ui}
#crumb{color:#8ab4f8;font:12px monospace;word-break:break-all;flex:1}
#shell{height:calc(100% - 34px)}
#content{flex:1;min-width:0;height:100%;overflow:auto;position:relative}
#app{height:100%}
#dirview{padding:12px 20px;max-width:960px}
.row{display:flex;align-items:center;gap:10px;padding:7px 10px;border-radius:6px;cursor:pointer}
.row:hover{background:#1c1c1c}
.row a{color:#eee;text-decoration:none;flex:1}
.size{color:#777;font-size:12px;font-family:monospace}
.up{color:#8ab4f8}
.empty{color:#777;padding:20px}
#welcome{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;pointer-events:none}
#welcome h1{font-size:clamp(48px,8vw,96px);font-weight:700;margin:0;color:#fff;letter-spacing:2px}
#welcome h1 span{color:#8ab4f8}
#welcome p{color:#666;font-size:15px;margin:14px 0 0}
#err{color:#f88;padding:12px}
${sharedUiCss}
</style></head><body>
<div id="nav"><button onclick="toggleTree()">Files</button><span id="crumb"></span><button id="closeFile" onclick="closeAudio()">Close</button></div>
<div id="shell" style="display:flex;height:calc(100% - 34px)">
${sharedUiHtml}
<div id="content">
  <div id="dirview"></div>
  <div id="app" style="display:none"></div>
</div>
</div>
<script>${sharedUiJs}</script>
<script>${clientJs.replace(/<\/script>/gi, '<\\/script>')}</script>
<script>
const ROOT = ${JSON.stringify(defaultDir)};
const FREE = ${args.free ? 'true' : 'false'};
let current = null;   // 当前音频实例 {dispose}
let currentFile = '';

function setHash(kind, p){ history.pushState(null,'','#'+kind+'='+encodeURIComponent(p)); }
function parseHash(){
  const h = decodeURIComponent(location.hash.slice(1));
  if(h.startsWith('file=')) return {kind:'file', path:h.slice(5)};
  if(h.startsWith('text=')) return {kind:'text', path:h.slice(5)};
  if(h.startsWith('dir=')) return {kind:'dir', path:h.slice(4)};
  return {kind:'dir', path:ROOT};
}

async function showDir(dir){
  if(current){ current.dispose(); current=null; currentFile=''; }
  document.getElementById('closeFile').style.display='none';
  document.getElementById('app').style.display='none';
  const el=document.getElementById('dirview');
  el.style.display='block';
  document.getElementById('crumb').textContent=dir;
  document.title='AudioLens';
  el.innerHTML='';
  // 树展开时列表只在树里显示，右侧不重复渲染；树收起时才在右侧显示列表
  if(tree.classList.contains('open')){
    el.innerHTML='<div id="welcome"><h1>AudioLens <span>Web</span></h1><p>Select an audio or text file from the file tree</p></div>';
    if(treeDir.value!==dir) loadDirInto(treeBody,dir,false);
    return;
  }
  const r=await fetch('/list?dir='+encodeURIComponent(dir));
  if(!r.ok){ el.innerHTML='<div id="err">list failed: HTTP '+r.status+(FREE?'':' (out of whitelist)')+'</div>'; return; }
  const d=await r.json();
  const parent=dir.slice(0,dir.lastIndexOf('/'))||'/';
  if(parent && parent!==dir && (FREE || parent===ROOT || parent.startsWith(ROOT+'/'))){
    const up=document.createElement('div');up.className='row up';up.textContent='..';
    up.onclick=()=>{setHash('dir',parent);showDir(parent);};
    el.appendChild(up);
  }
  for(const name of d.dirs){
    const row=document.createElement('div');row.className='row';
    row.innerHTML='<span>[D]</span><a>'+name+'/</a>';
    row.onclick=()=>{const p=dir+'/'+name;setHash('dir',p);showDir(p);loadDirInto(treeBody,p,false);};
    el.appendChild(row);
  }
  for(const f of d.files){
    const row=document.createElement('div');row.className='row';
    const full=dir+'/'+f.name;
    row.innerHTML='<span>[A]</span><a>'+f.name+'</a><span class="size">'+fmtSize(f.size)+'</span>';
    row.onclick=()=>openFile(full);
    el.appendChild(row);
  }
  for(const f of (d.others||[])){
    const row=document.createElement('div');row.className='row';
    const full=dir+'/'+f.name;
    row.innerHTML='<span>[F]</span><a>'+f.name+'</a><span class="size">'+fmtSize(f.size)+'</span>';
    row.onclick=()=>openText(full,f.name);
    el.appendChild(row);
  }
  if(!d.dirs.length&&!d.files.length&&!(d.others||[]).length){
    const e=document.createElement('div');e.className='empty';e.textContent='(empty)';el.appendChild(e);
  }
}

async function openFile(full){
  if(parseHash().path!==full||parseHash().kind!=='file') setHash('file',full);
  document.getElementById('dirview').style.display='none';
  const app=document.getElementById('app');
  app.style.display='block';
  document.getElementById('crumb').textContent=full;
  if(current){ current.dispose(); current=null; }
  app.innerHTML='';
  currentFile=full;
  document.getElementById('closeFile').style.display='inline-block';
  try{
    current=await window.AudioLens.openAudio(app,full);
  }catch(err){
    app.innerHTML='<div id="err">'+(err&&err.message||err)+'</div>';
  }
  // 树定位到文件所在目录（不整页刷新）
  const dir=full.slice(0,full.lastIndexOf('/'));
  if(treeDir.value!==dir) loadDirInto(treeBody,dir,false);
  toggleTree(true);
}

function closeAudio(){
  if(current){ current.dispose(); current=null; currentFile=''; }
  document.getElementById('closeFile').style.display='none';
  document.getElementById('app').style.display='none';
  const dir=treeDir.value||ROOT;
  setHash('dir',dir);
  showDir(dir);
}

// 树里点音频：单页切换（覆盖 sharedUiJs 的整页跳转行为）
window.__openFile = openFile;

window.addEventListener('popstate',()=>{
  const s=parseHash();
  if(s.kind==='file') openFile(s.path);
  else if(s.kind==='text'){ showDir(s.path.slice(0,s.path.lastIndexOf('/'))); openText(s.path,s.path.slice(s.path.lastIndexOf('/')+1)); }
  else showDir(s.path);
});

// 初始路由
(function(){
  const s=parseHash();
  toggleTree(true);
  if(s.kind==='file'){ openFile(s.path); }
  else if(s.kind==='text'){ showDir(s.path.slice(0,s.path.lastIndexOf('/'))); openText(s.path,s.path.slice(s.path.lastIndexOf('/')+1)); }
  else { showDir(s.path); loadDirInto(treeBody,s.path,false); }
})();
</script></body></html>`

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://127.0.0.1')
    if (url.pathname === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      res.end(shellHtml)
      return
    }
    if (url.pathname === '/list') {
      const dirParam = url.searchParams.get('dir') || defaultDir
      const p = resolveAllowed(dirParam)
      if (!p) { res.writeHead(403); res.end('forbidden'); return }
      const st = await fsp.stat(p)
      if (!st.isDirectory()) { res.writeHead(400); res.end('not a directory'); return }
      const entries = await fsp.readdir(p, { withFileTypes: true })
      const dirs = [], files = [], others = []
      for (const e of entries) {
        if (e.name.startsWith('.')) continue
        const full = path.join(p, e.name)
        if (e.isDirectory()) { dirs.push(e.name); continue }
        if (!e.isFile()) continue
        try {
          const size = (await fsp.stat(full)).size
          if (AUDIO_EXT.has(path.extname(e.name).toLowerCase())) files.push({ name: e.name, size })
          else others.push({ name: e.name, size })
        } catch {}
      }
      dirs.sort(); files.sort((a, b) => a.name.localeCompare(b.name)); others.sort((a, b) => a.name.localeCompare(b.name))
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ dirs, files, others }))
      return
    }
    if (url.pathname === '/text') {
      // 文本Preview（标注/manifest 等），白名单内，截断 5MB
      const p = resolveAllowed(url.searchParams.get('file'))
      if (!p) { res.writeHead(403); res.end('forbidden'); return }
      const st = await fsp.stat(p)
      if (!st.isFile()) { res.writeHead(400); res.end('not a file'); return }
      const fh = await fsp.open(p, 'r')
      try {
        const len = Math.min(st.size, 5 * 1024 * 1024)
        const buf = Buffer.alloc(len)
        await fh.read(buf, 0, len, 0)
        res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'X-Truncated': st.size > len ? '1' : '0' })
        res.end(buf)
      } finally { await fh.close() }
      return
    }
    if (url.pathname === '/stat') {
      const p = resolveAllowed(url.searchParams.get('file'))
      if (!p) { res.writeHead(403); res.end('forbidden'); return }
      const st = await fsp.stat(p)
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ size: st.size }))
      return
    }
    if (url.pathname === '/download') {
      const p = resolveAllowed(url.searchParams.get('file'))
      if (!p) { res.writeHead(403); res.end('forbidden'); return }
      const st = await fsp.stat(p)
      if (!st.isFile()) { res.writeHead(400); res.end('not a file'); return }
      const name = path.basename(p)
      res.writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'Content-Length': String(st.size),
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(name)}`,
      })
      const { createReadStream } = await import('node:fs')
      createReadStream(p).pipe(res)
      return
    }
    if (url.pathname === '/bytes') {
      const p = resolveAllowed(url.searchParams.get('file'))
      if (!p) { res.writeHead(403); res.end('forbidden'); return }
      const offset = Math.max(0, Number(url.searchParams.get('offset') || 0))
      const length = Math.min(4 * 1024 * 1024, Math.max(1, Number(url.searchParams.get('length') || 1024 * 1024)))
      const fh = await fsp.open(p, 'r')
      try {
        const buf = Buffer.alloc(length)
        const { bytesRead } = await fh.read(buf, 0, length, offset)
        res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': String(bytesRead) })
        res.end(buf.subarray(0, bytesRead))
      } finally { await fh.close() }
      return
    }
    res.writeHead(404); res.end('not found')
  } catch (err) {
    res.writeHead(500); res.end(String(err))
  }
})

server.listen(args.port, args.host, () => {
  const port = server.address().port
  const url = startFile
    ? `http://${args.host}:${port}/#file=${encodeURIComponent(startFile)}`
    : `http://${args.host}:${port}/`
  console.log(url)
  if (args.open) {
    const cmd = process.platform === 'darwin' ? 'open' : 'xdg-open'
    import('node:child_process').then(({ spawn }) => {
      try { spawn(cmd, [url], { detached: true, stdio: 'ignore' }).unref() } catch {}
    })
  }
})
