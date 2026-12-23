import {Matrix4,Raycaster,Vector2,Vector3,OrthographicCamera,MOUSE,TOUCH} from 'three';
import {OrbitControls} from './vendor/OrbitControls.js';

// La maqueta usa metros en coordenadas de mundo, con Y como altura.
export function distance(a,b,mode){
 if(mode==='3d')return a.distanceTo(b);
 if(mode==='plan')return Math.hypot(b.x-a.x,b.z-a.z);
 return Math.hypot(mode==='front'?b.x-a.x:b.z-a.z,b.y-a.y);
}

// El corte y el desvanecimiento se dibujan en los shaders. El raycaster
// necesita descartar esas superficies para alcanzar lo que se ve detrás.
export function pickSurface(root,camera,ndc){
 const ray=new Raycaster(),meshes=[];
 camera.updateMatrixWorld();
 ray.setFromCamera(ndc,camera);
 root.traverseVisible(o=>{
  if(!o.isMesh||!o.material.visible||o.material.uniforms?.buildingAlpha?.value<.5)return;
  meshes.push(o);
 });
 const projected=new Vector3();
 for(const {point,object} of ray.intersectObjects(meshes,false)){
  const material=object.material;
  if(point.y>material.uniforms?.cutHeight?.value)continue;
  if(material.clippingPlanes?.some(plane=>plane.distanceToPoint(point)<0))continue;
  if(Math.abs(projected.copy(point).project(camera).z)<=1)return point;
 }
 return null;
}

const meters=new Intl.NumberFormat('es-AR',{minimumFractionDigits:2,maximumFractionDigits:2});
const format=n=>meters.format(n)+' m';
const rulerIcon='<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true"><g transform="rotate(-45 12 12)"><rect x="1.5" y="7" width="21" height="10" rx="1.6"/><path d="M6 7v4m4-4v2.6M14 7v4m4-4v2.6"/></g></svg>';
function svg(tag,attrs,parent){
 const el=document.createElementNS('http://www.w3.org/2000/svg',tag);
 for(const [k,v] of Object.entries(attrs))el.setAttribute(k,v);
 parent.append(el);
 return el;
}

// Cada plano usa una cámara independiente. La órbita 3D conserva su encuadre.
function makeProjection(canvas,bounds,mode){
 const plan=mode==='plan',side=mode==='side';
 const center=bounds.getCenter(new Vector3()),size=bounds.getSize(new Vector3());
 const normal=plan?new Vector3(0,1,0):side?new Vector3(-1,0,0):new Vector3(0,0,1);
 const camera=new OrthographicCamera(-1,1,1,-1,.1,1000);
 if(plan)camera.up.set(0,0,-1);
 const pan=new OrbitControls(camera,canvas);
 pan.enableRotate=false;
 pan.mouseButtons.LEFT=MOUSE.PAN;
 pan.touches.ONE=TOUCH.PAN;
 pan.minZoom=.65;pan.maxZoom=35;
 const horizontal=side?'z':'x',vertical=plan?'z':'y';
 function resize(){
  // Reservar el espacio de la cabecera y las herramientas sin deformar la escala.
  const portrait=innerWidth<=650,compact=innerHeight<=480&&innerWidth>=580;
  const left=compact?(portrait?346:366):0;
  const top=compact?60:portrait?68:92,bottom=compact?88:(portrait?178:195)+(plan?0:40);
  const scale=Math.max((size[horizontal]+5)/(innerWidth-left),
   (size[vertical]+4)/Math.max(100,innerHeight-top-bottom));
  camera.left=-innerWidth*scale/2;camera.right=-camera.left;
  camera.top=innerHeight*scale/2;camera.bottom=-camera.top;
  camera.setViewOffset(innerWidth,innerHeight,-left/2,(bottom-top)/2,innerWidth,innerHeight);
 }
 function reset(){
  pan.target.copy(center);
  camera.position.copy(center).addScaledVector(normal,200);
  camera.zoom=1;
  camera.updateProjectionMatrix();
  pan.update();
  camera.updateMatrixWorld();
 }
 function limit(){
  for(const axis of [horizontal,vertical]){
   const delta=Math.min(bounds.max[axis],Math.max(bounds.min[axis],pan.target[axis]))-pan.target[axis];
   pan.target[axis]+=delta;camera.position[axis]+=delta;
  }
  camera.updateMatrixWorld();
 }
 pan.addEventListener('change',limit);
 resize();reset();
 return {camera,reset,resize,dispose:()=>pan.dispose(),zoom(delta){
  camera.zoom=Math.max(pan.minZoom,Math.min(pan.maxZoom,camera.zoom*(delta>0 ? .85 : 1/.85)));
  camera.updateProjectionMatrix();
 }};
}

