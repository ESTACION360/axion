import {installRoutes} from './circulation.js';
let circulation;
import {createSection} from './section.js';
import {createMeasure} from './measure.js';
import {mobileVersion} from './mobile-version.js';
import {createEditor} from './editor.js';
import {createDecorativeTraffic} from './decorative-traffic.js';
import {createPanoramaGroups} from './panorama-groups.js';
import {sharedStorage,addMigration,modelURL} from './shared-storage.js';
import * as THREE from 'three';
import {createEditorAuth} from './editor-auth.js';
import {createInfoPoints} from './info-points.js';
import {createPanoramaLinks} from './panorama-links.js';
import {createPanoramaLibrary} from './panorama-library.js';
import {OrbitControls} from './vendor/OrbitControls.js';
import {TransformControls} from './vendor/TransformControls.js';
import {GLTFLoader} from './vendor/GLTFLoader.js';
const logo=document.querySelector('.loadingLogo img');
const minimumLogoTime=logo.decode().catch(()=>{}).then(()=>new Promise(resolve=>{
 requestAnimationFrame(()=>setTimeout(resolve,5000));
}));
const $=id=>document.getElementById(id), scene=new THREE.Scene();scene.background=new THREE.Color('#cfe9fa');
const mobile=matchMedia('(pointer:coarse)').matches||innerWidth<700;
const renderer=new THREE.WebGLRenderer({antialias:true});
function resolution(){
 renderer.setPixelRatio(Math.min(Math.max(devicePixelRatio,mobile?1:1.35),mobile?1.6:2,Math.max(1,Math.sqrt((mobile?850000:4200000)/(innerWidth*innerHeight)))));
}
resolution();renderer.setSize(innerWidth,innerHeight,false);renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.NoToneMapping;$('viewer').appendChild(renderer.domElement);
const camera=new THREE.PerspectiveCamera(48,innerWidth/innerHeight,.08,2000), controls=new OrbitControls(camera,renderer.domElement);controls.enableDamping=true;controls.dampingFactor=.09;controls.maxPolarAngle=Math.PI*.49;controls.minDistance=.6;controls.zoomToCursor=false;controls.enablePan=true;controls.screenSpacePanning=false;controls.touches.TWO=THREE.TOUCH.DOLLY_PAN;
// Una sola proyección solar para toda la maqueta estática.
const sun=new THREE.Vector3(-.46,1,.36).normalize();
const solarMatrix=new THREE.Matrix4();
const shadowStrength={value:1},reveal={value:1},paper={value:new THREE.Color('#f7f7f3')};
const night={value:0};
let lettering,letterHalo;
function syncLettering(){
 if(!lettering)return;
 lettering.visible=letterHalo.visible=night.value>0;
 lettering.material.opacity=night.value;
 letterHalo.material.opacity=.62*night.value;
}
const nightButton=document.createElement('button');
nightButton.id='nightMode';
nightButton.setAttribute('aria-label','Modo noche');
$('home').after(nightButton);
const daySky=scene.background.clone(),nightSky=new THREE.Color('#10192c');
let nightTarget=0,nightFade=null;
function updateNight(now){
 if(!nightFade)return;
 const t=THREE.MathUtils.smoothstep(now-nightFade.start,0,nightFade.duration);
 night.value=THREE.MathUtils.lerp(nightFade.from,nightTarget,t);
 syncLettering();
 scene.background.lerpColors(daySky,nightSky,night.value);
 movingUntil=Math.max(movingUntil,now+80);
 if(t===1){nightFade=null;document.body.classList.remove('changingTheme');}
}
function setNight(enabled,animate=false){
 nightTarget=Number(enabled);
 if(animate&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
  document.body.classList.add('changingTheme');
  nightFade={from:night.value,start:performance.now(),duration:1600};
 }else{
  nightFade=null;
  document.body.classList.remove('changingTheme');
  night.value=nightTarget;
  syncLettering();
  scene.background.copy(enabled?nightSky:daySky);
 }
 document.body.classList.toggle('night',enabled);

 document.querySelector('meta[name="theme-color"]').content=enabled?'#10192c':'#eef0f2';
 nightButton.setAttribute('aria-pressed',String(enabled));
 nightButton.title=enabled?'Volver al día':'Modo noche';
 nightButton.innerHTML='<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+(enabled?
 '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>':
 '<path d="M21 13A9 9 0 0 1 11 3a8 8 0 0 0 10 10Z"/>')+'</svg>';
}
let savedNight=false;
try{savedNight=localStorage.getItem('axion-night')==='1';}catch{}
setNight(savedNight);
nightButton.onclick=()=>{
 setNight(!nightTarget,true);
 try{localStorage.setItem('axion-night',String(nightTarget));}catch{}
};
const clayMaterial=new THREE.ShaderMaterial({
 side:THREE.DoubleSide,
 uniforms:{shadowStrength,reveal,paper,night,environmentTone:{value:1},buildingAlpha:{value:1},
  cutHeight:{value:10000},paint:{value:0},sun:{value:sun},solarMatrix:{value:solarMatrix},shade:{value:null}},
 vertexShader:`
 varying vec3 face,world,shadowPos;
 uniform mat4 solarMatrix;
 void main(){
  face=normalize(normalMatrix*normal);
  world=(modelMatrix*vec4(position,1.)).xyz;
  shadowPos=(solarMatrix*vec4(world,1.)).xyz*.5+.5;
  gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
 }`,
 fragmentShader:`
 varying vec3 face,world,shadowPos;
 uniform float reveal,shadowStrength;
 uniform vec3 paper;
 uniform float night,paint,environmentTone,buildingAlpha;
 uniform vec3 sun;
 uniform sampler2D shade;
 uniform float cutHeight;
 void main(){
  float cutWidth=clamp(fwidth(world.y)*1.5,.025,.28);
  if(world.y>cutHeight)discard;
  vec3 v=normalize(face)*(gl_FrontFacing?1.:-1.);
  vec3 n=normalize(v*mat3(viewMatrix));
  float top=smoothstep(.65,.97,n.y);
  float lit=max(dot(n,sun),0.);
  float tone=.71+.18*lit+.075*top+.045*max(0.,dot(v,normalize(vec3(-.4,.7,.6))));
  vec3 color=vec3(.933,.929,.89);
  if(paint==1.) color=mix(vec3(.79,.81,.746),vec3(.91,.91,.85),top);
  if(paint==2.) {
   float h=smoothstep(1.7,12.,world.y);
   color=mix(vec3(.18,.315,.11),vec3(.56,.685,.32),.28+.50*h+.22*n.y);
   color=mix(vec3(.49,.406,.264),color,smoothstep(1.45,2.3,world.y));
   tone=.60+.36*lit+.06*top;
  }
  if(paint==3.)color=vec3(.58,.635,.595);
  if(paint==4.)color=vec3(.866,.85,.802);
  if(paint==5.){
   vec2 block=world.xz-vec2(1.,-8.);
   float edge=max(abs(block.x)-21.,abs(block.y)-35.);
   color=mix(vec3(.844,.836,.795),vec3(.715,.79,.574),smoothstep(-.15,.15,edge));
  }
  if(paint==6.)color=vec3(.86,.858,.82);
  if(paint==7.)color=vec3(.61,.675,.596);
  if(paint==1.||paint==2.)tone*=environmentTone;
  vec3 nocturnal=vec3(0.);
  if(night>0.){
   vec3 light=vec3(.023,.043,.093)*(.55+.7*lit+.35*top);
   if(paint==0.||paint==6.||paint==5.){
    // Las islas se repiten a lo largo del alero. Su luz cae sobre la playa.
    vec2 d=world.xz-vec2(.55,.8);
    d.x-=clamp(floor(d.x/6.32)+.5,-1.5,1.5)*6.32;
    float pool=1.-smoothstep(.3,6.2,length(d*vec2(1.,.79)));
    float under=1.-smoothstep(5.1,5.9,world.y);
    light+=vec3(.55,.68,.86)*pool*under;
    // La fachada está en z=-16.66. Atenuar dentro del salón antes del muro posterior.
    float front=smoothstep(-23.,-19.,world.z);
    float shop=(1.-smoothstep(12.,14.7,abs(world.x)))*smoothstep(13.,19.,-world.z)*front;
    light+=vec3(.83,.59,.34)*shop*(1.-smoothstep(4.5,6.4,world.y));
    vec3 door=world-vec3(1.95,2.,-16.55);
    light+=vec3(.68,.36,.14)*(1.-smoothstep(.5,6.,length(door)));
    float rim=abs(max(abs(world.x-.62)-15.55,abs(world.z-.75)-4.93));
    light+=vec3(.48,.035,.38)*(1.-smoothstep(0.,1.3,length(vec2(rim,world.y-6.8))));
    light+=vec3(.048,.064,.098)*front;
   }
   nocturnal=color*light*tone;
  }
  if(night<1.){
  vec2 uv=shadowPos.xy;
  float border=1.-smoothstep(.44,.5,max(abs(uv.x-.5),abs(uv.y-.5)));
  if(shadowStrength>0.&&border>0.&&shadowPos.z<1.&&shadowPos.z>0.){
   float occlusion=0.;
   float depth=shadowPos.z-(.00038+.00056*(1.-lit));
   for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++){
    occlusion+=step(texture2D(shade,uv+vec2(float(i),float(j))*.00056).r,depth);
   }
   tone*=1.-.21*shadowStrength*border*occlusion/9.;
  }
  }
  gl_FragColor=vec4(mix(color*tone,nocturnal,night),buildingAlpha);
  if(cutHeight-world.y<cutWidth&&abs(n.y)<.98)
   gl_FragColor.rgb=vec3(.456,.305,.716);
  if(reveal<1.){
   float environment=paint==1.||paint==2.||paint==3.||paint==4.||paint==5.?1.:0.;
   float start=.16+.14*environment+.16*clamp(world.y/9.,0.,1.);
   float volume=smoothstep(start,start+.35,reveal);
   float finish=smoothstep(.46,.79,reveal);
   vec3 plaster=paper*vec3(.83,.85,.87)*(.78+.22*lit);
   gl_FragColor.rgb=mix(paper,mix(plaster,gl_FragColor.rgb,finish),volume);
  }
  #include <colorspace_fragment>
 }`
});
function painted(kind){
 const mat=clayMaterial.clone();
 mat.uniforms.shadowStrength=shadowStrength;
 mat.uniforms.reveal=reveal;mat.uniforms.paper=paper;
 mat.uniforms.night=night;
 mat.uniforms.paint.value=kind;
 return mat;
}
const asphalt=painted(3),walk=painted(4),grass=painted(5),curb=painted(7);
const solarTarget=new THREE.WebGLRenderTarget(mobile?1024:2048,mobile?1024:2048);
solarTarget.depthTexture=new THREE.DepthTexture(solarTarget.width,solarTarget.height);
function bakeSun(root,meshes){
 const traffic=root.getObjectByName('Circulación'),trafficVisible=traffic?.visible;
 if(traffic)traffic.visible=false;
 const visible=root.visible;
 root.visible=true;
 const light=new THREE.OrthographicCamera(-110,110,110,-110,1,550);
 const center=new THREE.Vector3(0,2,-10);
 light.position.copy(center).addScaledVector(sun,250);
 light.lookAt(center);light.updateMatrixWorld();
 solarMatrix.multiplyMatrices(light.projectionMatrix,light.matrixWorldInverse);
 const depth=new THREE.MeshBasicMaterial({side:THREE.DoubleSide,colorWrite:false});
 const originals=meshes.map(o=>o.material);
 const slicedDepth=depth.clone();
 slicedDepth.clippingPlanes=[cutPlane];
 meshes.forEach(o=>o.material=stationParts.has(o)?slicedDepth:depth);
 renderer.setRenderTarget(solarTarget);
 renderer.render(root,light);
 renderer.setRenderTarget(null);
 root.visible=visible;
 if(traffic)traffic.visible=trafficVisible;
 depth.dispose();
 slicedDepth.dispose();
 meshes.forEach((o,i)=>{
  o.material=originals[i];
  if(!o.material.uniforms?.solarMatrix)return;
  o.material.uniforms.solarMatrix.value=solarMatrix;
  o.material.uniforms.shade.value=solarTarget.depthTexture;
 });
}
// Losas y pavimentos de Axion. Line004 contiene varias mallas.
const floorNames=new Set(['Line004','Object002','Shape001','Shape002','Box021','Line007']);
const floorMaterial=painted(6);
const environmentMaterial=painted(1),treeMaterial=painted(2);
treeMaterial.uniforms.environmentTone=environmentMaterial.uniforms.environmentTone;
const environmentKey='macro-environment-lightness-v1';
const environmentPanel=document.createElement('section');
environmentPanel.id='environmentEditor';
environmentPanel.innerHTML=`<label for="environmentLight">Claridad del entorno <output id="environmentValue" for="environmentLight"></output></label>
 <p>Edificios y árboles</p><input id="environmentLight" type="range" min="0" max="100" step="1">
 <div><span>Oscuro</span><span>Claro</span></div>
 <button type="button" id="environmentReset">Restablecer tono</button>
 <p role="status" id="environmentStatus"></p>`;
