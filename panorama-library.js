import {sharedRecords,newId} from './shared-storage.js';
import * as THREE from 'three';

export function createPanoramaLibrary({authorize,getState,register}){
 const $=id=>document.getElementById(id);let busy=false;
 const panel=document.createElement('section');panel.id='panoramaLibrary';
 panel.innerHTML='<h3>Nuevos panoramas</h3><button id="showAddPanorama">+ Agregar panorama 360°</button><form id="addPanoramaForm" hidden><label for="newPanoramaName">Nombre</label><input id="newPanoramaName" maxlength="80" required placeholder="Ej. Sector de surtidores"><label for="newPanoramaFile">Imagen 360°</label><input id="newPanoramaFile" type="file" accept="image/jpeg,image/png,image/webp" required><p>Usá una imagen equirectangular completa (proporción 2:1). Después podés ubicar su punto en la maqueta y en los otros panoramas.</p><button id="saveNewPanorama" type="submit">Agregar al recorrido</button><button id="cancelNewPanorama" type="button">Cancelar</button></form><p id="newPanoramaStatus" role="status"></p>';
 $('nameEditor').before(panel);
 const database=Promise.resolve();
 database.catch(()=>{});
 async function store(method,value){return sharedRecords('panoramas',method,value);}
 async function prepare(record){const url=URL.createObjectURL(record.blob);try{const texture=await new THREE.TextureLoader().loadAsync(url);texture.colorSpace=THREE.SRGBColorSpace;return{...record,url,texture,pos:new THREE.Vector3().fromArray(record.position),yaw:0,rotation:-Math.PI/2,section:'Panoramas añadidos',button:`enter-${record.id}`};}catch(error){URL.revokeObjectURL(url);throw error;}}
 $('showAddPanorama').onclick=()=>{$('addPanoramaForm').hidden=false;$('newPanoramaName').focus();};
 $('cancelNewPanorama').onclick=()=>{if(!busy)$('addPanoramaForm').hidden=true;};
 $('addPanoramaForm').onsubmit=async event=>{
  event.preventDefault();if(busy||!await authorize())return;
  const state=getState();if(!state.editing||!state.ready||state.transition)return;
  const title=$('newPanoramaName').value.trim(),file=$('newPanoramaFile').files[0];
  if(!title||!file){$('newPanoramaStatus').textContent='Ingresá un nombre y elegí una imagen.';return;}
  if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>50*1024*1024){$('newPanoramaStatus').textContent='Usá JPG, PNG o WebP de hasta 50 MB.';return;}
  busy=true;$('saveNewPanorama').disabled=true;let spot;
  try{
   const preview=await createImageBitmap(file),ratio=preview.width/preview.height;preview.close();
   if(Math.abs(ratio-2)>.05)throw Error('La imagen debe ser un panorama completo de proporción 2:1.');
   const record={id:newId(),title,blob:file,position:state.spot.pos.clone().add(new THREE.Vector3(state.spot.id?3:0,0,0)).toArray()};
   spot=await prepare(record);
   if(!await authorize()||!getState().editing){spot.texture.dispose();URL.revokeObjectURL(spot.url);return;}
   await store('put',record);register(spot);$('addPanoramaForm').reset();$('addPanoramaForm').hidden=true;
   $('newPanoramaStatus').textContent='Panorama agregado y guardado en la PC. Ubicá su punto en la maqueta y los enlaces desde cada 360°.';
  }catch(error){if(spot){spot.texture.dispose();URL.revokeObjectURL(spot.url);}$('newPanoramaStatus').textContent=error.message.startsWith('La imagen')?error.message:'No se pudo cargar o guardar el panorama. Revisá la imagen y el espacio del navegador.';}
  finally{busy=false;$('saveNewPanorama').disabled=false;}
 };
 async function restore(){try{const records=await store('getAll');for(const record of records){try{if((record.blob instanceof Blob||typeof record.blob==='string')&&typeof record.title==='string'&&Array.isArray(record.position)&&record.position.length===3&&record.position.every(Number.isFinite))register(typeof record.blob==='string'?{...record,url:record.blob+'.thumb.webp',source:record.blob,pos:new THREE.Vector3().fromArray(record.position),yaw:0,rotation:-Math.PI/2,section:'Panoramas añadidos',button:'enter-'+record.id}:await prepare(record));}catch{$('newPanoramaStatus').textContent='No se pudo recuperar uno de los panoramas guardados.';}}}catch{$('newPanoramaStatus').textContent='No se pudo acceder a los panoramas guardados en este navegador.';}}
 async function replace(spot,file){
  if(busy)throw Error('Esperá a que termine la carga actual.');
  if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>50*1024*1024)throw Error('Usá JPG, PNG o WebP de hasta 50 MB.');
  busy=true;
  let next;
  try{
   const record={id:spot.id,title:spot.title,position:spot.pos.toArray(),blob:file};
   next=await prepare(record);
   const {width,height}=next.texture.image;
   if(Math.abs(width/height-2)>.05)throw Error('Elegí un panorama 360° de proporción 2:1.');
   if(!await authorize()||!getState().editing)throw Error('Volvé a ingresar al editor.');
   await store('put',record);
  }catch(error){
   if(next){next.texture.dispose();URL.revokeObjectURL(next.url);}
   throw error;
  }finally{busy=false;}
  const old=spot.texture,oldUrl=spot.url;
  Object.assign(spot,{texture:next.texture,url:next.url,blob:file});
  $(spot.button).querySelector('img').src=spot.url;
  spot.source=null;old?.dispose();URL.revokeObjectURL(oldUrl);
 }
 return{restore,replace};
}


