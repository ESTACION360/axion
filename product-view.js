import * as T from 'three';
import {OrbitControls} from './vendor/OrbitControls.js';

export function modelField(title){
 const label=document.createElement('label');
 label.textContent=title;
 const input=document.createElement('input');
 input.type='file';input.accept='.fbx';
 label.append(input);
 return {label,input};
}

function release(root){
 root?.traverse(o=>{
  o.geometry?.dispose();
  for(const mat of [o.material].flat().filter(Boolean)){
   for(const value of Object.values(mat))if(value?.isTexture)value.dispose();
   mat.dispose();
  }
 });
}

async function parse(bytes){
 const {FBXLoader}=await import('./loaders/FBXLoader.js');
 const manager=new T.LoadingManager();
 manager.setURLModifier(path=>/^(blob:|data:image\/)/i.test(path)?path:'data:image/gif;base64,R0lGODlhAQABAAD///8AAP///ywAAAAAAQABAAACAkQBADs=');
 const root=new FBXLoader(manager).parse(bytes,'');
 const box=new T.Box3().setFromObject(root);
 const radius=box.getBoundingSphere(new T.Sphere()).radius;
 if(!Number.isFinite(radius)||radius<=0){release(root);throw Error('Sin geometría');}
 return {root,box,radius};
}

export function uploadModel(){throw Error('Solo lectura')}
export function createProductView(dialog){
 const toggle=document.createElement('button'),stage=document.createElement('section');
 const body=dialog.querySelector('.imageBody'),suppliers=dialog.querySelector('#suppliers');
 toggle.id='viewProduct';toggle.hidden=true;suppliers.before(toggle);
 stage.id='productStage';stage.hidden=true;
 stage.innerHTML='<div class="productCanvas"></div><p role="status"></p><footer><span>Arrastrá para girar · Botón derecho o dos dedos para mover · Rueda o pellizco para acercar</span><button>Recentrar</button></footer>';
 body.after(stage);
 const host=stage.firstChild,message=stage.querySelector('p'),reset=stage.querySelector('button');
 let model,request,dispose,renderer;
 function image(){
  request?.abort();request=null;dispose?.();dispose=null;
  stage.hidden=true;body.hidden=false;suppliers.hidden=false;toggle.textContent='Ver en 3D';
 }
 dialog.addEventListener('close',image);
 toggle.onclick=async()=>{
  if(!stage.hidden){image();return;}
  stage.hidden=false;body.hidden=true;suppliers.hidden=true;toggle.textContent='Volver a la ficha';
  message.textContent='Cargando modelo…';reset.disabled=true;
  const controller=request=new AbortController();
  let root;
  try{
   const res=await fetch('./media/'+model.id+'.fbx',{signal:controller.signal});
   if(!res.ok)throw Error();
   const parsed=await parse(await res.arrayBuffer());
   root=parsed.root;
   if(controller.signal.aborted){release(root);return;}
   const {box,radius}=parsed;
   const scene=new T.Scene(),camera=new T.PerspectiveCamera(38,1,.01,1000);
   scene.background=new T.Color(0xf1f3f6);
   const group=new T.Group();group.add(root);group.scale.setScalar(1/radius);
   group.position.copy(box.getCenter(new T.Vector3())).multiplyScalar(-1/radius);
   const key=new T.DirectionalLight(0xffffff,2.1);key.position.set(4,6,5);
   scene.add(group,key,new T.HemisphereLight(0xffffff,0xc4cbd6,2));
   renderer??=new T.WebGLRenderer({antialias:true});
   renderer.setPixelRatio(Math.min(devicePixelRatio,2));
   host.replaceChildren(renderer.domElement);
   const controls=new OrbitControls(camera,renderer.domElement);
   controls.minDistance=.12;controls.maxDistance=50;
   const draw=()=>renderer.render(scene,camera);
   function fit(){
    const distance=1.1/Math.sin(Math.atan(Math.tan(T.MathUtils.degToRad(19))*Math.min(1,camera.aspect)));
    controls.target.set(0,0,0);camera.position.set(.65,.42,1).setLength(distance);
    controls.update();draw();
   }
   function resize(){
    if(!host.clientHeight||!host.clientWidth)return;
    camera.aspect=host.clientWidth/host.clientHeight;camera.updateProjectionMatrix();
    renderer.setSize(host.clientWidth,host.clientHeight,false);draw();
   }
   const observer=new ResizeObserver(resize);
   dispose=()=>{observer.disconnect();controls.dispose();reset.onclick=null;host.replaceChildren();release(root);renderer.renderLists.dispose();};
   controls.addEventListener('change',draw);observer.observe(host);resize();fit();
   reset.onclick=fit;reset.disabled=false;message.textContent='';
  }catch{
   if(controller.signal.aborted)return;
   if(dispose){dispose();dispose=null;}else release(root);
   message.textContent='No se pudo mostrar el modelo. Volvé a la ficha para reintentar.';
  }
 };
 return record=>{image();model=record.model;toggle.hidden=!/^[a-f0-9]{40}$/.test(model?.id);};
}