$('pointEditor').querySelector('.editorHeading').after(environmentPanel);
const environmentLight=$('environmentLight');
function previewEnvironment(value){
 environmentLight.value=value;
 $('environmentValue').value=environmentLight.value+' %';
 environmentMaterial.uniforms.environmentTone.value=0.54+environmentLight.valueAsNumber*0.008;
}
const savedLight=Number(sharedStorage.getItem(environmentKey)??60);
previewEnvironment(Number.isFinite(savedLight)?savedLight:60);
let environmentWrites=Promise.resolve();
function saveEnvironment(){
 const value=environmentLight.value;
 $('environmentStatus').textContent='Guardando…';
 environmentWrites=environmentWrites.then(()=>sharedStorage.setItem(environmentKey,value)).then(()=>{
  if(value===environmentLight.value)$('environmentStatus').textContent='Tono guardado.';
 }).catch(error=>{$('environmentStatus').textContent=error.message;});
}
environmentLight.oninput=()=>previewEnvironment(environmentLight.value);
environmentLight.onchange=saveEnvironment;
$('environmentReset').onclick=()=>{previewEnvironment(60);saveEnvironment();};

// Solo la envolvente arquitectónica y sus remates siguen el plano de corte.
// El resto conserva su geometría, sombra y aristas a cualquier altura.
const fixedMaterial=painted(0);
const stationParts=new WeakSet();
const sectionNames=new Set([
 'Box004','Box010','Box013','Box014','Box016','Box041','Box2954','Box3038',
 'Line005','Line005.001','Line005001','Line011','Line013','Line014','Line015',
 'Line016','Line017','Line018','Line020','Line025','Line026','Line027','Line032',
 'Object','Box2998','Interior_10','Interior_11','Line038','Line039',
 // Cubiertas y cartelería solidaria, para evitar piezas flotando al abrir la vista.
 'Box003','Box018','Box3034','Shape1','Cylinder018','Cylinder019'
]);
function followsCut(mesh){
 return sectionNames.has(mesh.userData.name)||sectionNames.has(mesh.name)||/^(NEON|AleroGlow_|Techo|Muro|Columna|Vidrio)/i.test(mesh.name)
  ||/^Line0(40|6[013-9]|7[0-7])$/.test(mesh.name)||mesh.userData.signHousing;
}
const cutPlane=new THREE.Plane(new THREE.Vector3(0,-1,0),10000);
renderer.localClippingEnabled=true;
const cutPanel=document.createElement('section');
cutPanel.id='cutPanel';
cutPanel.innerHTML=`<button id="cutToggle" aria-pressed="false" aria-controls="cutHeight">Altura de corte</button>
 <div><output for="cutHeight" id="cutValue"></output></div>
 <input id="cutHeight" aria-label="Altura de corte en metros" type="range" min="0.25" max="10" step="0.05" value="5.95">`;
$('editToggle').after(cutPanel);
const layerPanel=document.createElement('fieldset');
layerPanel.id='modelLayers';
layerPanel.innerHTML='<legend>Elementos visibles</legend>';
cutPanel.after(layerPanel);
const modelLayers=[
 ['Mobiliario',/^(Interior_[0-9]$|mesh5123221$|GÓNDOLA|Mobiliario)/i],
 ['Luminarias',/^Luminarias/i],
 ['Ventilación',/^(Ductos|Ventilaci[oó]n)/i]
].map(([name,pattern])=>{
 const label=document.createElement('label'),input=document.createElement('input');
 input.type='checkbox';input.setAttribute('role','switch');input.checked=true;
 label.append(input,name);layerPanel.append(label);
 const group=new THREE.Group();
 group.name=name;
 input.onchange=()=>{
  group.visible=input.checked;
  setCut($('cutToggle').getAttribute('aria-pressed')==='true');
 };
 return {pattern,group,input};
});
let bakeTimer,fillSection,sectionFrame;
function setCut(on){
 const height=$('cutHeight').valueAsNumber;
 $('cutToggle').setAttribute('aria-pressed',String(on));
 $('cutValue').textContent='+'+height.toFixed(2).replace('.',',')+' m';
 $('cutHeight').setAttribute('aria-valuetext',$('cutValue').textContent);
 measure.syncCut(on,height);
 cutPlane.constant=on?height:10000;
 clayMaterial.uniforms.cutHeight.value=cutPlane.constant;
 cancelAnimationFrame(sectionFrame);
 if(fillSection){
  if(on)sectionFrame=requestAnimationFrame(()=>fillSection(height));
  else fillSection(null);
 }
 clearTimeout(bakeTimer);
 if(model)bakeTimer=setTimeout(()=>bakeSun(model,architecture),140);
}
$('cutToggle').onclick=()=>setCut($('cutToggle').getAttribute('aria-pressed')!=='true');
$('cutHeight').oninput=()=>setCut(true);

