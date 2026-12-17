import {createEditor} from './editor.js';
import {createDecorativeTraffic} from './decorative-traffic.js';
import {createPanoramaGroups} from './panorama-groups.js';
import {sharedStorage,addMigration} from './shared-storage.js';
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
const renderer=new THREE.WebGLRenderer({antialias:true});renderer.setPixelRatio(Math.min(devicePixelRatio,1.7));renderer.setSize(innerWidth,innerHeight);renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.NoToneMapping;$('viewer').appendChild(renderer.domElement);
const camera=new THREE.PerspectiveCamera(48,innerWidth/innerHeight,.08,2000), controls=new OrbitControls(camera,renderer.domElement);controls.enableDamping=true;controls.dampingFactor=.09;controls.maxPolarAngle=Math.PI*.49;controls.minDistance=.6;controls.zoomToCursor=true;
// Fixed architectural face tones: no lights, shadows, textures or source materials.
const clayMaterial=new THREE.ShaderMaterial({
 side:THREE.DoubleSide,
 vertexShader:`varying vec3 vFaceNormal;
 void main(){
  vFaceNormal=normalize(normalMatrix*normal);
  gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);
 }`,
 uniforms:{floorTone:{value:1},buildingAlpha:{value:1}},
 fragmentShader:`varying vec3 vFaceNormal;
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
  float tone=albedo*(ambient+0.36*diffuse);
  gl_FragColor=vec4(vec3(tone*0.975,tone*0.987,tone),buildingAlpha);
  #include <colorspace_fragment>
 }`
});
// Losas y pavimentos de Axion. Line004 contiene varias mallas.
const floorNames=new Set(['Line004','Object002','Shape001','Shape002','Box021','Line007']);
const floorMaterial=clayMaterial.clone();
const floorKey='axion-floor-lightness-v1';
const floorPanel=document.createElement('section');
floorPanel.id='floorEditor';
floorPanel.innerHTML=`<label for="floorLight">Claridad del piso <output id="floorValue" for="floorLight"></output></label>
 <input id="floorLight" type="range" min="0" max="100" step="1">
 <div><span>Oscuro</span><span>Claro</span></div>
 <button type="button" id="floorReset">Restablecer tono</button>
 <p role="status" id="floorStatus"></p>`;
