// One animation state mirrors the existing wordmark effects across both surfaces.
const roots = new Set();
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const hovering = new Map(), focusing = new Set();
const speed = 360, settleRate = 4; // Existing A hover: degrees/second and settling rate.
let angle=0,lastTime=0,frame=0,pulseUntil=0,exponentLeft=false;

function paint(part, pulse) {
  for(const root of roots){
    if(!root.isConnected){roots.delete(root);hovering.delete(root);focusing.delete(root);continue;}
    if(root.dataset.brandActive!==part)root.dataset.brandActive=part;
    root.toggleAttribute('data-brand-pulse',pulse);
    root.querySelectorAll('.tree-root-a').forEach(a=>{a.style.transform='rotateY('+angle+'deg)';});
    root.querySelectorAll('.tree-root-four-sup').forEach(four=>four.classList.toggle('is-left',exponentLeft));
  }
}
function tick(now){
  frame=0;
  if(reduced.matches||document.hidden){angle=0;lastTime=0;pulseUntil=0;paint('',false);return;}
  const dt=lastTime?Math.min((now-lastTime)/1000,0.05):0;lastTime=now;
  const part=[...hovering.values()].at(-1)||(focusing.size?'a':'');
  const pulse=now<pulseUntil;
  if(part==='a'||pulse)angle+=speed*dt;
  else{const difference=Math.round(angle/360)*360-angle;angle=Math.abs(difference)<0.5?0:angle+difference*Math.min(1,dt*settleRate);}
  paint(part,pulse);
  if(part||pulse||angle!==0)frame=requestAnimationFrame(tick);else lastTime=0;
}
function start(){if(!reduced.matches&&!frame){lastTime=0;frame=requestAnimationFrame(tick);}}
function register(root){
  if(roots.has(root))return;
  roots.add(root);root.classList.add('brand-mirror');
  root.addEventListener('pointerover',event=>{
    if(event.pointerType==='touch')return;
    const part=event.target.closest('[data-brand-part]')?.dataset.brandPart||'a';
    if(part==='four'&&hovering.get(root)!=='four')exponentLeft=!exponentLeft;
    hovering.set(root,part);start();
  });
  root.addEventListener('pointerleave',()=>{hovering.delete(root);start();});
  root.addEventListener('focus',()=>{focusing.add(root);start();});
  root.addEventListener('blur',()=>{focusing.delete(root);start();});
}
const four='<span class="tree-root-four" data-brand-part="four"><span class="tree-root-four-base">4</span><span class="tree-root-four-sup" aria-hidden="true"></span></span>';
export function mountBrand(root){
  if(!root||roots.has(root))return;
  root.classList.add('tree-root');root.setAttribute('aria-label','D4DA home');
  root.innerHTML='<span class="tree-root-hex" aria-hidden="true">0x</span><span class="tree-root-d tree-root-d1" data-brand-part="d1" aria-hidden="true">D</span>'+four+'<span class="tree-root-d tree-root-d2" data-brand-part="d2" aria-hidden="true">D</span><span class="tree-root-a" data-brand-part="a" aria-hidden="true">A</span>';
  register(root);
}
export function mountHeadingBrand(root){
  if(!root||roots.has(root))return;
  root.setAttribute('aria-label','Design 4 Depth and Adaptability');
  root.innerHTML='<span data-brand-part="d1"><span class="tree-root-d tree-root-d1">D</span>esign</span> '+four+' <span data-brand-part="d2"><span class="tree-root-d tree-root-d2">D</span>epth</span> and <span data-brand-part="a"><span class="tree-root-a">A</span>daptability</span>';
  register(root);
}
export function animateBrandTransition(){
  if(reduced.matches)return;
  exponentLeft=!exponentLeft;pulseUntil=performance.now()+360/speed*1000;start();
}
reduced.addEventListener('change',()=>{if(reduced.matches){if(frame)cancelAnimationFrame(frame);frame=0;angle=0;lastTime=0;pulseUntil=0;paint('',false);}else start();});
document.addEventListener('visibilitychange',start);