// Nombres de las dos torres y sus piezas en la primera maqueta de Axion.
const legacyBuildings={Box3036:'Edificio_02_-_Terrazas_y_torre',Box3037:'Edificio_unido'};
const buildings=new Map(),targets=[];
const buildingMaterial=environmentMaterial.clone();
buildingMaterial.transparent=true;
buildingMaterial.forceSinglePass=true;
buildingMaterial.depthWrite=false;
const buildingDepth=buildingMaterial.clone();
buildingDepth.colorWrite=false;
buildingDepth.depthWrite=true;
buildingDepth.forceSinglePass=true;
function prepareVisibility(meshes){
 const cells=new Set();
 for(const mesh of meshes){
  let group,key,tree=false;
  for(let o=mesh;o;o=o.parent){
   const name=(o.userData.name||o.name).trim();
   if(/^21-/.test(name)||/^[áa]rbol/i.test(name)){
    group=o;
    tree=/^[áa]rbol/i.test(name);
   }
   if(/^edificio(?:$|[\s_.-]|\d)/i.test(name))group=o;
   if(Object.hasOwn(legacyBuildings,name))key=legacyBuildings[name];
  }
  key=group?.name||key;
  if(key){
   if(!buildings.has(key)){
    buildings.set(key,{parts:[],bounds:new THREE.Box3(),tree,blocked:false,lastBlocked:-Infinity,fade:0});
   }
   const building=buildings.get(key);
   building.parts.push(mesh);
   mesh.material=tree?treeMaterial:environmentMaterial;
   building.bounds.expandByObject(mesh,true);
   continue;
  }
  if(mesh.material===floorMaterial)continue;
  const positions=mesh.geometry.attributes.position;
  for(let i=0;i<positions.count;i+=Math.ceil(positions.count/40)){
   const p=new THREE.Vector3().fromBufferAttribute(positions,i).applyMatrix4(mesh.matrixWorld);
   // Solo la tienda y la zona de surtidores, sin las piezas del entorno.
   if(p.y<0.5||p.y>7.2||p.x< -15.5||p.x>20||p.z< -23.5||p.z>6)continue;
   const cell=p.toArray().map(v=>Math.floor(v/4)).join(',');
   if(cells.has(cell))continue;
   cells.add(cell);targets.push(p);
  }
 }
}
const sight=new THREE.Raycaster(),projection=new THREE.Vector3(),direction=new THREE.Vector3();
const previousView=new THREE.Matrix4(),view=new THREE.Matrix4();
let lastVisibility=0,lastCheck=-Infinity;
const hitPoint=new THREE.Vector3(),hits=[];
function applyFade(building){
 if(!building.fade&&!building.material)return;
 if(!building.material){
  building.material=buildingMaterial.clone();
  building.material.uniforms.shadowStrength=shadowStrength;
  building.material.uniforms.reveal=reveal;building.material.uniforms.paper=paper;
  building.material.uniforms.night=night;
  building.material.uniforms.paint.value=building.tree?2:1;
  building.material.uniforms.shade.value=solarTarget.depthTexture;
  building.material.uniforms.solarMatrix.value=solarMatrix;
  building.material.uniforms.environmentTone=environmentMaterial.uniforms.environmentTone;
  building.depths=building.parts.map(mesh=>{
   const depth=new THREE.Mesh(mesh.geometry,buildingDepth);
   depth.raycast=()=>{};depth.renderOrder=-2;
   return depth;
  });
 }
 const fading=building.fade>0;
 if(building.fading!==fading){
  building.fading=fading;
  building.parts.forEach((mesh,i)=>{
   mesh.material=fading?building.material:(building.tree?treeMaterial:environmentMaterial);
   mesh.renderOrder=fading?-1:0;
   if(fading)mesh.add(building.depths[i]);else mesh.remove(building.depths[i]);
  });
 }
 building.material.uniforms.buildingAlpha.value=1-0.9*THREE.MathUtils.smoothstep(building.fade,0,1);
}
function updateVisibility(now){
 if(!buildings.size||mode!=='model')return;
 camera.updateMatrixWorld();
 view.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
 const changed=!previousView.equals(view)&&now-lastCheck>=(mobile?100:65);
 if(changed){previousView.copy(view);lastCheck=now;}
 const dt=Math.min(0.05,(now-lastVisibility)/1000);
 lastVisibility=now;

 if(changed){
  let visible=0;
  const candidates=[];
  const area=new THREE.Box3().setFromPoints(targets).expandByPoint(camera.position);
  for(const building of buildings.values()){
   building.covered=0;
   if(area.intersectsBox(building.bounds))candidates.push(building);
  }
  for(const p of targets){
   projection.copy(p).applyMatrix4(view);
   if(Math.max(Math.abs(projection.x),Math.abs(projection.y),Math.abs(projection.z))>1)continue;
   visible++;
   direction.subVectors(p,camera.position);
   sight.far=direction.length()-0.05;
   sight.set(camera.position,direction.normalize());
   for(const building of candidates){
    if(!sight.ray.intersectBox(building.bounds,hitPoint))continue;
    if(hitPoint.distanceTo(camera.position)>sight.far&&!building.bounds.containsPoint(camera.position))continue;
    hits.length=0;
    if(sight.intersectObjects(building.parts,false,hits).length)building.covered++;
   }
  }
  for(const building of buildings.values()){
   building.blocked=building.tree?building.covered>0:visible>0 && building.covered/visible>=(building.blocked?0.14:0.18);
  }
 }
 for(const building of buildings.values()){
  if(building.blocked)building.lastBlocked=now;
  const hide=now-building.lastBlocked<180;
  building.fade=THREE.MathUtils.clamp(building.fade+(hide?1:-1)*dt/0.85,0,1);
  applyFade(building);
 }
}
const neonColor=0xff76ff;
const neonMaterial=new THREE.MeshBasicMaterial({color:neonColor,side:THREE.DoubleSide});
neonMaterial.clippingPlanes=[cutPlane];
function illuminateSign(mesh,whiteLetters=false){
 if(!whiteLetters)mesh.material=neonMaterial;
 // Ambos carteles tienen su frente en el plano local XZ.
 const geometry=mesh.geometry, pos=geometry.attributes.position;
 geometry.computeBoundingBox();
 const box=geometry.boundingBox, size=box.getSize(new THREE.Vector3());
 const scale=512/Math.max(size.x,size.z), pad=64;
 const canvas=document.createElement('canvas');
 canvas.width=Math.ceil(size.x*scale)+2*pad;
 canvas.height=Math.ceil(size.z*scale)+2*pad;
 const ctx=canvas.getContext('2d');
 ctx.fillStyle='#fff';
 for(let i=0;i<(geometry.index?.count??pos.count);i+=3){
  ctx.beginPath();
  for(let j=i;j<i+3;j++){
   const k=geometry.index?geometry.index.getX(j):j;
   ctx.lineTo(pad+(pos.getX(k)-box.min.x)*scale,pad+(pos.getZ(k)-box.min.z)*scale);
  }
  ctx.fill();
 }
 const glow=canvas.cloneNode(), brush=glow.getContext('2d');
 for(const [radius,opacity] of [[22,.38],[7,.46]]){
  brush.filter='blur('+radius+'px)';
  brush.globalAlpha=opacity;
  brush.drawImage(canvas,0,0);
 }
 // Reservar el centro para el color exacto de la pieza.
 brush.filter='none';brush.globalAlpha=1;brush.globalCompositeOperation='destination-out';
 brush.drawImage(canvas,0,0);
 const halo=new THREE.Mesh(new THREE.PlaneGeometry(canvas.width/scale,canvas.height/scale),
  new THREE.MeshBasicMaterial({map:new THREE.CanvasTexture(glow),color:neonColor,
   transparent:true,depthWrite:false,side:THREE.FrontSide}));
 halo.rotation.x=-Math.PI/2;
 halo.material.clippingPlanes=[cutPlane];
 halo.position.set(box.min.x+(canvas.width/2-pad)/scale,box.max.y+.001,box.min.z+(canvas.height/2-pad)/scale);
 halo.raycast=()=>{};
 lights.add(halo.material);
 mesh.add(halo);
 if(whiteLetters){
  // Conservar el sombreado diurno de Shape1 bajo la emisión blanca.
  letterHalo=halo;
  halo.material.color.set(0xffffff);
  lettering=new THREE.Mesh(geometry,new THREE.MeshBasicMaterial({
   color:0xffffff,transparent:true,depthWrite:false,clippingPlanes:[cutPlane],
   polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1
  }));
  lights.add(lettering.material);
  lettering.raycast=()=>{};
  mesh.add(lettering);
  syncLettering();
 }
}
let architecture=[];
let canopyBadge,signReady=Promise.resolve();
const strokeFront={value:10000},strokeOrigin={value:new THREE.Vector3()};
const drawingInks=new Set(),lights=new Set(),panesForIntro=new Set();
function addStationEdges(root,meshes,cut=true){
 // Una tanda por cubierta y otra para las piezas fijas.
 const batches=new Map(),matrix=new THREE.Matrix4(),a=new THREE.Vector3(),b=new THREE.Vector3();
 const ink=new THREE.LineBasicMaterial({color:0x657568,transparent:true,opacity:.28,
  depthWrite:false,clippingPlanes:cut?[cutPlane]:null});
 // Evita que la propia cara interrumpa el trazo al compartir profundidad.
 drawingInks.add(ink);
 ink.onBeforeCompile=shader=>{
  shader.uniforms.strokeFront=strokeFront;
  shader.uniforms.strokeOrigin=strokeOrigin;
  shader.vertexShader='varying vec3 edgeWorld;\n'+shader.vertexShader;
  shader.fragmentShader='varying vec3 edgeWorld;uniform float strokeFront;uniform vec3 strokeOrigin;\n'+shader.fragmentShader.replace('#include <opaque_fragment>',
   'if(strokeFront<1000.) diffuseColor.a*=1.-smoothstep(strokeFront,strokeFront+1.2,distance(edgeWorld,strokeOrigin));\n#include <opaque_fragment>');
  shader.vertexShader=shader.vertexShader.replace('#include <project_vertex>',
   '#include <project_vertex>\n edgeWorld=(modelMatrix*vec4(position,1.)).xyz; gl_Position.z -= 0.000012;');
 };
 for(const mesh of meshes){
  if(mesh.material!==clayMaterial&&mesh.material!==fixedMaterial&&mesh.material!==floorMaterial)continue;
  let parent=mesh;
  while(parent!==root&&!modelLayers.some(layer=>layer.group===parent)&&parent.name.trim().toLowerCase()!=='techo')parent=parent.parent;
  if(!batches.has(parent))batches.set(parent,[]);
  const vertices=batches.get(parent);
  matrix.copy(parent.matrixWorld).invert().multiply(mesh.matrixWorld);
  const edges=new THREE.EdgesGeometry(mesh.geometry,38);
  const positions=edges.attributes.position;
  for(let i=0;i<positions.count;i+=2){
   a.fromBufferAttribute(positions,i).applyMatrix4(mesh.matrixWorld);
   b.fromBufferAttribute(positions,i+1).applyMatrix4(mesh.matrixWorld);
   if(a.distanceToSquared(b)<.0256)continue;
   a.fromBufferAttribute(positions,i).applyMatrix4(matrix);
   b.fromBufferAttribute(positions,i+1).applyMatrix4(matrix);
   vertices.push(a.x,a.y,a.z,b.x,b.y,b.z);
  }
  edges.dispose();
 }
 for(const [parent,vertices] of batches){
  if(!vertices.length)continue;
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
  const lines=new THREE.LineSegments(geometry,ink);
  // Dibujar sobre la estación opaca antes de que los edificios translúcidos
  // escriban profundidad (-2) y apliquen su color (-1).
  lines.renderOrder=-3;
  lines.raycast=()=>{};
  parent.add(lines);
 }
}
function prepareRoundSigns(root){
 const signs=[];
 for(const [boxName,cylinderName] of [['Box2955','Cylinder018'],['Box3035','Cylinder019']]){
  const box=root.getObjectByName(boxName),body=root.getObjectByName(cylinderName);
  if(!box?.isMesh||!body?.isMesh)continue;
  const bounds=new THREE.Box3().setFromObject(body,true);
  const center=bounds.getCenter(new THREE.Vector3()),radius=(bounds.max.y-bounds.min.y)/2;
  const front=new THREE.Box3().setFromObject(box,true).min.x;
  // The square FBX helper covers the original round housing on the -X side.
  box.removeFromParent();
  const housing=new THREE.Mesh(new THREE.CylinderGeometry(radius,radius,bounds.min.x-front+.015,64),clayMaterial);
  housing.userData.signHousing=true;
  housing.rotation.z=Math.PI/2;
  housing.position.copy(center);housing.position.x=(bounds.min.x+front+.015)/2;
  root.add(housing);
  signs.push({front,center,radius});
 }
 root.updateMatrixWorld(true);
 return signs;
}
function lightRoundSigns(root,signs){
 if(!signs.length)return;
 const texture=new THREE.TextureLoader().load('./axion-logo.png?v=2a1f1cc7018f66ca');
 signReady=new Promise(resolve=>{
  if(texture.image?.complete)return resolve();
  texture.onUpdate=()=>{texture.onUpdate=null;resolve();};
  setTimeout(resolve,1500);
 });
 texture.offset.set(.004/1.035,.0245/1.084);texture.repeat.set(1/1.035,1/1.084);
 texture.colorSpace=THREE.SRGBColorSpace;
 texture.anisotropy=Math.min(4,renderer.capabilities.getMaxAnisotropy());
 const face=new THREE.MeshBasicMaterial({map:texture,transparent:true,clippingPlanes:[cutPlane],color:new THREE.Color(1.65,1.23,1.62)});
 const rim=new THREE.MeshBasicMaterial({color:0xffc5f8,clippingPlanes:[cutPlane]});
 const canvas=document.createElement('canvas');canvas.width=canvas.height=256;
 const ctx=canvas.getContext('2d'),gradient=ctx.createRadialGradient(128,128,0,128,128,128);
 for(const [r,alpha] of [[0,0],[.65,0],[.71,.55],[.76,.26],[.88,.06],[1,0]])gradient.addColorStop(r,'rgba(255,90,232,'+alpha+')');
 ctx.fillStyle=gradient;ctx.fillRect(0,0,256,256);
 const glowMap=new THREE.CanvasTexture(canvas);glowMap.colorSpace=THREE.SRGBColorSpace;
 const glow=new THREE.MeshBasicMaterial({map:glowMap,transparent:true,depthWrite:false,clippingPlanes:[cutPlane]});
 lights.add(glow);lights.add(face);lights.add(rim);
 for(const {front,center,radius} of signs){
  const badge=new THREE.Group();badge.position.copy(center);badge.position.x=front-.004;
  badge.rotation.y=-Math.PI/2;badge.scale.setScalar(radius);
  const dome=new THREE.SphereGeometry(.97,64,16,0,Math.PI*2,0,Math.PI/2);
  dome.rotateX(Math.PI/2);dome.scale(1,1,.19);
  const {position,uv}=dome.attributes;
  for(let i=0;i<position.count;i++)uv.setXY(i,.5+position.getX(i)/1.94,.5+position.getY(i)/1.94);
  const halo=new THREE.Mesh(new THREE.PlaneGeometry(2.8,2.8),glow);
  halo.position.z=.035;halo.renderOrder=-2.5;
  badge.add(new THREE.Mesh(dome,face),new THREE.Mesh(new THREE.TorusGeometry(.974,.027,8,64),rim),halo);
  // Dibujar el frente antes de la pasada de profundidad de los edificios.
  badge.children[0].renderOrder=-2.6;
  badge.children.forEach(o=>o.raycast=()=>{});
  root.add(badge);
  if(front<0){
   canopyBadge=badge;
   // El logo inicial debe quedar encendido mientras aparece el otro cartel.
   for(const child of badge.children)child.material=child.material.clone();
  }
 }
}

let moveEntrance;
function installEntrance(root,meshes,glass){
 const frame=meshes.find(m=>m.name==='Box2998');
 const panes=meshes.find(m=>m.name==='Object'&&Math.abs(m.position.x-1.95)<.01);
 if(!frame||!panes||!glass)return;
 // El FBX agrupa las dos hojas por material. Separarlas por la junta central.
 const hinges=[];
 for(const side of [-1,1]){
  const hinge=new THREE.Group();
  hinge.position.set(1.95+side*.96,0,-16.65);
  root.add(hinge);
  hinges.push(hinge);
  for(const source of [panes,frame]){
   const g=source.geometry, pos=g.attributes.position, indices=[];
   const vertex=i=>g.index?g.index.getX(i):i;
   const transform=new THREE.Matrix4().makeTranslation(-hinge.position.x,0,-hinge.position.z).multiply(source.matrix);
   const center=new THREE.Vector3();
   for(let i=0;i<(g.index?.count??pos.count);i+=3){
    const a=vertex(i),b=vertex(i+1),c=vertex(i+2);
    center.set((pos.getX(a)+pos.getX(b)+pos.getX(c))/3,0,0).applyMatrix4(source.matrix);
    if((center.x<1.95?-1:1)===side)indices.push(a,b,c);
   }
   const geometry=g.clone().applyMatrix4(transform);
   geometry.setIndex(indices);
   const part=new THREE.Mesh(geometry,source===panes?glass:clayMaterial);
   if(source===panes)part.renderOrder=-2.5;
   hinge.add(part);
   if(source===frame){
    hinge.updateMatrixWorld(true);
    addStationEdges(hinge,[part]);
   }
  }
 }
 frame.removeFromParent();
 panes.removeFromParent();
 const start=performance.now();
 return now=>{
  const t=((now-start)/1000+12)%22;
  const angle=1.28*(THREE.MathUtils.smoothstep(t,0,1.5)-THREE.MathUtils.smoothstep(t,4,5.8));
  hinges[0].rotation.y=-angle;
  hinges[1].rotation.y=angle;
  if(angle>0)movingUntil=Math.max(movingUntil,now+150);
 };
}