export function createMeasure({camera:perspective,canvas,getModel,getBounds,canStart,onChange,onProjection,cutHeight,setCut}){
 const toggle=document.createElement('button');
 toggle.id='measureToggle';
 toggle.hidden=true;
 toggle.setAttribute('aria-pressed','false');
 toggle.setAttribute('aria-controls','measurePanel');
 toggle.innerHTML=rulerIcon+'Medir distancia';
 document.getElementById('cutPanel').before(toggle);

 const panel=document.createElement('section');
 panel.id='measurePanel';
 panel.hidden=true;
 panel.setAttribute('aria-label','Medir distancia');
 panel.innerHTML=`
  <div class="measureTop">
   <div class="measureModes" role="group" aria-label="Vista de medición">
    <button aria-pressed="false" title="Desde arriba, sin perspectiva">Planta</button>
    <button aria-pressed="false" title="Elevación sin perspectiva">Vista</button>
    <button aria-pressed="true" title="Distancia directa, incluida la profundidad">3D</button>
   </div>
   <button id="measureUndo" title="Deshacer último punto" aria-label="Deshacer último punto">
    <svg width="19" height="19" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none" aria-hidden="true"><path d="M8 4 3 9l5 5M4 9h11a5 5 0 0 1 0 10h-4"/></svg>
   </button>
   <button id="measureClear">Borrar</button>
   <button id="measureClose" title="Salir de la regla" aria-label="Salir de la regla">×</button>
  </div>
  <div class="measureElevation" hidden>
   <select aria-label="Orientación de la vista"><option value="front">Frente</option><option value="side">Lateral</option></select>
   <output aria-label="Dimensiones del último tramo"></output>
  </div>
  <div class="measureFooter">
   <div class="measureReading" role="status"><span></span><strong></strong></div>
   <div id="measureCutControls" hidden>
    <button id="measureCutSwitch" role="switch" aria-checked="false" aria-label="Corte de la maqueta" title="Activar o desactivar corte"></button>
   </div>
   <button id="measureCut" aria-controls="measureCutControls" aria-expanded="false" title="Altura de corte">
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m2 12 10-5 10 5-10 5zM2 16l10 5 10-5M12 3v8"/></svg>
    <span>Corte</span>
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="m2 8 4-4 4 4"/></svg>
   </button>
  </div>`;
 document.querySelector('.bottom').before(panel);
 const [flat,elevation,space,undo,clear,close]=panel.querySelectorAll('button');
 const details=panel.querySelector('.measureElevation'),orientation=details.querySelector('select'),dimensions=details.querySelector('output');
 const reading=panel.querySelector('.measureReading'),hint=reading.querySelector('span'),total=reading.querySelector('strong');
 const cutButton=panel.querySelector('#measureCut'),cutControls=panel.querySelector('#measureCutControls');
 const cutSwitch=panel.querySelector('#measureCutSwitch'),cutLabel=cutButton.querySelector('span');
 const slider=cutHeight.cloneNode();
 slider.id='measureCutHeight';
 cutControls.append(slider);
 function syncCut(on,height){
  slider.value=height;
  slider.setAttribute('aria-valuetext',format(height));
  cutSwitch.setAttribute('aria-checked',String(on));
  cutButton.classList.toggle('cutActive',on);
  cutButton.setAttribute('aria-label','Altura de corte, '+(on?format(height):'desactivada'));
  cutLabel.textContent=on||!cutControls.hidden?format(height):'Corte';
 }
 function expandCut(open){
  reading.hidden=open;
  cutControls.hidden=!open;
  cutButton.setAttribute('aria-expanded',String(open));
  syncCut(cutSwitch.getAttribute('aria-checked')==='true',cutHeight.valueAsNumber);
 }
 function closeCut(){
  if(cutControls.hidden)return false;
  const restoreFocus=cutControls.contains(document.activeElement);
  expandCut(false);
  if(restoreFocus)cutButton.focus({preventScroll:true});
  return true;
 }
 cutButton.onclick=event=>{
  expandCut(cutControls.hidden);
  if(!event.detail&&!cutControls.hidden)cutSwitch.focus({preventScroll:true});
 };
 cutSwitch.onclick=()=>setCut(cutSwitch.getAttribute('aria-checked')!=='true');
 slider.oninput=()=>{cutHeight.value=slider.value;setCut(true);};
 document.addEventListener('pointerdown',e=>{
  if(!cutControls.hidden&&!e.target.closest('.measureFooter'))closeCut();
 });
 const overlay=svg('svg',{id:'measureOverlay','aria-hidden':'true'},canvas.parentElement);
 const ink=svg('path',{class:'measureBorder'},overlay);
 const stroke=svg('path',{class:'measureStroke'},overlay);
 const dots=svg('g',{},overlay),labels=svg('g',{},overlay);
 const points=[],view=new Matrix4(),lastView=new Matrix4();
 let mode='3d',projection=null,camera=perspective,dirty=true;

 function select(next){
  if(next===mode||next!=='3d'&&!canStart())return;
  projection?.dispose();
  mode=next;
  projection=mode==='3d'?null:makeProjection(canvas,getBounds(),mode);
  camera=projection?.camera??perspective;
  onProjection(!!projection);
  refresh();
 }

 function refresh(){
  dirty=true;
  undo.disabled=clear.disabled=!points.length;
  const profile=mode==='front'||mode==='side';
  flat.setAttribute('aria-pressed',String(mode==='plan'));
  elevation.setAttribute('aria-pressed',String(profile));
  space.setAttribute('aria-pressed',String(mode==='3d'));
  details.hidden=!profile;
  const count=points.length-1;
  let length=0;
  for(let i=1;i<points.length;i++){
   const p=points[i];
   const d=distance(points[i-1].world,p.world,mode);
   length+=d;
   p.text.textContent=format(d);
  }
  total.textContent=count>0?format(length):'';
  if(profile&&count>0){
   const a=points.at(-2).world,b=points.at(-1).world;
   const length=Math.abs(mode==='front'?a.x-b.x:a.z-b.z);
   dimensions.textContent='Largo '+format(length)+' · Alto '+format(Math.abs(a.y-b.y));
  }else dimensions.textContent=profile?'Medí el largo y la altura':'';
  hint.textContent=count<0?'Tocá el primer punto':
   count===0?'Tocá otro punto':count===1?'Total':count+' tramos';
  draw();
 }
 function remove(n){
  for(const p of points.splice(n)){p.dot.remove();p.label?.remove();}
  refresh();
 }
 function stop(){
  if(panel.hidden)return;
  closeCut();
  select('3d');
  remove(0);
  panel.hidden=true;
  toggle.setAttribute('aria-pressed','false');
  document.body.classList.remove('measuring');
  onChange(false);
 }
 toggle.onclick=()=>{
  if(!panel.hidden){stop();return;}
  if(!canStart())return;
  panel.hidden=false;
  toggle.setAttribute('aria-pressed','true');
  document.body.classList.add('measuring');
  onChange(true);
  refresh();
 };
 flat.onclick=()=>select('plan');
 elevation.onclick=()=>select(orientation.value);
 orientation.onchange=()=>select(orientation.value);
 space.onclick=()=>select('3d');
 undo.onclick=()=>remove(-1);
 clear.onclick=()=>remove(0);
 close.onclick=stop;

 function add(event){
  const rect=canvas.getBoundingClientRect();
  const ndc=new Vector2((event.clientX-rect.left)*2/rect.width-1,1-(event.clientY-rect.top)*2/rect.height);
  const world=pickSurface(getModel(),camera,ndc);
  if(!world){hint.textContent='Tocá una superficie';return;}
  if(points.length&&world.distanceTo(points.at(-1).world)<.001)return;
  const p={world,eye:new Vector3(),dot:svg('circle',{r:5},dots)};
  if(points.length){
   p.label=svg('g',{},labels);
   svg('rect',{x:-37,y:-12,width:74,height:24,rx:8},p.label);
   p.text=svg('text',{y:4,'text-anchor':'middle'},p.label);
  }
  points.push(p);
  refresh();
 }

 // Dibujar en píxeles CSS mantiene las cotas legibles con cualquier zoom.
 // Recortar en la cámara evita invertir un tramo cuando un extremo queda atrás.
 const a=new Vector3(),b=new Vector3();
 let width=0,height=0;
 function draw(){
  if(panel.hidden)return;
  view.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
  if(!dirty&&view.equals(lastView)&&width===innerWidth&&height===innerHeight)return;
  lastView.copy(view);dirty=false;width=innerWidth;height=innerHeight;
  function project(v){
   v.applyMatrix4(camera.projectionMatrix);
   v.x=(1+v.x)*width/2;v.y=(1-v.y)*height/2;
  }
  let path='';
  const near=-camera.near,occupied=[];
  for(const p of points){
   p.eye.copy(p.world).applyMatrix4(camera.matrixWorldInverse);
   p.dot.style.display=p.eye.z>near?'none':'';
   if(p.eye.z>near)continue;
   project(a.copy(p.eye));
   p.dot.setAttribute('cx',a.x);p.dot.setAttribute('cy',a.y);
   occupied.push([a.x,a.y,8,8]);
  }
  for(let i=points.length-1;i>0;i--){
   const p=points[i];
   p.label.style.display='none';
   a.copy(points[i-1].eye);b.copy(p.eye);
   if(a.z>near&&b.z>near)continue;
   if(a.z>near)a.lerp(b,(near-a.z)/(b.z-a.z));
   if(b.z>near)b.lerp(a,(near-b.z)/(a.z-b.z));
   project(a);project(b);
   path+='M'+a.x+' '+a.y+'L'+b.x+' '+b.y;
   const vertical=Math.abs(b.y-a.y)>Math.abs(b.x-a.x);
   const offsets=vertical?[[54,0],[-54,0],[0,-25],[0,25]]:[[0,-24],[0,24],[54,0],[-54,0]];
   for(const [dx,dy] of offsets){
    const x=(a.x+b.x)/2+dx,y=(a.y+b.y)/2+dy;
    if(x<39||x>width-39||y<14||y>height-14)continue;
    if(occupied.some(([u,v,w,h])=>Math.abs(x-u)<39+w&&Math.abs(y-v)<14+h))continue;
    p.label.setAttribute('transform','translate('+x+' '+y+')');
    p.label.style.display='';
    occupied.push([x,y,37,12]);
    break;
   }
  }
  ink.setAttribute('d',path);stroke.setAttribute('d',path);
 }
 return {get active(){return !panel.hidden;},get projection(){return projection;},add,draw,stop,syncCut,closeCut,
  available(enabled){toggle.hidden=!enabled;if(!enabled)stop();}
 };
}
