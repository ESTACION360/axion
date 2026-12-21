import {modelField,uploadModel,createProductView} from './product-view.js';
import {sharedRecords,newId} from './shared-storage.js';
import * as THREE from 'three';
export function createInfoPoints({camera,canvas,getState,authorize=async()=>false}){
 const $=id=>document.getElementById(id),records=new Map(),buttons=new Map(),urls=new Map();let dragging=null,creationAnchor=null,suppressClickUntil=0;let pending=null,busy=false,db=null,dbError=false,selected=null,returnFocus=null;
 const status=t=>$('infoStatus').textContent=t;
 const linkLabel=document.createElement('label');linkLabel.htmlFor='infoLink';linkLabel.textContent='Enlace de la imagen (opcional)';
 const linkInput=document.createElement('input');linkInput.id='infoLink';linkInput.type='url';linkInput.placeholder='https://…';linkInput.maxLength=2048;$('placeInfo').before(linkLabel,linkInput);
 const supplierInput=linkInput.cloneNode();
 supplierInput.id='infoSupplierLink';
 const supplierLabel=document.createElement('label');
 supplierLabel.htmlFor=supplierInput.id;
 supplierLabel.textContent='Enlace de proveedores (opcional)';
 $('placeInfo').before(supplierLabel,supplierInput);
 const imageLink=document.createElement('a');imageLink.id='infoImageLink';imageLink.target='_blank';imageLink.rel='noopener noreferrer';$('infoImage').before(imageLink);imageLink.append($('infoImage'));
 function validLink(value){if(!value.trim())return '';const parsed=new URL(value.trim());if(!['http:','https:'].includes(parsed.protocol)||parsed.username||parsed.password)throw Error('Usá un enlace que empiece con https:// o http://.');return parsed.href;}
 function showImageLink(record){let link='';try{link=validLink(record.link||'');}catch{}if(link){imageLink.href=link;imageLink.title='Abrir enlace de '+record.title+' en una nueva pestaña';}else{imageLink.removeAttribute('href');imageLink.removeAttribute('title');}}
 function linkEditor(record,key='link'){
  const supplier=key==='supplierLink';
  const editor=document.createElement('div'),label=document.createElement('label');
  const input=linkInput.cloneNode(),save=document.createElement('button'),feedback=document.createElement('small');
  editor.className='infoLinkEditor';
  input.id=key+'-'+record.id;
  input.value=record[key]||'';
  label.htmlFor=input.id;
  label.textContent=supplier?'Enlace de proveedores':'Enlace de la imagen';
  save.type='button';
  save.textContent=supplier?'Guardar enlace de proveedores':'Guardar enlace';
  feedback.setAttribute('role','status');
  input.oninput=()=>feedback.textContent='';
  save.onclick=async()=>{
   if(busy||!getState().editing||!await authorize())return;
   let link;
   try{link=validLink(input.value);}catch{feedback.textContent='Ingresá una dirección http:// o https:// válida.';return;}
   busy=save.disabled=input.disabled=true;
   try{
    const next={...records.get(record.id),[key]:link};
    await transaction('put',next);
    records.set(record.id,next);
    if(selected===record.id&&!supplier)showImageLink(next);
    input.value=link;
    feedback.textContent=link?'Enlace guardado.':'Enlace quitado.';
   }catch{feedback.textContent='No se pudo guardar el enlace.';}
   finally{busy=save.disabled=input.disabled=false;}
  };
  editor.append(label,input,save,feedback);
  return editor;
 }

 const showProduct=createProductView($('imageDialog'));
 const field=modelField('Modelo 3D opcional · FBX hasta 50 MB');
 $('placeInfo').before(field.label);
 function modelEditor(record){
  const editor=document.createElement('div');editor.className='infoLinkEditor';
  const {input,label}=modelField(record.model?'Reemplazar '+record.model.name:'Agregar modelo FBX (opcional)');
  const remove=document.createElement('button'),feedback=document.createElement('p');
  remove.textContent='Quitar modelo';remove.hidden=!record.model;
  feedback.setAttribute('role','status');
  async function updateModel(file){
   if(busy||!getState().editing||!await authorize())return;
   busy=true;input.disabled=remove.disabled=true;feedback.textContent='Guardando…';
   try{
    const model=await uploadModel(file);
    const next={...records.get(record.id),model};
    await transaction('put',next);records.set(record.id,next);
    label.firstChild.textContent=model?'Reemplazar '+model.name:'Agregar modelo FBX (opcional)';
    remove.hidden=!model;feedback.textContent=model?'Modelo guardado.':'Modelo quitado.';
   }catch(error){feedback.textContent=error.message;}
   finally{busy=false;input.value='';input.disabled=remove.disabled=false;}
  }
  input.onchange=()=>{if(input.files.length)updateModel(input.files[0]);};
  remove.onclick=()=>updateModel(null);
  editor.append(label,remove,feedback);return editor;
 }
 async function transaction(method,value){return sharedRecords('points',method,value);}
 function url(record){if(typeof record.blob==='string')return record.blob;if(!urls.has(record.id))urls.set(record.id,URL.createObjectURL(record.blob));return urls.get(record.id);}
 function openImage(record){selected=record.id;showProduct(record);showImageLink(record);returnFocus=document.activeElement;$('infoImage').src=url(record);$('imageTitle').textContent=record.title;showSuppliers(false);$('imageDialog').showModal();}
 $('closeImage').onclick=()=>$('imageDialog').close();$('imageDialog').addEventListener('close',()=>returnFocus?.focus());
 function showSuppliers(open){
  $('supplierPanel').hidden=!open;
  $('suppliers').setAttribute('aria-expanded',String(open));
 }
 $('suppliers').onclick=()=>{
  let url='';
  try{url=validLink(records.get(selected)?.supplierLink||'');}catch{}
  if(url)window.open(url,'_blank','noopener,noreferrer');
  else showSuppliers($('supplierPanel').hidden);
 };
 $('viewProduct').addEventListener('click',()=>showSuppliers(false));
 function cancel(){pending=null;creationAnchor=null;$('placeInfo').textContent='Cargar imagen y colocar punto';$('cancelPlacement').hidden=true;canvas.classList.remove('placing');status('Elegí una imagen y después marcá el elemento en el panorama.');}
 $('cancelPlacement').onclick=cancel;window.addEventListener('keydown',e=>{if(e.key==='Escape'&&pending)cancel();});
 function arm(data){pending=data;$('cancelPlacement').hidden=false;canvas.classList.add('placing');status('Hacé clic o tocá el elemento del panorama. Podés arrastrar la vista para buscarlo.');}
 function sync(){const s=getState();$('infoScene').textContent=s.mode==='pano'?s.spot.title:'Entrá a un panorama desde el menú para agregar información.';$('infoForm').hidden=s.mode!=='pano';if(pending&&(s.mode!=='pano'||pending.sceneId!==s.spot.id||!s.editing))cancel();if(creationAnchor&&(s.mode!=='pano'||!s.editing||s.spot.id!==creationAnchor.sceneId))cancel();if(dragging&&(s.mode!=='pano'||!s.editing||s.spot.id!==dragging.record.sceneId))cancelDrag();renderList();}

 const form=$('infoForm'), composer=document.createElement('details');
 composer.id='productComposer';
 composer.innerHTML='<summary>+ Nuevo producto</summary>';
 while(form.firstChild&&form.firstChild!==$('infoList'))composer.append(form.firstChild);
 const search=document.createElement('input');
 search.type='search';search.placeholder='Buscar producto';search.setAttribute('aria-label','Buscar producto');
 form.prepend(composer,$('infoStatus'),search);
 let editingProduct=null;
 search.oninput=()=>{editingProduct=null;renderList()};
 function inspectProduct(id){
  editingProduct=id;composer.open=false;
  form.dispatchEvent(new Event('productselect',{bubbles:true}));renderList();
 }
 function productDetail(record){
  const back=document.createElement('button'),preview=document.createElement('button'),img=document.createElement('img');
  back.textContent='‹ Todos los productos';back.onclick=()=>inspectProduct(null);
  img.src=url(record);img.alt=record.title;preview.className='productThumb';preview.append(img,document.createTextNode('Previsualizar ficha'));
  preview.onclick=()=>openImage(records.get(record.id));
  const title=document.createElement('input'),replace=document.createElement('input'),save=document.createElement('button');
  title.value=record.title;title.maxLength=100;title.setAttribute('aria-label','Nombre del producto');
  replace.type='file';replace.accept='image/jpeg,image/png,image/webp,image/gif';
  save.textContent='Guardar nombre';
  replace.setAttribute('aria-label','Reemplazar imagen');
  const feedback=document.createElement('p');
  feedback.setAttribute('role','status');
  feedback.textContent='La imagen se guarda automáticamente al elegirla.';
  replace.onchange=()=>{if(replace.files[0])persist(replace.files[0])};
  save.onclick=()=>persist(null);
  async function persist(file){
   replace.value='';
   if(busy){feedback.textContent='Esperá a que termine el guardado y volvé a intentar.';return}
   if(file&&(!replace.accept.split(',').includes(file.type)||file.size>20*1024*1024)){
    feedback.textContent='Usá JPG, PNG, WebP o GIF de hasta 20 MB.';return;
   }
   if(!file&&!title.value.trim()){feedback.textContent='Indicá un nombre.';return}
   busy=replace.disabled=save.disabled=true;
   let temporary;
   try{
    if(!await authorize()||!getState().editing)throw Error();
    const old=records.get(record.id);
    if(file){
     temporary=URL.createObjectURL(file);
     img.src=temporary;
     preview.disabled=true;
     feedback.textContent='Guardando imagen…';
     await img.decode();
    }
    const next=file?{...old,blob:file}:{...old,title:title.value.trim()};
    await transaction('put',next);records.set(next.id,next);
    if(file){
     const previous=urls.get(next.id);
     urls.set(next.id,temporary);temporary=null;
     if(selected===next.id)$('infoImage').src=url(next);
     if(previous)URL.revokeObjectURL(previous);
     if(!img.isConnected)renderList();
    }
    const b=buttons.get(next.id);if(b){b.title=next.title;b.setAttribute('aria-label',next.title)}
    feedback.textContent=file?'Imagen actualizada y guardada.':'Nombre guardado.';
    status(feedback.textContent);
   }catch{
    if(temporary){img.src=url(records.get(record.id));URL.revokeObjectURL(temporary)}
    feedback.textContent='No se pudo guardar. Se conserva la ficha anterior.';
    status(feedback.textContent);
   }finally{busy=preview.disabled=replace.disabled=save.disabled=false}
  }
  $('infoList').append(back,preview,title,save,'Reemplazar imagen',replace,feedback);
 }
 function renderList(){const state=getState();$('infoList').replaceChildren();if(!state.editing||state.mode!=='pano')return;if(records.get(editingProduct)?.sceneId!==state.spot.id)editingProduct=null;
 search.hidden=composer.hidden=!!editingProduct;
 let count=0;for(const record of records.values()){if(record.sceneId!==state.spot.id)continue;if(editingProduct&&record.id!==editingProduct)continue;
 if(!editingProduct&&!record.title.toLowerCase().includes(search.value.trim().toLowerCase()))continue;
 count++;const row=document.createElement('div');row.className='infoRow';const name=document.createElement('button');name.className='infoName';name.textContent=record.title;name.title='Previsualizar imagen';name.title='Editar ficha';name.onclick=()=>inspectProduct(record.id);
 if(!editingProduct){
  const thumbnail=document.createElement('img');thumbnail.loading='lazy';thumbnail.src=typeof record.blob==='string'?record.blob+'?size=thumb':url(record);thumbnail.alt='';name.prepend(thumbnail);
  const view=document.createElement('button');view.textContent='Ver';view.onclick=()=>openImage(records.get(record.id));
  row.append(name,view);$('infoList').append(row);continue;
 }
 productDetail(record);const move=document.createElement('button');move.textContent='Mover';move.onclick=()=>arm({sceneId:record.sceneId,record});const remove=document.createElement('button');remove.textContent='Eliminar';remove.onclick=async()=>{if(!await authorize()||!confirm('¿Eliminar esta ficha del recorrido?'))return;if(busy)return;busy=true;try{await transaction('delete',record.id);records.delete(record.id);buttons.get(record.id)?.remove();buttons.delete(record.id);if(urls.has(record.id)){URL.revokeObjectURL(urls.get(record.id));urls.delete(record.id);}if(pending?.record?.id===record.id)cancel();renderList();status('Punto eliminado.');}catch{status('No se pudo eliminar. Intentá nuevamente.');}finally{busy=false;}};row.append(remove);$('infoList').append(linkEditor(record),linkEditor(record,'supplierLink'),modelEditor(record),row);}if(!count){const p=document.createElement('p');p.textContent='Todavía no hay puntos en este panorama.';$('infoList').append(p);}}
 $('placeInfo').onclick=async()=>{if(!await authorize())return;if(busy)return;const state=getState(),file=$('infoFile').files[0];if(state.mode!=='pano'||!state.editing)return;if(!file){status('Primero cargá una imagen.');return;}if(!['image/jpeg','image/png','image/webp','image/gif'].includes(file.type)){status('Usá una imagen JPG, PNG, WebP o GIF.');return;}if(file.size>20*1024*1024){status('La imagen debe pesar menos de 20 MB.');return;}let link,supplierLink;try{link=validLink($('infoLink').value);supplierLink=validLink(supplierInput.value);}catch(error){status(error.message);return;}busy=true;$('placeInfo').disabled=true;try{const preview=await createImageBitmap(file);preview.close();if(!getState().editing||getState().mode!=='pano'||getState().spot.id!==state.spot.id)return;arm({sceneId:state.spot.id,modelFile:field.input.files[0],blob:file,link,supplierLink,title:$('infoTitle').value.trim()||file.name.replace(/\.[^.]+$/,'')});if(creationAnchor?.sceneId===state.spot.id){pending.direction=creationAnchor.direction;busy=false;await placeAt({clientX:0,clientY:0});}}catch{status('No se pudo abrir la imagen o acceder al guardado local. Probá otra imagen.');}finally{busy=false;$('placeInfo').disabled=dbError;}};
 async function placeAt(event){if(!await authorize())return false;if(!pending||busy)return false;const state=getState();if(state.mode!=='pano'||!state.editing)return false;const rect=canvas.getBoundingClientRect(),ndc=new THREE.Vector2((event.clientX-rect.left)/rect.width*2-1,1-(event.clientY-rect.top)/rect.height*2),ray=new THREE.Raycaster();camera.updateMatrixWorld();ray.setFromCamera(ndc,camera);const task=pending;const record=task.record?{...records.get(task.record.id),direction:task.direction||ray.ray.direction.toArray()}:{id:newId(),sceneId:task.sceneId,title:task.title,blob:task.blob,link:task.link||'',supplierLink:task.supplierLink||'',direction:task.direction||ray.ray.direction.toArray()};busy=true;try{if(task.modelFile){status('Guardando modelo…');record.model=await uploadModel(task.modelFile);}await transaction('put',record);records.set(record.id,record);pending=null;creationAnchor=null;$('placeInfo').textContent='Cargar imagen y colocar punto';$('cancelPlacement').hidden=true;canvas.classList.remove('placing');if(!task.record){field.input.value='';$('infoFile').value='';$('infoTitle').value='';$('infoLink').value='';supplierInput.value='';}composer.open=false;search.value='';renderList();status('Punto guardado en la PC.');}catch(error){status(error.message);}finally{busy=false;}return true;}
 function directionAt(x,y){const rect=canvas.getBoundingClientRect(),ray=new THREE.Raycaster();camera.updateMatrixWorld();ray.setFromCamera(new THREE.Vector2((x-rect.left)/rect.width*2-1,1-(y-rect.top)/rect.height*2),camera);return ray.ray.direction.toArray();}
 function cancelDrag(){if(!dragging)return;const task=dragging;dragging=null;task.button.classList.remove('dragging');if(task.button.hasPointerCapture(task.pointer))task.button.releasePointerCapture(task.pointer);}
 function wireHotspot(button,id){
  button.onclick=()=>{if(performance.now()>suppressClickUntil&&!dragging)getState().editing?inspectProduct(id):openImage(records.get(id));};
  button.addEventListener('pointerdown',event=>{const s=getState(),record=records.get(id);if(!s.editing||s.mode!=='pano'||busy||dragging||event.button!==0)return;event.preventDefault();event.stopPropagation();cancel();const rect=canvas.getBoundingClientRect();dragging={record,pointer:event.pointerId,button,x:event.clientX,y:event.clientY,offsetX:event.clientX-rect.left-parseFloat(button.style.left),offsetY:event.clientY-rect.top-parseFloat(button.style.top),direction:null};button.setPointerCapture(event.pointerId);button.classList.add('dragging');});
  button.addEventListener('pointermove',event=>{if(dragging?.button!==button||dragging.pointer!==event.pointerId)return;if(Math.hypot(event.clientX-dragging.x,event.clientY-dragging.y)<4&&!dragging.direction)return;const rect=canvas.getBoundingClientRect();dragging.direction=directionAt(THREE.MathUtils.clamp(event.clientX-dragging.offsetX,rect.left+18,rect.right-18),THREE.MathUtils.clamp(event.clientY-dragging.offsetY,rect.top+18,rect.bottom-18));});
  button.addEventListener('pointerup',async event=>{if(dragging?.button!==button||dragging.pointer!==event.pointerId)return;const task=dragging;cancelDrag();if(!task.direction)return;suppressClickUntil=performance.now()+800;busy=true;try{if(!await authorize())return;const s=getState();if(!s.editing||s.mode!=='pano'||s.spot.id!==task.record.sceneId)return;const next={...task.record,direction:task.direction};await transaction('put',next);records.set(id,next);status('Nueva posición guardada automáticamente en la PC.');}catch{status('No se pudo guardar. Se conserva la posición anterior.');}finally{busy=false;}});
  button.addEventListener('pointercancel',cancelDrag);button.addEventListener('lostpointercapture',()=>{if(dragging?.button===button)cancelDrag();});
 }
 canvas.addEventListener('contextmenu',async event=>{const s=getState();if(!s.editing||s.mode!=='pano'||busy)return;event.preventDefault();const direction=directionAt(event.clientX,event.clientY);if(!await authorize())return;const current=getState();if(!current.editing||current.mode!=='pano'||current.spot.id!==s.spot.id)return;cancel();creationAnchor={sceneId:s.spot.id,direction};$('pointEditor').hidden=false;$('infoForm').hidden=false;inspectProduct(null);composer.open=true;$('infoTitle').focus();$('placeInfo').textContent='Crear punto en la ubicación elegida';$('cancelPlacement').hidden=false;status('Ubicación elegida con clic derecho. Ingresá un nombre, cargá una imagen y pulsá Crear punto.');});
 window.addEventListener('keydown',event=>{if(event.key==='Escape'){cancelDrag();if(creationAnchor)cancel();}});
 function update(){const state=getState();for(const record of records.values()){let b=buttons.get(record.id);if(!b){b=document.createElement('button');b.className='infoHotspot';b.textContent='i';b.setAttribute('aria-label',record.title);b.title=record.title;wireHotspot(b,record.id);$('infoLayer').append(b);buttons.set(record.id,b);}if(state.mode!=='pano'||record.sceneId!==state.spot.id){b.hidden=true;continue;}const world=new THREE.Vector3().fromArray(dragging?.record.id===record.id&&dragging.direction?dragging.direction:record.direction).multiplyScalar(50).add(camera.position),p=world.project(camera);b.hidden=p.z< -1||p.z>1||Math.abs(p.x)>1.05||Math.abs(p.y)>1.05;if(!b.hidden){b.style.left=`${(p.x+1)*canvas.clientWidth/2}px`;b.style.top=`${(1-p.y)*canvas.clientHeight/2}px`;}}}
 transaction('getAll').then(list=>{for(const r of list){if((r.blob instanceof Blob||typeof r.blob==='string')&&Array.isArray(r.direction)&&r.direction.length===3&&r.direction.every(Number.isFinite))records.set(r.id,r);}sync();}).catch(()=>{dbError=true;$('placeInfo').disabled=true;status('El navegador bloqueó el guardado local. Habilitalo para crear puntos.');});
 return{guidePoint(sceneId){const list=[...records.values()].filter(r=>r.sceneId===sceneId);const r=list.find(r=>r.model)||list[0];return r&&{direction:r.direction,button:buttons.get(r.id),model:!!r.model};},sync,update,placeAt,hasPending:()=>!!pending,cancel};
}