function applyMaquetteStyle(root){
 setCut(false);
 root.updateMatrixWorld(true);
 const signs=prepareRoundSigns(root);
 const meshes=[];root.traverse(o=>{if(o.isMesh)meshes.push(o);});
 for(const o of meshes){
  let part=o;
  while(part && !floorNames.has(part.name) && !/^piso(?:[_. ]?\d+)?$/i.test(part.name))part=part.parent;
  o.material=({Calzada:asphalt,Vereda:walk,'Cordón':curb,Suelo_de_manzanas:grass})[o.name]||(part?floorMaterial:clayMaterial);o.castShadow=false;o.receiveShadow=false;
  if(!o.geometry.attributes.normal)o.geometry.computeVertexNormals();
 }
 prepareVisibility(meshes);
 for(const {pattern,group,input} of modelLayers){
  root.add(group);
  for(const mesh of meshes)if(pattern.test(mesh.name))group.attach(mesh);
  input.disabled=!group.children.length;
 }
 for(const o of meshes){
  if(o.material!==clayMaterial)continue;
  if(followsCut(o))stationParts.add(o);
  else o.material=fixedMaterial;
 }
 architecture=meshes;
 bakeSun(root,meshes);
 if(mobile)root.traverse(o=>{if(o.matrixAutoUpdate){o.updateMatrix();o.matrixAutoUpdate=false;}});
 for(const mesh of meshes){
  if(mesh.name==='AleroGlow_core')mesh.material=neonMaterial;
  if(/^AleroGlow_(inner|outer)$/.test(mesh.name)){
   mesh.material=new THREE.MeshBasicMaterial({color:neonColor,transparent:true,
    opacity:mesh.name.endsWith('inner') ? 0.24 : 0.09,depthWrite:false});
   lights.add(mesh.material);
   mesh.material.clippingPlanes=[cutPlane];
   mesh.raycast=()=>{};
  }
 }
 for(const mesh of meshes)if(/^neon(?:[ _.\-]*\d+)?$/i.test(mesh.name))illuminateSign(mesh);
 addStationEdges(root,meshes.filter(m=>stationParts.has(m)&&m.name!=='Box2998'&&m.name!=='Object'));
 addStationEdges(root,meshes.filter(m=>!stationParts.has(m)),false);
 const letters=meshes.find(m=>m.name==='Shape1');
 if(letters)illuminateSign(letters,true);
 lightRoundSigns(root,signs);
 circulation=installRoutes(root,layerPanel,new THREE.Plane(new THREE.Vector3(0,-1,0),10000));
 // Line061 es el paño curvo del alero. Los arcos quedan opacos.
 const glazing=new Map([['Box010',.38],['Box3038',.21],['Line061',.32]]);
 fillSection=createSection(root,meshes.filter(o=>stationParts.has(o)&&
  (o.material===clayMaterial||o.material===floorMaterial)&&!glazing.has(o.name)&&!['Box2998','Object'].includes(o.name)));
 // El frente es una lámina y la ventana lateral tiene dos caras separadas.
 // Componer después de las aristas y antes del entorno que se desvanece.
 for(const mesh of meshes){
  if(!glazing.has(mesh.name))continue;
  mesh.material=new THREE.MeshBasicMaterial({
   color:mesh.name==='Line061'?0xa8cecf:0xd5e5e3,transparent:true,opacity:glazing.get(mesh.name),
   side:THREE.DoubleSide,depthWrite:false,clippingPlanes:[cutPlane]
  });
  panesForIntro.add(mesh.material);
  mesh.material.forceSinglePass=true;
  mesh.renderOrder=-2.5;
 }
 moveEntrance=installEntrance(root,meshes,root.getObjectByName('Box010')?.material);
}

const spots=[];
const origin={id:'',title:'',pos:new THREE.Vector3(0,1.65,0)};
const nameKey='station-panorama-names-v1';
try{const names=JSON.parse(sharedStorage.getItem(nameKey)||'null');for(const spot of spots){const name=names?.[spot.id];if(typeof name==='string'&&name.trim()&&name.length<=80)spot.title=name.trim();}}catch{}
function refreshNames(){for(const spot of spots){$(spot.button).querySelector('span:not(.circle)').firstChild.textContent=spot.title;for(const id of ['pointSelect','renameSelect'])$(id).querySelector(`option[value="${spot.id}"]`).textContent=spot.title;}}
refreshNames();
function nameField(id){if(!id)return;$('renameSelect').value=id;$('panoName').value=spots.find(s=>s.id===id).title;}
$('renameSelect').onchange=()=>nameField($('renameSelect').value);
$('savePanoName').onclick=async()=>{if(!await editorAuth.ensure())return;const name=$('panoName').value.trim();if(!name){$('nameStatus').textContent='Ingresá un nombre para el panorama.';return;}const spot=spots.find(s=>s.id===$('renameSelect').value);try{const names=Object.fromEntries(spots.map(s=>[s.id,s===spot?name:s.title]));await sharedStorage.setItem(nameKey,JSON.stringify(names));spot.title=name;refreshNames();ui();$('nameStatus').textContent='Nombre guardado en la PC.';}catch{$('nameStatus').textContent='No se pudo guardar el nombre. Intentá nuevamente.';}};
const positionKey='station-point-positions-v1';
try{const saved=JSON.parse(sharedStorage.getItem(positionKey)||'null');for(const spot of spots){const p=saved?.[spot.id];if(Array.isArray(p)&&p.length===3&&p.every(n=>Number.isFinite(n)&&Math.abs(n)<=500))spot.pos.fromArray(p);}}catch{}
let editing=false,selectedSpot=origin,editSnapshot=null;
let activeSpot=origin;const panoPos=activeSpot.pos.clone(),lookDir=new THREE.Vector3(0,0,-1),homePos=new THREE.Vector3(),homeTarget=new THREE.Vector3();
let model,pano,mode='loading',transition=null,yaw=0,pitch=0,exitPull=0,lastExit=0,ready=false;
const homeKey='macro-home-camera-v1';
const autoPos=new THREE.Vector3(),autoTarget=new THREE.Vector3();
// Limit ground translation so the station center stays inside the viewport.
// In camera space, depth changes with the pan as well as with zoom.
const mapOffset=new THREE.Vector3(),mapView=new THREE.Vector3(),inverseView=new THREE.Quaternion();
function constrainMap(){
 const distance=camera.position.distanceTo(controls.target);
 mapOffset.subVectors(controls.target,autoTarget);
 mapView.copy(mapOffset).applyQuaternion(inverseView.copy(camera.quaternion).invert());
 const halfHeight=.78*Math.tan(THREE.MathUtils.degToRad(camera.fov/2));
 const required=Math.max(Math.abs(mapView.x)/camera.aspect,Math.abs(mapView.y))/halfHeight-mapView.z;
 const limit=Math.max(required,mapOffset.length()*1.2);
 if(limit>distance){
  mapOffset.multiplyScalar(distance/limit-1);
  controls.target.add(mapOffset);
  camera.position.add(mapOffset);
  camera.updateMatrixWorld();
 }
}
const homePanel=document.createElement('section');
homePanel.id='homeEditor';
homePanel.innerHTML=`<h3>Vista de inicio</h3>
 <p>Encuadrá la maqueta como querés verla al abrir el recorrido o tocar la casita.</p>
 <button type="button" id="saveHome">Guardar vista actual</button>
 <button type="button" id="autoHome">Restablecer vista automática</button>
 <p role="status" id="homeStatus"></p>`;
environmentPanel.before(homePanel);
const limitKey='macro-max-distance-v1';
let automaticDistance;
homePanel.insertAdjacentHTML('beforeend',`
 <h3>Alejamiento máximo</h3>
 <p>Arrastrá con dos dedos o con el botón derecho para recorrer el mapa. Este límite controla cuánto podés alejarte.</p>
 <p id="zoomLimit"></p>
 <button type="button" id="setLimit">Usar distancia actual como límite</button>
 <button type="button" id="clearLimit">Restablecer límite automático</button>
 <p role="status" id="limitStatus"></p>`);
function applyLimit(max){
 const saved=Number(sharedStorage.getItem(limitKey));
 automaticDistance=max;
 const custom=Number.isFinite(saved)&&saved>=controls.minDistance&&saved<=max;
 controls.maxDistance=custom?saved:max;
 controls.cursor.copy(homeTarget);

 $('zoomLimit').textContent=(custom?'Límite guardado':'Automático')+' · '+controls.maxDistance.toLocaleString('es-AR',{maximumFractionDigits:2})+' m';
 $('clearLimit').hidden=!custom;
}
async function saveLimit(clear){
 if(!editing||mode!=='model'||transition||!ready)return;
 const distance=clear?0:Math.min(automaticDistance,Math.max(controls.minDistance,camera.position.distanceTo(controls.target)));
 $('setLimit').disabled=$('clearLimit').disabled=true;
 try{
  await sharedStorage.setItem(limitKey,String(distance));
  applyLimit(automaticDistance);
  $('limitStatus').textContent=clear?'Límite automático restablecido.':homePos.distanceTo(homeTarget)>distance?
   'Límite guardado. La vista de inicio se acercará hasta este límite.':'Límite guardado.';
 }catch(error){$('limitStatus').textContent=error.message;}
 finally{$('setLimit').disabled=$('clearLimit').disabled=false;}
}
$('setLimit').onclick=()=>saveLimit(false);
$('clearLimit').onclick=()=>saveLimit(true);
function limitedHome(){
 return homePos.clone().sub(homeTarget).clampLength(controls.minDistance,controls.maxDistance).add(homeTarget);
}
function loadHome(){
 autoPos.copy(homePos);autoTarget.copy(homeTarget);
 try{
  const saved=JSON.parse(sharedStorage.getItem(homeKey)||'null');
  if(!saved||![saved.position,saved.target].every(a=>Array.isArray(a)&&a.length===3&&a.every(Number.isFinite)))return;
  const pos=new THREE.Vector3().fromArray(saved.position),target=new THREE.Vector3().fromArray(saved.target);
  if(pos.distanceTo(target)<controls.minDistance)return;
  homePos.copy(pos);homeTarget.copy(target);
 }catch{ $('homeStatus').textContent='Se usó el encuadre automático.'; }
}
async function saveHome(automatic){
 if(!editing||!ready||mode!=='model'||transition){
  $('homeStatus').textContent='Esperá a que termine el movimiento de la cámara.';return;
 }
 const position=(automatic?autoPos:camera.position).clone();
 const target=(automatic?autoTarget:controls.target).clone();
 $('saveHome').disabled=$('autoHome').disabled=true;
 $('homeStatus').textContent='Guardando…';
 try{
  await sharedStorage.setItem(homeKey,JSON.stringify(automatic?null:{position:position.toArray(),target:target.toArray()}));
  homePos.copy(position);homeTarget.copy(target);
  controls.cursor.copy(homeTarget);
  $('homeStatus').textContent=automatic?'Vista automática restablecida.':'Vista de inicio guardada.';
  if(automatic&&mode==='model')reset();
 }catch(error){$('homeStatus').textContent=error.message;}
 finally{$('saveHome').disabled=$('autoHome').disabled=false;}
}
$('saveHome').onclick=()=>saveHome(false);
$('autoHome').onclick=()=>saveHome(true);
const marker=new THREE.Group();scene.add(marker);
let markerStart=null;
function revealMarkers(now){
 if(markerStart===null)return;
 const alpha=THREE.MathUtils.smoothstep(now-markerStart,0,1050);
 for(const spot of spots)if(spot.ring)spot.ring.material.opacity=alpha;
 if(alpha===1)markerStart=null;
 else movingUntil=now+100;
}
function addMarker(spot){
 const group=new THREE.Group();group.position.copy(spot.pos);
 const mat=new THREE.MeshBasicMaterial({color:0xef493f,depthTest:false,depthWrite:false,transparent:true});
 const ring=new THREE.Mesh(new THREE.TorusGeometry(.48,.045,8,48),mat);ring.rotation.x=Math.PI/2;ring.renderOrder=10;group.add(ring);
 const center=new THREE.Mesh(new THREE.SphereGeometry(.12,12,8),mat);center.renderOrder=10;group.add(center);marker.add(group);spot.ring=ring;spot.marker=group;
}
for(const spot of spots)addMarker(spot);
const transform=new TransformControls(camera,renderer.domElement);transform.setMode('translate');transform.setSpace('world');transform.setSize(.85);scene.add(transform.getHelper());
function positionFields(){for(const [id,key] of [['posX','x'],['posY','y'],['posZ','z']])$(id).value=selectedSpot.pos[key].toFixed(2);}
function selectPoint(id){const spot=spots.find(s=>s.id===id);if(!spot)return;selectedSpot=spot;$('pointSelect').value=id;transform.attach(spot.marker);positionFields();for(const p of spots)$(p.button).classList.toggle('active',p===spot);}
function positions(){return Object.fromEntries(spots.map(s=>[s.id,s.pos.toArray()]));}
function restorePositions(data){for(const spot of spots){if(data[spot.id])spot.pos.fromArray(data[spot.id]);spot.marker.position.copy(spot.pos);}panoPos.copy(activeSpot.pos);}
const editorAuth=createEditorAuth({onRevoked:()=>{if(editing)setEditing(false);}});