$('pointEditor').querySelector('.editorHeading').after(floorPanel);
const floorLight=$('floorLight');
function previewFloor(value){
 floorLight.value=value;
 $('floorValue').value=floorLight.value+' %';
 floorMaterial.uniforms.floorTone.value=0.345+floorLight.valueAsNumber*0.005;
}
const savedLight=Number(sharedStorage.getItem(floorKey)??60);
previewFloor(Number.isFinite(savedLight)?savedLight:60);
let floorWrites=Promise.resolve();
function saveFloor(){
 const value=floorLight.value;
 $('floorStatus').textContent='Guardando…';
 floorWrites=floorWrites.then(()=>sharedStorage.setItem(floorKey,value)).then(()=>{
  if(value===floorLight.value)$('floorStatus').textContent='Tono guardado.';
 }).catch(error=>{$('floorStatus').textContent=error.message;});
}
floorLight.oninput=()=>previewFloor(floorLight.value);
floorLight.onchange=saveFloor;
$('floorReset').onclick=()=>{previewFloor(60);saveFloor();};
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
const buildingMaterial=clayMaterial.clone();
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
  let group,key;
  for(let o=mesh;o;o=o.parent){
   const name=(o.userData.name||o.name).trim();
   if(/^edificio(?:$|[\s_.-]|\d)/i.test(name))group=o;
   if(Object.hasOwn(legacyBuildings,name))key=legacyBuildings[name];
  }
  key=group?.name||key;
  if(key){
   if(!buildings.has(key)){
    buildings.set(key,{parts:[],material:buildingMaterial.clone(),blocked:false,lastBlocked:-Infinity,fade:0});
   }
   const building=buildings.get(key);
   building.parts.push(mesh);
   mesh.material=building.material;
   // Mostrar solo la cara más cercana para que no se acumulen transparencias.
   const depth=new THREE.Mesh(mesh.geometry,buildingDepth);
   depth.raycast=()=>{};
   depth.renderOrder=-2;
   mesh.renderOrder=-1;
   mesh.add(depth);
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
let lastVisibility=0;
function updateVisibility(now){
 if(!buildings.size||mode!=='model')return;
 camera.updateMatrixWorld();
 view.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
 const changed=!previousView.equals(view);
 if(changed)previousView.copy(view);
 const dt=Math.min(0.05,(now-lastVisibility)/1000);
 lastVisibility=now;

 if(changed){
  let visible=0;
  for(const building of buildings.values())building.covered=0;
  for(const p of targets){
   projection.copy(p).applyMatrix4(view);
   if(Math.max(Math.abs(projection.x),Math.abs(projection.y),Math.abs(projection.z))>1)continue;
   visible++;
   direction.subVectors(p,camera.position);
   sight.far=direction.length()-0.05;
   sight.set(camera.position,direction.normalize());
   for(const building of buildings.values()){
    if(sight.intersectObjects(building.parts,false).length)building.covered++;
   }
  }
  for(const building of buildings.values()){
   building.blocked=visible>0 && building.covered/visible>=(building.blocked?0.14:0.18);
  }
 }
 for(const building of buildings.values()){
  if(building.blocked)building.lastBlocked=now;
  const hide=now-building.lastBlocked<180;
  building.fade=THREE.MathUtils.clamp(building.fade+(hide?1:-1)*dt/0.85,0,1);
  building.material.uniforms.buildingAlpha.value=1-0.9*THREE.MathUtils.smoothstep(building.fade,0,1);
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
floorPanel.before(homePanel);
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
function registerPanorama(spot){
 try{const names=JSON.parse(sharedStorage.getItem(nameKey)||'{}'),saved=JSON.parse(sharedStorage.getItem(positionKey)||'{}');if(typeof names[spot.id]==='string'&&names[spot.id].trim())spot.title=names[spot.id];const position=saved[spot.id];if(Array.isArray(position)&&position.length===3&&position.every(n=>Number.isFinite(n)&&Math.abs(n)<=500))spot.pos.fromArray(position);}catch{}
 spots.push(spot);addMarker(spot);
 for(const id of ['pointSelect','renameSelect']){const option=document.createElement('option');option.value=spot.id;option.textContent=spot.title;$(id).append(option);}
 let section=$('customPanoramaSection');if(!section){section=document.createElement('div');section.id='customPanoramaSection';section.className='section';const heading=document.createElement('p');heading.className='sectionTitle';heading.textContent='PANORAMAS AÑADIDOS';section.append(heading);$('mobileEditSlot').before(section);}
 const button=document.createElement('button');button.id=spot.button;button.className='panoCard';const image=document.createElement('img');image.src=spot.url;image.alt=spot.title;const label=document.createElement('span');label.append(document.createTextNode(spot.title));const small=document.createElement('small');small.textContent='Panorama 360°';label.append(small);button.append(image,label);button.onclick=()=>enter(spot.id);section.append(button);
 if(spots.length===1){activeSpot=selectedSpot=spot;panoPos.copy(spot.pos);nameField(spot.id);}
 if(editSnapshot)editSnapshot[spot.id]=spot.pos.toArray();if(ready)ui();
}
const panoramaLibrary=createPanoramaLibrary({authorize:()=>editorAuth.ensure(),getState:()=>({editing,ready,transition,spot:activeSpot}),register:registerPanorama});
const ray=new THREE.Raycaster(),mouse=new THREE.Vector2();
let panoramaGroups,decorativeTraffic;
let editor;
function ui(){
 floorPanel.hidden=mode!=='model';
 homePanel.hidden=mode!=='model';
 panoramaGroups?.sync();
 $('mobilePanoTitle').textContent=activeSpot.title;$('mobilePanoTitle').hidden=mode!=='pano';
 $('nameEditor').hidden=!spots.length;
 $('modelEditControls').hidden=!spots.length||mode!=='model';infoPoints.sync();panoramaLinks.sync();editor?.sync();
 if(mode!=='model'||!editing)transform.detach();else if(!transition)selectPoint(selectedSpot.id);
 if(editing){$('mode').textContent=mode==='pano'?'EDICIÓN · '+activeSpot.title.toUpperCase():'MODO EDICIÓN';$('hint').textContent=mode==='pano'?'Ubicá puntos 360° o agregá información sobre el panorama':'Seleccioná un punto y movelo con las flechas';for(const spot of spots)$(spot.button).classList.toggle('active',mode==='pano'&&spot===activeSpot);return;}const isPano=mode==='pano';$('mode').textContent=isPano?`${activeSpot.section} · ${activeSpot.title} · 360°`.toUpperCase():mode==='entering'?`ENTRANDO · ${activeSpot.title.toUpperCase()}…`:mode==='leaving'?'VOLVIENDO A LA MAQUETA…':'MAQUETA 3D';$('overview').classList.toggle('active',!isPano);for(const spot of spots)$(spot.button).classList.toggle('active',isPano&&spot===activeSpot);$('hint').textContent=isPano?'Arrastrá para mirar · Alejá más la vista para volver a la maqueta':'Doble clic o doble toque en un círculo rojo para entrar';}

function animateTo(end,target,duration,done){transition={start:performance.now(),duration,from:camera.position.clone(),to:end.clone(),q0:camera.quaternion.clone(),q1:new THREE.Quaternion(),done};const temp=camera.clone();temp.position.copy(end);temp.lookAt(target);transition.q1.copy(temp.quaternion);controls.enabled=false;}
const panoramaFade=document.createElement('div');panoramaFade.id='panoramaFade';panoramaFade.setAttribute('aria-hidden','true');document.body.append(panoramaFade);
function switchPanorama(spot){activeSpot=spot;panoPos.copy(spot.pos);camera.position.copy(panoPos);pano.position.copy(panoPos);pano.material.map=spot.texture;pano.material.needsUpdate=true;pano.rotation.y=spot.rotation;yaw=spot.yaw;pitch=0;camera.rotation.set(pitch,yaw,0,'YXZ');camera.fov=78;camera.updateProjectionMatrix();exitPull=0;if(editing)nameField(spot.id);if(innerWidth<=650)$('closeMenu').click();ui();}
function enter(id=activeSpot.id){

 if(!ready||transition)return;
 const spot=spots.find(s=>s.id===id);if(!spot)return;
 if(mode==='pano'){
  if(spot===activeSpot)return;
  transition={fadeTarget:spot,start:performance.now(),duration:matchMedia('(prefers-reduced-motion: reduce)').matches?120:700,switched:false};panoramaFade.style.pointerEvents='auto';return;
 }
 if(mode!=='model')return;
 activeSpot=spot;if(editing)nameField(spot.id);if(innerWidth<=650)$('closeMenu').click();panoPos.copy(spot.pos);lookDir.set(-Math.sin(spot.yaw),0,-Math.cos(spot.yaw));
 pano.position.copy(panoPos);pano.material.map=spot.texture;pano.material.needsUpdate=true;pano.rotation.y=spot.rotation;pano.material.opacity=0;
 mode='entering';ui();const end=panoPos.clone();animateTo(end,end.clone().add(lookDir),1900,()=>{mode='pano';model.visible=false;marker.visible=false;pano.visible=true;camera.position.copy(panoPos);yaw=spot.yaw;pitch=0;camera.fov=78;camera.updateProjectionMatrix();exitPull=0;ui();});
}
function leave(full=false,next=null){if(!ready||transition)return;if(mode==='model'){if(full)reset();return;}if(mode!=='pano')return;mode='leaving';ui();pano.visible=true;pano.material.opacity=1;model.visible=true;marker.visible=true;camera.fov=48;camera.updateProjectionMatrix();const dest=full?homePos:panoPos.clone().add(new THREE.Vector3(8,10,13));const target=full?homeTarget:panoPos;animateTo(dest,target,1600,()=>{pano.visible=false;mode='model';controls.target.copy(target);controls.enabled=true;controls.update();lastExit=performance.now();ui();if(next)enter(next);});}
function reset(){if(!ready||transition)return;if(mode==='pano'){leave(true);return;}animateTo(homePos,homeTarget,1100,()=>{controls.target.copy(homeTarget);controls.enabled=true;controls.update();});}
function zoom(delta){if(!ready||transition)return;if(mode==='pano'){camera.fov=THREE.MathUtils.clamp(camera.fov+delta*5,40,100);camera.updateProjectionMatrix();if(delta>0&&camera.fov>=100){exitPull+=delta;if(exitPull>=3&&!editing)leave();}else exitPull=0;}else{const offset=camera.position.clone().sub(controls.target);offset.multiplyScalar(delta>0?1.17:.85);camera.position.copy(controls.target).add(offset);controls.update();}}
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
renderer.domElement.addEventListener('dblclick',e=>{if(editing||mode!=='model')return;const spot=hitsMarker(e);if(spot){enter(spot.id);return;}mouse.set(e.clientX/innerWidth*2-1,-e.clientY/innerHeight*2+1);ray.setFromCamera(mouse,camera);const hit=ray.intersectObject(model,true)[0];if(hit){controls.target.copy(hit.point);controls.update();}});
window.addEventListener('resize',()=>{camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();renderer.setSize(innerWidth,innerHeight);});
async function loadStation(url,progress){
 const response=await fetch(url,{method:'HEAD'});
 if(response.status!==404)return new GLTFLoader().loadAsync(url,progress);
 const ground=new THREE.Mesh(new THREE.BoxGeometry(36,.1,24),new THREE.MeshBasicMaterial());
 ground.position.y=-.05;
 document.querySelector('.panelNote').textContent='Plantilla vacía. Guardá tu maqueta como public/model.glb y recargá la página. Para agregar panoramas, abrí Ajustes y activá el modo edición.';
 return {scene:new THREE.Group().add(ground)};
}
Promise.all([loadStation('./model.glb',p=>{$('loadText').textContent=p.total?`Cargando maqueta · ${Math.round(p.loaded/p.total*100)}%`:`Cargando maqueta · ${(p.loaded/1048576).toFixed(1)} MB`;if(p.loaded===p.total)$('loadText').textContent='Preparando geometría 3D…';}),Promise.all(spots.map(s=>new THREE.TextureLoader().loadAsync(s.url)))]).then(async([gltf,textures])=>{model=gltf.scene;scene.add(model);applyMaquetteStyle(model);model.traverse(o=>{if(o.name.trim().toLowerCase()==='techo')roofObjects.push(o);});$('roofToggle').disabled=roofObjects.length===0;const box=new THREE.Box3().setFromObject(model),size=box.getSize(new THREE.Vector3());box.getCenter(homeTarget);origin.pos.set(homeTarget.x,box.min.y+1.65,homeTarget.z);const d=Math.max(size.x,size.z)*1.02;homePos.copy(homeTarget).add(new THREE.Vector3(d*.6,d*.75,d*.9));loadHome();camera.position.copy(homePos);controls.target.copy(homeTarget);controls.maxDistance=d*4;camera.far=Math.max(1000,d*12);camera.updateProjectionMatrix();controls.update();textures.forEach((texture,i)=>{texture.colorSpace=THREE.SRGBColorSpace;spots[i].texture=texture;});const texture=textures[0];pano=new THREE.Mesh(new THREE.SphereGeometry(80,64,40),new THREE.MeshBasicMaterial({map:texture||null,side:THREE.BackSide,transparent:true}));pano.scale.x=-1;pano.position.copy(panoPos);pano.rotation.y=-Math.PI/2;pano.visible=false;scene.add(pano);await panoramaLibrary.restore();ready=true;$('editToggle').disabled=false;mode='model';ui();minimumLogoTime.then(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>{const cover=$('loader');if(!cover.classList.contains('failed')){cover.classList.add('finished');setTimeout(()=>cover.hidden=true,350);}})));const params=new URLSearchParams(location.search);if(params.has('edit')||params.get('editor')==='denied'){history.replaceState(null,'',location.pathname);$('editToggle').click();}}).catch(err=>{$('loader').classList.add('failed');$('loadText').textContent='No se pudo cargar el recorrido';$('loader').querySelector('p').textContent='Recargá la página para volver a intentarlo.';console.error(err);});
renderer.setAnimationLoop(()=>{const now=performance.now();if(transition?.fadeTarget){const t=Math.min((now-transition.start)/transition.duration,1);panoramaFade.style.opacity=String(Math.sin(t*Math.PI));if(t>=.5&&!transition.switched){transition.switched=true;switchPanorama(transition.fadeTarget);}if(t===1){transition=null;panoramaFade.style.opacity='0';panoramaFade.style.pointerEvents='none';}}else if(transition){const t=Math.min((now-transition.start)/transition.duration,1),s=t*t*(3-2*t);camera.position.lerpVectors(transition.from,transition.to,s);camera.quaternion.slerpQuaternions(transition.q0,transition.q1,s);if(mode==='leaving'){pano.material.opacity=Math.max(0,1-t/.4);}if(mode==='entering'&&t>.78){pano.visible=true;pano.material.opacity=(t-.78)/.22;}if(t===1){const cb=transition.done;transition=null;if(pano)pano.material.opacity=1;cb();}}else if(mode==='pano'){camera.rotation.set(pitch,yaw,0,'YXZ');}else if(mode==='model'){controls.update();if(spots.length&&!editing&&now-lastExit>2000&&camera.position.distanceToSquared(homePos)>0.0001){const nearest=spots.reduce((a,b)=>camera.position.distanceTo(a.pos)<camera.position.distanceTo(b.pos)?a:b);if(camera.position.distanceTo(nearest.pos)<4)enter(nearest.id);}}for(const spot of spots)spot.ring.scale.setScalar(1+Math.sin(now*.002)*.06);decorativeTraffic?.update(now,mode==='model'&&!editing);updateVisibility(now);renderer.render(scene,camera);infoPoints.update();panoramaLinks.update();});




const settingsToggle=$('settingsToggle'),settingsPanel=$('toolbarActions');
function closeSettings(){settingsPanel.hidden=true;settingsToggle.setAttribute('aria-expanded','false');}
settingsToggle.onclick=()=>{settingsPanel.hidden=!settingsPanel.hidden;settingsToggle.setAttribute('aria-expanded',String(!settingsPanel.hidden));};
document.addEventListener('pointerdown',event=>{if(!event.target.closest('#settingsControl'))closeSettings();});
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&!settingsPanel.hidden){closeSettings();settingsToggle.focus();}});
$('editToggle').addEventListener('click',closeSettings);






panoramaGroups=createPanoramaGroups({spots,authorize:()=>editorAuth.ensure(),getState:()=>({editing,spot:activeSpot}),onChanged:()=>ui()});






editor=createEditor({spots,state:()=>({editing,mode,spot:activeSpot}),select:selectPoint,preview:()=>setEditing(false),restore:()=>setEditing(true),authorize:()=>editorAuth.ensure()});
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
