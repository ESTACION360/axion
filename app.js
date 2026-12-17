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
const $=id=>document.getElementById(id), scene=new THREE.Scene();scene.background=new THREE.Color('#eef0f2');
const mobile=matchMedia('(pointer:coarse)').matches||innerWidth<700;
const renderer=new THREE.WebGLRenderer({antialias:!mobile});
function resolution(){
 renderer.setPixelRatio(Math.min(devicePixelRatio,mobile?1.35:1.7,mobile?Math.sqrt(600000/(innerWidth*innerHeight)):Infinity));
}
resolution();renderer.setSize(innerWidth,innerHeight);renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.NoToneMapping;$('viewer').appendChild(renderer.domElement);
const camera=new THREE.PerspectiveCamera(48,innerWidth/innerHeight,.08,2000), controls=new OrbitControls(camera,renderer.domElement);controls.enableDamping=true;controls.dampingFactor=.09;controls.maxPolarAngle=Math.PI*.49;controls.minDistance=.6;controls.zoomToCursor=false;controls.enablePan=false;
// Fixed architectural face tones: no lights, shadows, textures or source materials.
const clayMaterial=new THREE.ShaderMaterial({
 side:THREE.DoubleSide,
 vertexShader:`varying vec3 vFaceNormal;
 void main(){
  vFaceNormal=normalize(normalMatrix*normal);
  gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);
 }`,
 uniforms:{environmentTone:{value:1},floorTone:{value:1},buildingAlpha:{value:1}},
 fragmentShader:`varying vec3 vFaceNormal;
 uniform float environmentTone;
 uniform float floorTone;
 uniform float buildingAlpha;
 void main(){
  // Luz fija en coordenadas de cámara, desde arriba y a la izquierda.
  vec3 n=normalize(vFaceNormal)*(gl_FrontFacing?1.0:-1.0);
  vec3 key=normalize(vec3(-0.55,0.78,0.65));
  float cosine=dot(n,key);
  float diffuse=max(cosine,0.0);
  float ambient=0.54+0.10*cosine;
  float albedo=1.0;
  if(floorTone<1.0){
   // La clasificación del piso sigue el eje vertical del modelo al orbitar.
   vec3 upView=viewMatrix[1].xyz;
   albedo=mix(1.0,floorTone/0.90,smoothstep(0.85,0.98,abs(dot(n,upView))));
  }
  float tone=environmentTone*albedo*(ambient+0.36*diffuse);
  gl_FragColor=vec4(vec3(tone*0.975,tone*0.987,tone),buildingAlpha);
  #include <colorspace_fragment>
 }`
});
// Losas y pavimentos de Axion. Line004 contiene varias mallas.
const floorNames=new Set(['Line004','Object002','Shape001','Shape002','Box021','Line007']);
const floorMaterial=clayMaterial.clone();
floorMaterial.uniforms.floorTone.value=0.745;
const environmentMaterial=clayMaterial.clone();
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
 environmentMaterial.uniforms.environmentTone.value=0.16+environmentLight.valueAsNumber*0.0084;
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
const roofObjects=[];let roofHidden=false;
$('roofToggle').onclick=()=>{
 roofHidden=!roofHidden;
 for(const roof of roofObjects)roof.visible=!roofHidden;
 $('roofToggle').textContent=roofHidden?'Mostrar techo':'Ocultar techo';
 $('roofToggle').setAttribute('aria-pressed',String(roofHidden));
 $('roofToggle').title=roofHidden?'Mostrar cubierta de chapa':'Ocultar cubierta de chapa';
};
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
   mesh.material=environmentMaterial;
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
   mesh.material=fading?building.material:environmentMaterial;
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
function illuminateSign(mesh){
 mesh.material=neonMaterial;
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
 halo.position.set(box.min.x+(canvas.width/2-pad)/scale,box.max.y+.001,box.min.z+(canvas.height/2-pad)/scale);
 halo.raycast=()=>{};
 mesh.add(halo);
}
function applyMaquetteStyle(root){
 root.updateMatrixWorld(true);
 const meshes=[];root.traverse(o=>{if(o.isMesh)meshes.push(o);});
 for(const o of meshes){
  let part=o;
  while(part && !floorNames.has(part.name) && !/^piso(?:[_. ]?\d+)?$/i.test(part.name))part=part.parent;
  o.material=part?floorMaterial:clayMaterial;o.castShadow=false;o.receiveShadow=false;
  if(!o.geometry.attributes.normal)o.geometry.computeVertexNormals();
 }
 prepareVisibility(meshes);
 if(mobile)root.traverse(o=>{if(o.matrixAutoUpdate){o.updateMatrix();o.matrixAutoUpdate=false;}});
 for(const mesh of meshes){
  if(mesh.name==='AleroGlow_core')mesh.material=neonMaterial;
  if(/^AleroGlow_(inner|outer)$/.test(mesh.name)){
   mesh.material=new THREE.MeshBasicMaterial({color:neonColor,transparent:true,
    opacity:mesh.name.endsWith('inner') ? 0.24 : 0.09,depthWrite:false});
   mesh.raycast=()=>{};
  }
 }
 for(const mesh of meshes)if(/^neon(?:[ _.\-]*\d+)?$/i.test(mesh.name))illuminateSign(mesh);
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
 <p>La cámara gira alrededor de la estación. Este límite controla cuánto podés alejarte.</p>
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
 controls.maxTargetRadius=0;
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
  homePos.copy(pos).sub(target).add(homeTarget);
 }catch{ $('homeStatus').textContent='Se usó el encuadre automático.'; }
}
async function saveHome(automatic){
 if(!editing||!ready||mode!=='model'||transition){
  $('homeStatus').textContent='Esperá a que termine el movimiento de la cámara.';return;
 }
 const position=(automatic?autoPos:camera.position).clone();
 const target=autoTarget.clone();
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
function addMarker(spot){
 const group=new THREE.Group();group.position.copy(spot.pos);
 const mat=new THREE.MeshBasicMaterial({color:0xef493f,depthTest:false});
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
const ray=new THREE.Raycaster(),mouse=new THREE.Vector2();
let panoramaGroups,decorativeTraffic;
let editor;
function ui(){
 if(mode==="pano"||mode==="model")releaseUnused();
 environmentPanel.hidden=mode!=='model';
 homePanel.hidden=mode!=='model';
 panoramaGroups?.sync();
 $('mobilePanoTitle').textContent=activeSpot.title;$('mobilePanoTitle').hidden=mode!=='pano';
 $('nameEditor').hidden=!spots.length;
 $('modelEditControls').hidden=!spots.length||mode!=='model';infoPoints.sync();panoramaLinks.sync();editor?.sync();
 if(mode!=='model'||!editing)transform.detach();else if(!transition)selectPoint(selectedSpot.id);
 if(editing){$('mode').textContent=mode==='pano'?'EDICIÓN · '+activeSpot.title.toUpperCase():'MODO EDICIÓN';$('hint').textContent=mode==='pano'?'Ubicá puntos 360° o agregá información sobre el panorama':'Seleccioná un punto y movelo con las flechas';for(const spot of spots)$(spot.button).classList.toggle('active',mode==='pano'&&spot===activeSpot);return;}const isPano=mode==='pano';$('mode').textContent=isPano?`${activeSpot.section} · ${activeSpot.title} · 360°`.toUpperCase():mode==='entering'?`ENTRANDO · ${activeSpot.title.toUpperCase()}…`:mode==='leaving'?'VOLVIENDO A LA MAQUETA…':'MAQUETA 3D';$('overview').classList.toggle('active',!isPano);for(const spot of spots)$(spot.button).classList.toggle('active',isPano&&spot===activeSpot);$('hint').textContent=isPano?'Arrastrá para mirar · Alejá más la vista para volver a la maqueta':'Doble clic o doble toque en un círculo rojo para entrar';}

function animateTo(end,target,duration,done){transition={start:performance.now(),duration,from:camera.position.clone(),to:end.clone(),q0:camera.quaternion.clone(),q1:new THREE.Quaternion(),done};const temp=camera.clone();temp.position.copy(end);temp.lookAt(target);transition.q1.copy(temp.quaternion);controls.enabled=false;}
const panoramaFade=document.createElement('div');panoramaFade.id='panoramaFade';panoramaFade.setAttribute('aria-hidden','true');document.body.append(panoramaFade);
function switchPanorama(spot){activeSpot=spot;panoPos.copy(spot.pos);camera.position.copy(panoPos);pano.position.copy(panoPos);pano.material.map=spot.texture;pano.material.needsUpdate=true;pano.rotation.y=spot.rotation;restoreView(spot);if(editing)nameField(spot.id);if(innerWidth<=650)$('closeMenu').click();ui();}
const notice=document.createElement('div');
notice.setAttribute('role','status');
notice.style.cssText='position:fixed;top:12%;left:50%;transform:translateX(-50%);background:#242a30;color:white;padding:10px 16px;border-radius:12px;z-index:8;pointer-events:none';
notice.hidden=true;document.body.append(notice);
let loadingSpot=null,noticeTimer;
function sourceFor(spot){return spot.source+(mobile?'.mobile.webp':'')}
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
function reset(){loadingSpot=null;notice.hidden=true;if(!ready||transition)return;if(mode==='pano'){leave(true);return;}animateTo(limitedHome(),homeTarget,1100,()=>{controls.target.copy(homeTarget);controls.enabled=true;controls.update();});}
function zoom(delta){if(!ready||transition)return;if(mode==='pano'){camera.fov=THREE.MathUtils.clamp(camera.fov+delta*5,40,100);camera.updateProjectionMatrix();if(delta>0&&camera.fov>=100){exitPull+=delta;if(exitPull>=3&&!editing)leave();}else exitPull=0;}else{const offset=camera.position.clone().sub(controls.target);offset.multiplyScalar(delta>0?1.17:.85).clampLength(controls.minDistance,controls.maxDistance);camera.position.copy(controls.target).add(offset);controls.update();}}
$('overview').onclick=()=>mode==='pano'?leave(true):reset();$('home').onclick=reset;$('plus').onclick=()=>zoom(-1);$('minus').onclick=()=>zoom(1);$('fullscreen').onclick=()=>{const p=document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen();p?.catch(()=>{});};$('closeMenu').onclick=()=>{$('panel').hidden=true;$('openMenu').hidden=false;if(editing)$('pointEditor').hidden=false;};$('openMenu').onclick=()=>{$('panel').hidden=false;$('openMenu').hidden=true;if(editing&&innerWidth<=650)$('pointEditor').hidden=true;};if(innerWidth<650)$('closeMenu').click();
renderer.domElement.addEventListener('wheel',e=>{if(mode==='pano'){e.preventDefault();zoom(Math.sign(e.deltaY));}},{passive:false});
const pointers=new Map();let pinch=0,down=null,lastMarkerTap=null;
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
renderer.domElement.addEventListener('pointerdown',e=>{pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});down={x:e.clientX,y:e.clientY,time:performance.now(),moved:false};renderer.domElement.setPointerCapture(e.pointerId);if(pointers.size===2){down=null;lastMarkerTap=null;const a=[...pointers.values()];pinch=Math.hypot(a[0].x-a[1].x,a[0].y-a[1].y);}});
renderer.domElement.addEventListener('pointermove',e=>{const old=pointers.get(e.pointerId);if(!old)return;if(down&&Math.hypot(e.clientX-down.x,e.clientY-down.y)>10)down.moved=true;pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});if(mode!=='pano')return;if(pointers.size===1){yaw-=(e.clientX-old.x)*.004;pitch=THREE.MathUtils.clamp(pitch-(e.clientY-old.y)*.004,-1.4,1.4);}else{const a=[...pointers.values()],d=Math.hypot(a[0].x-a[1].x,a[0].y-a[1].y);if(Math.abs(d-pinch)>7){zoom(d<pinch?1:-1);pinch=d;}}});
function release(e){
 pointers.delete(e.pointerId);
 const now=performance.now(),hit=hitsMarker(e);
 if(editing){if(down&&!down.moved){if(mode==='pano'&&infoPoints.hasPending())void infoPoints.placeAt(e);else if(hit)editor.inspect(hit.id);}down=null;return;}
 if(down&&!down.moved&&now-down.time<400&&hit){
  if(lastMarkerTap&&lastMarkerTap.id===hit.id&&now-lastMarkerTap.time<400&&Math.hypot(e.clientX-lastMarkerTap.x,e.clientY-lastMarkerTap.y)<32){lastMarkerTap=null;enter(hit.id);}
  else lastMarkerTap={id:hit.id,time:now,x:e.clientX,y:e.clientY};
 }else lastMarkerTap=null;
 down=null;
}
renderer.domElement.addEventListener('pointerup',release);renderer.domElement.addEventListener('pointercancel',e=>{pointers.delete(e.pointerId);down=null;lastMarkerTap=null;});
renderer.domElement.addEventListener('dblclick',e=>{if(editing||mode!=='model')return;const spot=hitsMarker(e);if(spot)enter(spot.id);});
window.addEventListener('resize',()=>{resolution();camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();renderer.setSize(innerWidth,innerHeight);});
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
   const path='./mobile.glb?v='+mobileVersion;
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
Promise.all([loadStation(modelURL,p=>{$('loadText').textContent=p.total?`Cargando maqueta · ${Math.round(p.loaded/p.total*100)}%`:`Cargando maqueta · ${(p.loaded/1048576).toFixed(1)} MB`;if(p.loaded===p.total)$('loadText').textContent='Preparando geometría 3D…';}),Promise.all(spots.map(s=>new THREE.TextureLoader().loadAsync(s.url)))]).then(async([gltf,textures])=>{model=gltf.scene;scene.add(model);applyMaquetteStyle(model);model.traverse(o=>{if(o.name.trim().toLowerCase()==='techo')roofObjects.push(o);});$('roofToggle').disabled=roofObjects.length===0;const box=new THREE.Box3().setFromObject(model),size=box.getSize(new THREE.Vector3());const stationBox=targets.length?new THREE.Box3().setFromPoints(targets):box;stationBox.getCenter(homeTarget);origin.pos.set(homeTarget.x,box.min.y+1.65,homeTarget.z);const d=Math.max(size.x,size.z)*1.02;const framing=Math.max(1,stationBox.getSize(new THREE.Vector3()).length);homePos.copy(homeTarget).add(new THREE.Vector3(.6,.75,.9).multiplyScalar(framing));loadHome();camera.position.copy(homePos);controls.target.copy(homeTarget);applyLimit(d*4);camera.far=Math.max(1000,d*12);camera.updateProjectionMatrix();controls.update();textures.forEach((texture,i)=>{texture.colorSpace=THREE.SRGBColorSpace;spots[i].texture=texture;});const texture=textures[0];pano=new THREE.Mesh(new THREE.SphereGeometry(80,64,40),new THREE.MeshBasicMaterial({map:texture||null,side:THREE.BackSide,transparent:true}));pano.scale.x=-1;pano.position.copy(panoPos);pano.rotation.y=-Math.PI/2;pano.visible=false;scene.add(pano);await panoramaLibrary.restore();ready=true;$('editToggle').disabled=false;mode='model';ui();minimumLogoTime.then(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>{const cover=$('loader');if(!cover.classList.contains('failed')){cover.classList.add('finished');setTimeout(preloadNext,1800);setTimeout(()=>cover.hidden=true,350);}})));const params=new URLSearchParams(location.search);if(params.has('edit')||params.get('editor')==='denied'){history.replaceState(null,'',location.pathname);$('editToggle').click();}}).catch(err=>{$('loader').classList.add('failed');$('loadText').textContent='No se pudo cargar el recorrido';$('loader').querySelector('p').textContent='Recargá la página para volver a intentarlo.';console.error(err);});
let lastFrame=0,lastDraw=0,movingUntil=0;
const lastCamera=new THREE.Matrix4();
function drawMobile(now){
 if(!mobile)return true;
 camera.updateMatrixWorld();
 if(!lastCamera.equals(camera.matrixWorld)){
  lastCamera.copy(camera.matrixWorld);
  movingUntil=now+1150;
 }
 if(!transition&&!editing&&now>movingUntil&&now-lastDraw<150)return false;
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
}if(t===1){const cb=transition.done;transition=null;if(pano)pano.material.opacity=1;cb();}}else if(mode==='pano'){camera.rotation.set(pitch,yaw,0,'YXZ');}else if(mode==='model'){controls.update();if(spots.length&&!loadingSpot&&!editing&&now-lastExit>2000&&camera.position.distanceToSquared(limitedHome())>0.0001){const nearest=spots.reduce((a,b)=>camera.position.distanceTo(a.pos)<camera.position.distanceTo(b.pos)?a:b);if(camera.position.distanceTo(nearest.pos)<4)enter(nearest.id);}}if(!drawMobile(now))return;for(const spot of spots)spot.ring.scale.setScalar(1+Math.sin(now*.002)*.06);decorativeTraffic?.update(now,mode==='model'&&!editing);updateVisibility(now);renderer.render(scene,camera);infoPoints.update();panoramaLinks.update();});




const settingsToggle=$('settingsToggle'),settingsPanel=$('toolbarActions');
function closeSettings(){settingsPanel.hidden=true;settingsToggle.setAttribute('aria-expanded','false');}
settingsToggle.onclick=()=>{settingsPanel.hidden=!settingsPanel.hidden;settingsToggle.setAttribute('aria-expanded',String(!settingsPanel.hidden));};
document.addEventListener('pointerdown',event=>{if(!event.target.closest('#settingsControl'))closeSettings();});
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&!settingsPanel.hidden){closeSettings();settingsToggle.focus();}});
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