function setEditing(on){
 if(on&&!editorAuth.allowed())return;
 editing=on;document.body.classList.toggle('editing',on);$('pointEditor').hidden=!on;$('editToggle').textContent=on?'Volver a visualizar':'Modo edición';$('editToggle').setAttribute('aria-pressed',String(on));
 if(on){nameField(mode==='pano'?activeSpot.id:selectedSpot.id);editSnapshot=positions();if(mode==='model')selectPoint(selectedSpot.id);$('editStatus').textContent='Las posiciones se guardan en la PC para todos los dispositivos.';}else{transform.detach();lastExit=performance.now();controls.enabled=mode==='model';}
 ui();
}
$('editToggle').onclick=async()=>{
 if(!ready||transition)return;
 if(editing){setEditing(false);if(innerWidth<=650)$('closeMenu').click();return;}

 if(!await editorAuth.ensure())return;
 if(innerWidth<=650)$('closeMenu').click();setEditing(true);
};
$('finishEditing').onclick=()=>setEditing(false);
$('pointSelect').onchange=e=>selectPoint(e.target.value);
transform.addEventListener('dragging-changed',e=>{controls.enabled=!e.value;if(!e.value&&editing)commitPosition();});
transform.addEventListener('objectChange',()=>{if(!editing)return;selectedSpot.pos.copy(selectedSpot.marker.position);positionFields();$('editStatus').textContent='Soltá el punto para guardar.';});
for(const [id,key] of [['posX','x'],['posY','y'],['posZ','z']])$(id).onchange=()=>{const value=Number($(id).value);if(!Number.isFinite(value)||Math.abs(value)>500){positionFields();return;}selectedSpot.pos[key]=value;selectedSpot.marker.position.copy(selectedSpot.pos);commitPosition();};


$('openSelected').onclick=()=>enter(selectedSpot.id);
const infoPoints=createInfoPoints({camera,canvas:renderer.domElement,authorize:()=>editorAuth.ensure(),getState:()=>({mode,editing,spot:activeSpot})});
const panoramaLinks=createPanoramaLinks({camera,canvas:renderer.domElement,spots,authorize:()=>editorAuth.ensure(),getState:()=>({mode,editing,spot:activeSpot}),navigate:enter,cancelInfo:()=>infoPoints.cancel()});
$('placeInfo').addEventListener('click',()=>panoramaLinks.cancel());
const viewKey=id=>'panorama-view-v1-'+id;
function restoreView(spot){
 const view=spot.initialView;
 yaw=view?.yaw??spot.yaw;pitch=view?.pitch??0;
 camera.rotation.set(pitch,yaw,0,'YXZ');
 camera.fov=view?.fov??78;camera.updateProjectionMatrix();exitPull=0;
}
async function savePanoramaView(){
 if(!editing||mode!=='pano'||transition)throw Error('Esperá a que termine la transición.');
 const spot=activeSpot,view={yaw,pitch,fov:camera.fov};
 await sharedStorage.setItem(viewKey(spot.id),JSON.stringify(view));
 spot.initialView=view;
}
function registerPanorama(spot){
 try{
  const view=JSON.parse(sharedStorage.getItem(viewKey(spot.id))||'null');
  if(view&&[view.yaw,view.pitch,view.fov].every(Number.isFinite)&&Math.abs(view.pitch)<=1.4&&view.fov>=40&&view.fov<=100){
   spot.initialView=view;
  }
 }catch{}

 try{const names=JSON.parse(sharedStorage.getItem(nameKey)||'{}'),saved=JSON.parse(sharedStorage.getItem(positionKey)||'{}');if(typeof names[spot.id]==='string'&&names[spot.id].trim())spot.title=names[spot.id];const position=saved[spot.id];if(Array.isArray(position)&&position.length===3&&position.every(n=>Number.isFinite(n)&&Math.abs(n)<=500))spot.pos.fromArray(position);}catch{}
 spots.push(spot);addMarker(spot);
 for(const id of ['pointSelect','renameSelect']){const option=document.createElement('option');option.value=spot.id;option.textContent=spot.title;$(id).append(option);}
 let section=$('customPanoramaSection');if(!section){section=document.createElement('div');section.id='customPanoramaSection';section.className='section';const heading=document.createElement('p');heading.className='sectionTitle';heading.textContent='PANORAMAS AÑADIDOS';section.append(heading);$('mobileEditSlot').before(section);}
 const button=document.createElement('button');button.id=spot.button;button.className='panoCard';const image=document.createElement('img');image.loading='lazy';image.src=spot.url;image.alt=spot.title;const label=document.createElement('span');label.append(document.createTextNode(spot.title));const small=document.createElement('small');small.textContent='Panorama 360°';label.append(small);button.append(image,label);button.onclick=()=>enter(spot.id);section.append(button);
 if(spots.length===1){activeSpot=selectedSpot=spot;panoPos.copy(spot.pos);nameField(spot.id);}
 if(editSnapshot)editSnapshot[spot.id]=spot.pos.toArray();if(ready)ui();
}
const panoramaLibrary=createPanoramaLibrary({authorize:()=>editorAuth.ensure(),getState:()=>({editing,ready,transition,spot:activeSpot}),register:registerPanorama});
function measurementBounds(){
 const bounds=new THREE.Box3();
 for(const mesh of architecture){
  if(stationParts.has(mesh)&&mesh.parent)bounds.expandByObject(mesh);
 }
 if(bounds.isEmpty())bounds.setFromObject(model);
 bounds.min.y=Math.min(bounds.min.y,0);
 return bounds;
}
const hiddenForMeasure=[];
const measure=createMeasure({
 camera,canvas:renderer.domElement,getModel:()=>model,
 cutHeight:$('cutHeight'),setCut,
 getBounds:measurementBounds,
 canStart:()=>ready&&mode==='model'&&!editing&&!intro&&!transition&&!loadingSpot&&!document.body.classList.contains('guiding'),
 onProjection:orthographic=>{
  controls.enabled=!orthographic&&mode==='model'&&!transition;
  const changed=orthographic!==!!hiddenForMeasure.length;
  // Los edificios del entorno taparían la elevación con rayos paralelos.
  if(orthographic){
   for(const building of buildings.values())for(const mesh of building.parts){
    if(mesh.visible){mesh.visible=false;hiddenForMeasure.push(mesh);}
   }
  }else{
   for(const mesh of hiddenForMeasure)mesh.visible=true;
   hiddenForMeasure.length=0;
   previousView.identity();
  }
  if(changed){
   clearTimeout(bakeTimer);
   bakeSun(model,architecture);
  }
  movingUntil=performance.now()+300;
 },
 onChange:active=>{
  marker.visible=!active&&mode==='model';
  closeSettings();
  if(active)$('closeMenu').click();
  else lastExit=performance.now();
 }
});
let panoramaGroups,decorativeTraffic;
let editor;
function ui(){
 measure.available(mode==='model'&&!editing);
 cutPanel.hidden=mode!=='model';
 layerPanel.hidden=mode!=='model';
 if(mode==="pano"||mode==="model")releaseUnused();
 environmentPanel.hidden=mode!=='model';
 homePanel.hidden=mode!=='model';
 panoramaGroups?.sync();
 $('mobilePanoTitle').textContent=activeSpot.title;$('mobilePanoTitle').hidden=mode!=='pano';
 $('nameEditor').hidden=!spots.length;
 $('modelEditControls').hidden=!spots.length||mode!=='model';infoPoints.sync();panoramaLinks.sync();editor?.sync();
 if(mode!=='model'||!editing)transform.detach();else if(!transition)selectPoint(selectedSpot.id);
 if(editing){$('mode').textContent=mode==='pano'?'EDICIÓN · '+activeSpot.title.toUpperCase():'MODO EDICIÓN';$('hint').textContent=mode==='pano'?'Ubicá puntos 360° o agregá información sobre el panorama':'Seleccioná un punto y movelo con las flechas';for(const spot of spots)$(spot.button).classList.toggle('active',mode==='pano'&&spot===activeSpot);return;}const isPano=mode==='pano';$('mode').textContent=isPano?`${activeSpot.section} · ${activeSpot.title} · 360°`.toUpperCase():mode==='entering'?`ENTRANDO · ${activeSpot.title.toUpperCase()}…`:mode==='leaving'?'VOLVIENDO A LA MAQUETA…':'MAQUETA 3D';for(const spot of spots)$(spot.button).classList.toggle('active',isPano&&spot===activeSpot);$('hint').textContent=isPano?'Arrastrá para mirar · Alejá más la vista para volver a la maqueta':'Tocá un círculo rojo para entrar';}

function animateTo(end,target,duration,done){transition={start:performance.now(),duration,from:camera.position.clone(),to:end.clone(),q0:camera.quaternion.clone(),q1:new THREE.Quaternion(),done};const temp=camera.clone();temp.position.copy(end);temp.lookAt(target);transition.q1.copy(temp.quaternion);controls.enabled=false;}
const panoramaFade=document.createElement('div');panoramaFade.id='panoramaFade';panoramaFade.setAttribute('aria-hidden','true');document.body.append(panoramaFade);
function switchPanorama(spot){activeSpot=spot;panoPos.copy(spot.pos);camera.position.copy(panoPos);pano.position.copy(panoPos);pano.material.map=spot.texture;pano.material.needsUpdate=true;pano.rotation.y=spot.rotation;restoreView(spot);if(editing)nameField(spot.id);if(innerWidth<=650)$('closeMenu').click();ui();}
const notice=document.createElement('div');
notice.setAttribute('role','status');
notice.style.cssText='position:fixed;top:12%;left:50%;transform:translateX(-50%);background:#242a30;color:white;padding:10px 16px;border-radius:12px;z-index:8;pointer-events:none';
notice.hidden=true;document.body.append(notice);
let loadingSpot=null,noticeTimer;
function sourceFor(spot){return mobile&&spot.mobile?spot.mobile:spot.source}
async function loadSpot(spot){
 if(spot.texture)return;
 if(!spot.loading){
  const src=spot.source;
  spot.loading=new THREE.TextureLoader().loadAsync(sourceFor(spot)).then(texture=>{
   if(spot.source!==src){texture.dispose();return;}
   texture.colorSpace=THREE.SRGBColorSpace;
   spot.texture=texture;
  }).finally(()=>spot.loading=null);
 }
 await spot.loading;
}
function releaseUnused(){
 for(const spot of spots){
  if(spot.source&&spot.texture&&spot!==activeSpot&&spot!==loadingSpot&&spot!==transition?.fadeTarget){
   spot.texture.dispose();spot.texture=null;
  }
 }
}
function preloadNext(){
 const conn=navigator.connection;
 if(conn?.saveData||/2g/.test(conn?.effectiveType)||document.hidden||loadingSpot)return;
 const spot=spots.find(s=>s.source&&!s.texture);
 if(spot)fetch(sourceFor(spot),{priority:'low'}).then(r=>r.blob()).catch(()=>{});
}
async function enter(id=activeSpot.id){

 if(!ready||transition)return;
 const spot=spots.find(s=>s.id===id);if(!spot)return;
 if(spot===loadingSpot)return;
 loadingSpot=spot;clearTimeout(noticeTimer);
 if(!spot.texture){
  notice.textContent='Cargando panorama…';notice.hidden=false;
  try{await loadSpot(spot)}catch{
   if(loadingSpot!==spot)return;
   loadingSpot=null;lastExit=performance.now();
   notice.textContent='No se pudo cargar. Tocá el punto para reintentar.';
   noticeTimer=setTimeout(()=>notice.hidden=true,3500);return;
  }
 }
 if(loadingSpot!==spot){releaseUnused();return;}
 loadingSpot=null;notice.hidden=true;
 if(transition||!spot.texture)return;
 if(mode==='pano'){
  if(spot===activeSpot)return;
  transition={fadeTarget:spot,start:performance.now(),duration:matchMedia('(prefers-reduced-motion: reduce)').matches?120:700,switched:false};panoramaFade.style.pointerEvents='auto';return;
 }
 if(mode!=='model')return;
 activeSpot=spot;if(editing)nameField(spot.id);if(innerWidth<=650)$('closeMenu').click();panoPos.copy(spot.pos);lookDir.subVectors(panoPos,camera.position).normalize();
 pano.position.copy(panoPos);pano.material.map=spot.texture;pano.material.needsUpdate=true;pano.rotation.y=spot.rotation;pano.material.opacity=0;
 mode='entering';marker.visible=false;ui();const end=panoPos.clone();animateTo(end,end.clone().add(lookDir),1900,()=>{mode='pano';model.visible=false;marker.visible=false;pano.visible=true;camera.position.copy(panoPos);restoreView(spot);ui();});
}
function leave(full=false,next=null){loadingSpot=null;notice.hidden=true;if(!ready||transition)return;if(mode==='model'){if(full)reset();return;}if(mode!=='pano')return;mode='leaving';ui();pano.visible=true;pano.material.opacity=1;model.visible=true;marker.visible=true;camera.fov=48;camera.updateProjectionMatrix();const target=homeTarget;const dest=full?limitedHome():target.clone().add(new THREE.Vector3(8,10,13).clampLength(0,controls.maxDistance));animateTo(dest,target,1600,()=>{pano.visible=false;mode='model';controls.target.copy(target);controls.enabled=true;controls.update();lastExit=performance.now();ui();if(next)enter(next);});}
function reset(){loadingSpot=null;notice.hidden=true;if(!ready||transition)return;if(measure.projection)return measure.projection.reset();if(mode==='pano'){leave(true);return;}animateTo(limitedHome(),homeTarget,1100,()=>{controls.target.copy(homeTarget);controls.enabled=true;controls.update();});}
function zoom(delta){if(!ready||transition)return;if(measure.projection)return measure.projection.zoom(delta);if(mode==='pano'){camera.fov=THREE.MathUtils.clamp(camera.fov+delta*5,40,100);camera.updateProjectionMatrix();if(delta>0&&camera.fov>=100){exitPull+=delta;if(exitPull>=3&&!editing)leave();}else exitPull=0;}else{const offset=camera.position.clone().sub(controls.target);offset.multiplyScalar(delta>0?1.17:.85).clampLength(controls.minDistance,controls.maxDistance);camera.position.copy(controls.target).add(offset);controls.update();}}
$('home').onclick=reset;$('plus').onclick=()=>zoom(-1);$('minus').onclick=()=>zoom(1);$('closeMenu').onclick=()=>{$('panel').hidden=true;$('openMenu').hidden=false;if(editing)$('pointEditor').hidden=false;};$('openMenu').onclick=()=>{$('panel').hidden=false;$('openMenu').hidden=true;if(editing&&innerWidth<=650)$('pointEditor').hidden=true;};if(innerWidth<650)$('closeMenu').click();
renderer.domElement.addEventListener('wheel',e=>{if(mode==='pano'){e.preventDefault();zoom(Math.sign(e.deltaY));}},{passive:false});
const pointers=new Map();let pinch=0,down=null;
function hitsMarker(e){
 if(!ready||!marker.visible||mode!=='model')return null;
 const rect=renderer.domElement.getBoundingClientRect();let closest=null,best=Infinity;
 for(const spot of spots){
 const p=spot.pos.clone().project(camera);if(p.z < -1 || p.z > 1)continue;
 const edge=spot.pos.clone().add(new THREE.Vector3(.55,0,0).applyQuaternion(camera.quaternion)).project(camera);
 const radius=Math.max(e.pointerType==='touch'?26:18,Math.abs(edge.x-p.x)*rect.width/2);
 const x=rect.left+(p.x+1)*rect.width/2,y=rect.top+(1-p.y)*rect.height/2,d=Math.hypot(e.clientX-x,e.clientY-y);
 if(d<=radius&&d<best){closest=spot;best=d;}
 }return closest;
}
renderer.domElement.addEventListener('pointerdown',e=>{
 pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
 down=pointers.size===1?{x:e.clientX,y:e.clientY,markerId:hitsMarker(e)?.id,moved:false,measuring:measure.active}:null;
 renderer.domElement.setPointerCapture(e.pointerId);
 if(pointers.size===2){
  const [a,b]=pointers.values();pinch=Math.hypot(a.x-b.x,a.y-b.y);
 }
});
renderer.domElement.addEventListener('pointermove',e=>{const old=pointers.get(e.pointerId);if(!old)return;if(down&&Math.hypot(e.clientX-down.x,e.clientY-down.y)>10)down.moved=true;pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});if(mode!=='pano')return;if(pointers.size===1){yaw+=(e.clientX-old.x)*.004;pitch=THREE.MathUtils.clamp(pitch+(e.clientY-old.y)*.004,-1.4,1.4);}else{const a=[...pointers.values()],d=Math.hypot(a[0].x-a[1].x,a[0].y-a[1].y);if(Math.abs(d-pinch)>7){zoom(d<pinch?1:-1);pinch=d;}}});
function release(e){
 pointers.delete(e.pointerId);
 if(measure.active){
  if(down?.measuring&&!down.moved&&!transition&&e.button===0&&
     Math.hypot(e.clientX-down.x,e.clientY-down.y)<=(e.pointerType==='touch'?9:4))measure.add(e);
  down=null;
  return;
 }
 const hit=hitsMarker(e);
 if(editing){if(down&&!down.moved){if(mode==='pano'&&infoPoints.hasPending())void infoPoints.placeAt(e);else if(hit)editor.inspect(hit.id);}down=null;return;}
 if(down&&!down.moved&&e.button===0&&hit&&hit.id===down.markerId)enter(hit.id);
 down=null;
}
renderer.domElement.addEventListener('pointerup',release);renderer.domElement.addEventListener('pointercancel',e=>{pointers.delete(e.pointerId);down=null;});
window.addEventListener('resize',()=>{resolution();camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();renderer.setSize(innerWidth,innerHeight,false);measure.projection?.resize();});
async function cachedModel(url){
 const db=await new Promise((resolve,reject)=>{
  const req=indexedDB.open('macro-maqueta',1);
  req.onupgradeneeded=()=>req.result.createObjectStore('model');
  req.onerror=()=>reject(req.error);req.onsuccess=()=>resolve(req.result);
 });
 try{
  const saved=await new Promise((resolve,reject)=>{
   const req=db.transaction('model').objectStore('model').get('current');
   req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
  });
  if(saved?.url===url)return saved.bytes;
  const response=await fetch(url);
  if(!response.ok)throw Error('Modelo no disponible');
  const bytes=await response.arrayBuffer();
  try{db.transaction('model','readwrite').objectStore('model').put({url,bytes},'current')}catch{}
  return bytes;
 }finally{db.close()}
}
async function loadStation(url,progress){
 if(mobile&&url==='./model.glb?v='+mobileVersion){
  try{
   const path="./mobile.glb?v=37b78997c39a1341";
   const bytes=await cachedModel(path).catch(async()=>{const res=await fetch(path);if(!res.ok)throw Error();return res.arrayBuffer()});
   return await new GLTFLoader().parseAsync(bytes,'./');
  }catch{/* Volver al modelo completo si la variante móvil no está disponible. */}
 }
 if(url.includes('?v=')){
  try{
   const bytes=await cachedModel(url);
   $('loadText').textContent='Preparando geometría 3D…';
   return await new GLTFLoader().parseAsync(bytes,'./');
  }catch{/* Si el navegador restringe el almacenamiento, usar el cargador normal. */}
 }
 try{return await new GLTFLoader().loadAsync(url,progress);}
 catch(error){if(error.response?.status!==404)throw error;}
 const ground=new THREE.Mesh(new THREE.BoxGeometry(36,.1,24),new THREE.MeshBasicMaterial());
 ground.position.y=-.05;
 document.querySelector('.panelNote').textContent='Plantilla vacía. Guardá tu maqueta como public/model.glb y recargá la página. Para agregar panoramas, abrí Ajustes y activá el modo edición.';
 return {scene:new THREE.Group().add(ground)};
}
Promise.all([loadStation(modelURL,p=>{$('loadText').textContent=p.total?`Cargando maqueta · ${Math.round(p.loaded/p.total*100)}%`:`Cargando maqueta · ${(p.loaded/1048576).toFixed(1)} MB`;if(p.loaded===p.total)$('loadText').textContent='Preparando geometría 3D…';}),Promise.all(spots.map(s=>new THREE.TextureLoader().loadAsync(s.url)))]).then(async([gltf,textures])=>{model=gltf.scene;scene.add(model);applyMaquetteStyle(model);const box=new THREE.Box3().setFromObject(model),size=box.getSize(new THREE.Vector3());const stationBox=targets.length?new THREE.Box3().setFromPoints(targets):box;stationBox.getCenter(homeTarget);origin.pos.set(homeTarget.x,box.min.y+1.65,homeTarget.z);const d=Math.max(size.x,size.z)*1.02;const framing=Math.max(1,stationBox.getSize(new THREE.Vector3()).length);homePos.copy(homeTarget).add(new THREE.Vector3(.6,.75,.9).multiplyScalar(framing));loadHome();camera.position.copy(homePos);controls.target.copy(homeTarget);applyLimit(d*4);camera.far=Math.max(1000,d*12);camera.updateProjectionMatrix();controls.update();textures.forEach((texture,i)=>{texture.colorSpace=THREE.SRGBColorSpace;spots[i].texture=texture;});const texture=textures[0];pano=new THREE.Mesh(new THREE.SphereGeometry(80,64,40),new THREE.MeshBasicMaterial({map:texture||null,side:THREE.BackSide,transparent:true}));pano.scale.x=-1;pano.position.copy(panoPos);pano.rotation.y=-Math.PI/2;pano.visible=false;scene.add(pano);await panoramaLibrary.restore();ready=true;$('editToggle').disabled=false;mode='model';ui();Promise.all([minimumLogoTime,signReady]).then(()=>requestAnimationFrame(()=>requestAnimationFrame(startDrawing)));const params=new URLSearchParams(location.search);if(params.has('edit')||params.get('editor')==='denied'){history.replaceState(null,'',location.pathname);$('editToggle').click();}}).catch(err=>{$('loader').classList.add('failed');$('loadText').textContent='No se pudo cargar el recorrido';$('loader').querySelector('p').textContent='Recargá la página para volver a intentarlo.';console.error(err);});
// Animación inicial. Se ejecuta una sola vez, después de la carga y del logo.
let intro=null;
function startDrawing(){
 const cover=$('loader');
 if(cover.classList.contains('failed'))return;
 if(canopyBadge&&!editing&&mode==='model'&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
  lights.add(neonMaterial);
  // El distintivo cercano conserva el color del logo durante el fundido.
  const original=[...lights,...panesForIntro].map(m=>[m,m.color.clone(),m.opacity]);
  const traffic=model.getObjectByName('Circulación');
  const sky=scene.background.clone(),hidden=[marker,traffic].filter(o=>o?.visible);
  paper.value.set(night.value?'#172339':'#f7f7f3');
  hidden.forEach(o=>o.visible=false);
  document.body.classList.add('drawing');
  const end=camera.position.clone(),lookEnd=controls.target.clone();
  const focus=canopyBadge.getWorldPosition(new THREE.Vector3());
  strokeOrigin.value.copy(focus);
  const radius=canopyBadge.scale.x;
  const diameter=logo.parentElement.getBoundingClientRect().width;
  const distance=radius*innerHeight/(diameter*Math.tan(THREE.MathUtils.degToRad(camera.fov/2)));
  const eye=focus.clone().add(new THREE.Vector3(-distance,0,0));
  const flight=new THREE.CubicBezierCurve3(eye,
   eye.clone().add(new THREE.Vector3(-13,1.5,1.5)),
   new THREE.Vector3(end.x-22,end.y+3,end.z*.44),end);
  const aim=new THREE.Vector3();
  const skyline=[];
  for(const building of buildings.values()){
   const center=building.bounds.getCenter(new THREE.Vector3());
   const delay=Math.min(.45,Math.hypot(center.x,center.z)/190);
   for(const mesh of building.parts){
    const inv=mesh.parent.matrixWorld.clone().invert();
    const down=new THREE.Vector3(0,-Math.max(1,building.bounds.max.y+.5),0)
     .applyMatrix4(inv).sub(new THREE.Vector3().applyMatrix4(inv));
    skyline.push({mesh,base:mesh.position.clone(),down,delay,visible:mesh.visible});
   }
  }
  controls.enabled=false;
  const flightEnd=4.65,riseStart=1.65,riseEnd=4.1;
  intro=now=>{
   const elapsed=Math.max(0,(now-start)/1000),ease=THREE.MathUtils.smoothstep;
   const t=Math.min(1,elapsed/4.55);
   const fly=ease(elapsed,.44,flightEnd);
   flight.getPoint(fly,camera.position);
   camera.lookAt(aim.lerpVectors(focus,lookEnd,ease(elapsed,.7,flightEnd)));
   strokeFront.value=elapsed<3.9?ease(elapsed,.1,3.9)*66:10000;
   // Fundir la sombra precalculada con el ascenso sin recalcularla por fotograma.
   let riseTotal=0;
   for(const {mesh,base,down,delay,visible} of skyline){
    const rise=ease(elapsed,riseStart+delay,riseEnd+delay);
    riseTotal+=rise;
    mesh.visible=visible&&rise>0;
    if(rise>0){
     mesh.position.copy(base).addScaledVector(down,1-rise);
     mesh.updateMatrix();
    }
   }
   shadowStrength.value=skyline.length?riseTotal/skyline.length:ease(elapsed,riseStart,riseEnd);
   reveal.value=t;
   scene.background.lerpColors(paper.value,sky,ease(t,.28,.79));
   for(const ink of drawingInks){
    ink.opacity=.84*ease(t,0,.12)-.56*ease(t,.33,.76);
    ink.color.set(night.value&&t<1?'#b9cde4':'#657568').lerp(normalInk,ease(t,.32,.72));
   }
   for(const [m,color,alpha] of original){
    const glass=panesForIntro.has(m);
    const amount=glass?ease(t,.34,.7):ease(t,.74,.98);
    if(m.transparent)m.opacity=alpha*amount;
    else m.color.copy(paper.value).lerp(unlit,ease(t,.23,.73)).lerp(color,amount);
   }
   movingUntil=now+100;
   if(elapsed>=flightEnd){
    camera.position.copy(end);
    controls.target.copy(lookEnd);
    controls.enabled=true;
    controls.update();
    previousView.identity();
    hidden.forEach(o=>o.visible=true);
    markerStart=now;
    circulation?.restart();
    intro=null;
    document.body.classList.remove('drawing');
    cover.hidden=true;
   }
  };
  const normalInk=new THREE.Color('#657568'),unlit=new THREE.Color(night.value?'#29334c':'#dfdedc');
  const start=performance.now();
  intro(start);
 }else setTimeout(()=>cover.hidden=true,350);
 cover.classList.add('finished');
 setTimeout(preloadNext,1800);
}
let lastFrame=0,lastDraw=0,movingUntil=0;
const lastCamera=new THREE.Matrix4();
function drawMobile(now,activeCamera){
 if(!mobile)return true;
 activeCamera.updateMatrixWorld();
 view.multiplyMatrices(activeCamera.projectionMatrix,activeCamera.matrixWorldInverse);
 if(!lastCamera.equals(view)){
  lastCamera.copy(view);
  movingUntil=now+1150;
 }
 if(!transition&&!editing&&now>movingUntil&&now-lastDraw<(mode==='model'&&circulation?.moving?33:150))return false;
 lastDraw=now;
 return true;
}
renderer.setAnimationLoop(()=>{const now=performance.now();
if(!ready||document.hidden||mobile&&now-lastFrame<15)return;
lastFrame=now;if(transition?.fadeTarget){const t=Math.min((now-transition.start)/transition.duration,1);panoramaFade.style.opacity=String(Math.sin(t*Math.PI));if(t>=.5&&!transition.switched){transition.switched=true;switchPanorama(transition.fadeTarget);}if(t===1){transition=null;panoramaFade.style.opacity='0';panoramaFade.style.pointerEvents='none';}}else if(transition){const t=Math.min((now-transition.start)/transition.duration,1),s=t*t*(3-2*t);camera.position.lerpVectors(transition.from,transition.to,s);camera.quaternion.slerpQuaternions(transition.q0,transition.q1,s);if(mode==='leaving'){pano.material.opacity=Math.max(0,1-t/.4);}if(mode==='entering'){
 const fade=THREE.MathUtils.smoothstep(t,0.7,0.88);
 panoramaFade.style.opacity=String(t<0.88?fade:1-THREE.MathUtils.smoothstep(t,0.88,1));
 if(t>=0.88){
  model.visible=false;pano.visible=true;pano.material.opacity=1;
  camera.position.copy(panoPos);restoreView(activeSpot);
 }
}if(t===1){const cb=transition.done;transition=null;if(pano)pano.material.opacity=1;cb();}}else if(mode==='pano'){camera.rotation.set(pitch,yaw,0,'YXZ');}else if(mode==='model'&&!intro){
 if(!measure.projection){controls.update();constrainMap();}
 if(!measure.active&&!document.body.classList.contains("guiding")&&spots.length&&!loadingSpot&&!editing&&now-lastExit>2000&&camera.position.distanceToSquared(limitedHome())>0.0001){
  const nearest=spots.reduce((a,b)=>camera.position.distanceTo(a.pos)<camera.position.distanceTo(b.pos)?a:b);
  if(camera.position.distanceTo(nearest.pos)<4)enter(nearest.id);
 }
}
const activeCamera=measure.projection?.camera??camera;
if(mode==='model')moveEntrance?.(now);updateNight(now);intro?.(now);revealMarkers(now);if(!drawMobile(now,activeCamera))return;for(const spot of spots)spot.ring.scale.setScalar(1+Math.sin(now*.002)*.06);decorativeTraffic?.update(now,mode==='model'&&!editing);
if(!intro){if(!measure.projection)updateVisibility(now);circulation?.update(now);}
renderer.render(scene,activeCamera);
if(measure.active)measure.draw();
infoPoints.update();panoramaLinks.update();});




const settingsToggle=$('settingsToggle'),settingsPanel=$('toolbarActions');
function closeSettings(){settingsPanel.hidden=true;settingsToggle.setAttribute('aria-expanded','false');}
settingsToggle.onclick=()=>{settingsPanel.hidden=!settingsPanel.hidden;settingsToggle.setAttribute('aria-expanded',String(!settingsPanel.hidden));};
document.addEventListener('pointerdown',event=>{if(!event.target.closest('#settingsControl,#guideLayer'))closeSettings();});
document.addEventListener('keydown',event=>{
 if(event.key!=='Escape'||document.querySelector('dialog[open]'))return;
 if(!settingsPanel.hidden){closeSettings();settingsToggle.focus();}
 else if(measure.active&&!measure.closeCut()){measure.stop();settingsToggle.focus();}
});
$('editToggle').addEventListener('click',closeSettings);






panoramaGroups=createPanoramaGroups({spots,authorize:()=>editorAuth.ensure(),getState:()=>({editing,spot:activeSpot}),onChanged:()=>ui()});






editor=createEditor({spots,savePanoramaView,state:()=>({editing,mode,spot:activeSpot}),select:selectPoint,preview:()=>setEditing(false),restore:()=>setEditing(true),authorize:()=>editorAuth.ensure(),
 async replaceImage(spot,file){
  await panoramaLibrary.replace(spot,file);
  if(spot===activeSpot){pano.material.map=spot.texture;pano.material.needsUpdate=true;}
 }});
const undo=[],redo=[];
let savedPositions,queue=Promise.resolve();
const undoBtn=$('savePoints'),redoBtn=$('cancelPoints');
undoBtn.textContent='↶ Deshacer posición';redoBtn.textContent='↷ Rehacer posición';
function historyButtons(){
 undoBtn.disabled=!undo.length;redoBtn.disabled=!redo.length;
}
historyButtons();
function commitPosition(history=false){
 const next=positions(),before=savedPositions||editSnapshot;
 if(!before||JSON.stringify(next)===JSON.stringify(before))return;
 if(!history){undo.push(before);if(undo.length>40)undo.shift();redo.length=0}
 savedPositions=next;historyButtons();
 queue=queue.then(()=>sharedStorage.setItem(positionKey,JSON.stringify(next))).then(()=>{
  editSnapshot=next;$('editStatus').textContent='Posición guardada.';
 }).catch(()=>{$('editStatus').textContent='No se pudo guardar. Revisá tu sesión y volvé a mover el punto.'});
}
function replay(from,to){
 if(!editing||!from.length)return;
 to.push(positions());restorePositions(from.pop());positionFields();commitPosition(true);historyButtons();
}
undoBtn.onclick=()=>replay(undo,redo);
redoBtn.onclick=()=>replay(redo,undo);

function setupPromotions(){
 const dialog=$('promoViewer'),stage=$('promoStage'),count=$('promoCount');
 let items=[],index=0,timer,request,swipe;
 function clear(){
  const video=stage.querySelector('video');
  if(video){video.pause();video.removeAttribute('src');video.load();}
  stage.replaceChildren();
 }
 function show(redraw=true){
  $('promoPrev').disabled=$('promoNext').disabled=items.length<2;
  count.textContent=items.length?(index+1)+' de '+items.length:'';
  if(!redraw)return;
  clear();
  if(!items.length){stage.textContent='No hay promociones vigentes.';return;}
  const item=items[index],media=document.createElement(item.video?'video':'img');
  if(item.video){
   media.controls=true;media.playsInline=true;media.muted=true;media.autoplay=true;
  }else{media.alt='Promoción '+(index+1);media.draggable=false;}
  media.onerror=()=>{
   if(stage.contains(media))stage.textContent='No se pudo reproducir esta promoción.';
  };
  media.src=item.url;
  stage.append(media);
 }
 async function refresh(){
  if(request)return;
  const current=request=new AbortController();
  try{
   const response=await fetch('./promociones.json?v=24ed5ce87da58d0d',{cache:'no-store',signal:current.signal});
   if(!response.ok)throw Error();
   const list=await response.json();
   if(!dialog.open||request!==current)return;
   const same=list.findIndex(item=>item.url===items[index]?.url);
   items=list;
   index=same<0?Math.max(0,Math.min(index,list.length-1)):same;
   show(same<0);
  }catch(e){
   if(!current.signal.aborted&&!items.length)stage.textContent='No se pudieron cargar las promociones.';
  }finally{if(request===current)request=null;}
 }
 function move(step){
  if(items.length<2)return;
  index=(index+step+items.length)%items.length;
  show();
 }
 $('promotions').onclick=()=>{
  dialog.showModal();stage.textContent='Cargando promociones…';
  refresh();timer=setInterval(refresh,5000);
 };
 $('promoClose').onclick=()=>dialog.close();
 dialog.onclose=()=>{
  clearInterval(timer);request?.abort();request=null;clear();items=[];index=0;swipe=null;count.textContent='';
 };
 $('promoPrev').onclick=()=>move(-1);
 $('promoNext').onclick=()=>move(1);
 dialog.addEventListener('keydown',e=>{
  if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();move(e.key==='ArrowRight'?1:-1);}
 });
 stage.addEventListener('touchstart',e=>{
  const t=e.touches[0];
  swipe=e.touches.length===1&&!(e.target.tagName==='VIDEO'&&t.clientY>e.target.getBoundingClientRect().bottom-60)?t:null;
 },{passive:true});
 stage.addEventListener('touchcancel',()=>swipe=null);
 stage.addEventListener('touchend',e=>{
  if(!swipe)return;
  const t=e.changedTouches[0],dx=t.clientX-swipe.clientX,dy=t.clientY-swipe.clientY;
  swipe=null;
  if(Math.abs(dx)>Math.max(40,Math.abs(dy)*1.4))move(dx<0?1:-1);
 });
}
setupPromotions();

function installGuide(){
 const help=document.createElement('button');
 help.id='guideHelp';help.title='Guía automática';help.setAttribute('aria-label','Iniciar guía automática');
 help.innerHTML='<span>?</span><i></i>';
 $('plus').after(help);
 try{help.classList.toggle('seen',!!localStorage.getItem('axion-guide-seen'));}catch{}
 const layer=document.createElement('div');
 layer.id='guideLayer';
 layer.innerHTML='<div id="guideRing"></div><section id="guideCard" aria-label="Guía automática"><div><strong id="guideTitle"></strong><button id="guideSound" aria-label="Silenciar guía" aria-pressed="true">🔊</button><button id="guidePause">Pausar</button><button id="guideExit">Salir</button></div><p id="guideText" aria-live="polite"></p><div id="guideProgress"></div></section>';
 let active=false,paused=false,target=null,frame;
 const el=id=>layer.querySelector('#'+id);
 const voice=new Audio();
 const sound=el('guideSound');
 let speaking=false;
 const voiceId=text=>Array.from(text).reduce((h,c)=>Math.imul(h^c.charCodeAt(0),16777619)>>>0,2166136261).toString(16);
 function playVoice(){
  if(!paused&&!document.hidden&&speaking)voice.play().catch(error=>{
   if(error.name!=='AbortError')speaking=false;
  });
 }
 voice.onended=voice.onerror=()=>{speaking=false;};
 sound.onclick=()=>{
  voice.muted=!voice.muted;
  sound.textContent=voice.muted?'🔇':'🔊';
  sound.setAttribute('aria-pressed',String(!voice.muted));
  sound.setAttribute('aria-label',voice.muted?'Activar voz':'Silenciar guía');
  if(!voice.muted&&voice.paused&&!voice.ended&&active){speaking=true;playVoice();}
 };
 document.addEventListener('visibilitychange',()=>{
  if(active){if(document.hidden)voice.pause();else playVoice();}
 });
 function paint(){
  const rect=target?.getBoundingClientRect(),ring=el('guideRing');
  const focused=rect?.width&&rect.height;
  ring.classList.toggle('sceneFocus',!focused);
  const box=focused?rect:{left:innerWidth*.05,top:innerHeight*.22,width:innerWidth*.9,height:innerHeight*.59};
  Object.assign(ring.style,{left:box.left-4+'px',top:box.top-4+'px',width:box.width+8+'px',height:box.height+8+'px'});
  el('guideCard').classList.toggle('low',!!focused&&rect.top<innerHeight*.45);
  frame=requestAnimationFrame(paint);
 }
 function mount(){
  const parent=document.querySelector('dialog[open]')||document.body;
  if(layer.parentNode!==parent){parent.append(layer);el('guidePause').focus({preventScroll:true});}
 }
 function pause(){
  paused=!paused;
  el('guidePause').textContent=paused?'Seguir':'Pausar';
  if(paused)voice.pause();else playVoice();
  const video=$('promoStage').querySelector('video');
  if(video)paused?video.pause():video.play().catch(()=>{});
 }
 function exit(){active=false;}
 function keys(e){
  if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();exit();}
  if(e.key==='Tab'){e.preventDefault();const buttons=[sound,el('guidePause'),el('guideExit')];buttons[(buttons.indexOf(document.activeElement)+(e.shiftKey?2:1))%3].focus();}
 }
 el('guideExit').onclick=exit;el('guidePause').onclick=pause;
 const stop=Symbol();
 async function wait(ms,until,draw){
  let elapsed=0,previous=performance.now();
  while(true){
   await new Promise(r=>setTimeout(r,40));
   if(!active)throw stop;
   const now=performance.now(),delta=now-previous;previous=now;
   if(paused||document.hidden)continue;
   elapsed+=delta;
   draw?.(Math.min(1,elapsed/ms));
   if(until?.())return true;
   if(elapsed>=ms)return !until;
  }
 }
 async function explain(title,text,button,ms=2600){
  mount();target=typeof button==='string'?$(button):button;
  if(target?.closest('#panel'))target.scrollIntoView({block:'nearest'});
  el('guideTitle').textContent=title;el('guideText').textContent=text;
  voice.pause();
  voice.src={"10c49524":"./guia/10c49524.wav?v=714aeb5d51a38d11","1ad6390f":"./guia/1ad6390f.wav?v=48371ef82c1e1d5b","1c36b373":"./guia/1c36b373.wav?v=ab81e82a5d97b6e1","1da3fd31":"./guia/1da3fd31.wav?v=139e13de719a689e","214de11":"./guia/214de11.wav?v=83dd863c234d7458","2b26188f":"./guia/2b26188f.wav?v=d951d438e205a8db","3b4affae":"./guia/3b4affae.wav?v=ecb5f0f23ae84d0d","5a7ace6":"./guia/5a7ace6.wav?v=43b1a9be4c04034d","5b0d18dc":"./guia/5b0d18dc.wav?v=4074bbe8e0544378","6b308cfa":"./guia/6b308cfa.wav?v=e733b18e2e02c985","72788c47":"./guia/72788c47.wav?v=5b0fee04b784db7f","781f6aae":"./guia/781f6aae.wav?v=3a6c4631c731d80a","87ab7253":"./guia/87ab7253.wav?v=06db96fa6601ff31","a77e28c1":"./guia/a77e28c1.wav?v=9b69c9fed9c17a4a","b29200d8":"./guia/b29200d8.wav?v=542ee7250a9a8c3a","becc669a":"./guia/becc669a.wav?v=89d2fecfbc5a815c","bed1e4d7":"./guia/bed1e4d7.wav?v=5bd52bac898f87d8","d0bafe55":"./guia/d0bafe55.wav?v=416d3532771ac04b","dac0510":"./guia/dac0510.wav?v=f161a7d471895c2e","dfc90068":"./guia/dfc90068.wav?v=f9f97086ac1f05b6","f6081033":"./guia/f6081033.wav?v=0e47771825be5eaf","fdaeccca":"./guia/fdaeccca.wav?v=d99a37eedf928a7d"}[voiceId(title+' '+text)];
  speaking=true;
  playVoice();
  // Lectura a 150 palabras por minuto y dos segundos para ubicar el control.
  const words=(title+' '+text).trim().split(/\s+/).length;
  const duration=Math.max(ms+2000,2000+words*400);
  el('guideProgress').style.transform='scaleX(0)';
  await wait(duration,null,t=>el('guideProgress').style.transform='scaleX('+(t*.97)+')');
  if(speaking)await wait(20000,()=>!speaking);
  speaking=false;voice.pause();
  el('guideProgress').style.transform='scaleX(1)';
  await wait(350);
 }
 const settled=()=>!transition&&!loadingSpot;
 help.onclick=async()=>{
  if(active||!ready||editing||!settled())return;
  measure.stop();
  active=true;paused=false;target=null;
  el('guidePause').textContent='Pausar';
  const panelOpen=!$('panel').hidden,height=$('cutHeight').value,cut=$('cutToggle').getAttribute('aria-pressed')==='true';
  document.body.classList.add('guiding');
  document.addEventListener('keydown',keys,true);
  mount();paint();closeSettings();$('closeMenu').click();
  try{
   if(mode==='pano')reset();
   await explain('Guía automática','Mirá cómo recorrer AXION. Podés pausar o salir en cualquier momento.',help,3100);
   await wait(3000,settled);
   $('home').click();target=null;await wait(3000,settled);
   await explain('Mover la cámara','Arrastrá con un dedo para girar. Con dos dedos desplazá el mapa sin perder de vista la estación.',null,3400);
   const offset=camera.position.clone().sub(controls.target);
   await wait(1700,null,t=>camera.position.copy(offset).applyAxisAngle(camera.up,.38*Math.sin(Math.PI*t)).add(controls.target));
   await explain('Acercar','Tocá + o separá dos dedos para acercarte.','plus',1800);$('plus').click();
   await explain('Alejar','Tocá − o juntá dos dedos para alejarte.','minus',1900);$('minus').click();
   await explain('Corte de la estación','Abrí las opciones para ver el interior de la estación.','settingsToggle');
   settingsToggle.click();
   await explain('Altura de corte','Activá el corte y deslizá el nivel para ocultar la parte superior.','cutToggle');
   setCut(true);target=$('cutHeight');
   await wait(1700,null,t=>{$('cutHeight').value=8-4.8*t;setCut(true);});
   await wait(1800);setCut(false);closeSettings();

   const spot=spots.find(s=>infoPoints.guidePoint(s.id)?.model)||spots.find(s=>infoPoints.guidePoint(s.id))||spots[0];
   if(spot){
    $('openMenu').click();
    await explain('Panoramas 360°','Elegí una vista del menú. También podés tocar los círculos rojos de la maqueta.',spot.button,3100);
    $(spot.button).click();$('closeMenu').click();target=null;
    if(await wait(15000,settled)&&mode==='pano'){
     await explain('Mirar alrededor','Arrastrá para mirar en cualquier dirección. Pellizcá para ajustar el zoom.',null);
     const point=infoPoints.guidePoint(activeSpot.id),start=yaw,base=pitch;
     const [x,y,z]=point?.direction||[0,0,-1],angle=Math.atan2(-x,-z)-start;
     await wait(1700,null,t=>{
      const k=t*t*(3-2*t);
      yaw=start+(point?Math.atan2(Math.sin(angle),Math.cos(angle))*k:.65*Math.sin(t*Math.PI));
      if(point)pitch=base+(Math.atan2(y,Math.hypot(x,z))-base)*k;
     });
     await wait(350);
     if(point?.button&&!point.button.hidden){
      await explain('Información','Tocá la i para abrir la ficha del producto.',point.button);
      point.button.click();mount();
      if($('imageDialog').open){
       await explain('Ficha del producto','En Proveedores podés consultar si hay proveedores cargados para este producto.','suppliers');
       if(!$('viewProduct').hidden){
        await explain('Modelo 3D','Cuando la ficha incluye un modelo, podés abrirlo acá.','viewProduct');
        $('viewProduct').click();target=null;
        await wait(9000,()=>$('productStage').querySelector('canvas'));
        if($('productStage').querySelector('canvas'))await explain('Explorá el producto','Arrastrá para girarlo y usá dos dedos para acercarlo.','productStage',3200);
       }
       await explain('Cerrar ficha','Cerrá la ficha para seguir explorando.','closeImage',1700);
       $('closeImage').click();mount();
      }
     }
     const link=document.querySelector('.panoramaLink:not([hidden])');
     if(link){await explain('Cambiar de vista','La flecha te lleva directamente a otro panorama.',link);link.click();await wait(10000,settled);}
    }
   }
   await explain('Inicio','La casita te devuelve a la vista inicial de la maqueta.','home');
   $('home').click();await wait(4000,settled);
   $('openMenu').click();
   await explain('Promociones vigentes','Tocá este botón para ver las ofertas vigentes.','promotions');
   $('promotions').click();mount();target=null;
   await wait(5000,()=>$('promoStage').querySelector('img,video')||$('promoStage').textContent!=='Cargando promociones…');
   if($('promoStage').querySelector('img,video')){
    await explain('Promociones vigentes','Deslizá hacia los lados o usá las flechas para pasar de una promoción a otra.',$('promoNext').disabled?'promoStage':'promoNext',4200);
    if(!$('promoNext').disabled){$('promoNext').click();await wait(2000);}
   }
   await explain('Volver','Cerrá con la cruz para volver al recorrido.','promoClose',1800);
   $('promoClose').click();mount();
   $('closeMenu').click();
   await explain('¡Listo!','Ya podés explorar por tu cuenta. Tocá el signo de pregunta para repetir la guía.',help,2800);
   help.classList.add('seen');
   try{localStorage.setItem('axion-guide-seen','1');}catch{}
  }catch(error){if(error!==stop)console.error(error);}
  finally{
   active=false;speaking=false;voice.pause();voice.removeAttribute('src');voice.load();cancelAnimationFrame(frame);layer.remove();
   document.removeEventListener('keydown',keys,true);
   for(const d of [$('imageDialog'),$('promoViewer')])if(d.open)d.close();
   closeSettings();$('cutHeight').value=height;setCut(cut);
   if(loadingSpot){loadingSpot=null;notice.hidden=true;}
   document.body.classList.remove('guiding');
   $(panelOpen?'openMenu':'closeMenu').click();help.focus({preventScroll:true});
  }
 };
}
installGuide();
