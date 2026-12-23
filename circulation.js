import {carRoute} from './route-car.js';
import {planRoutes} from './route-plan.js';
import * as THREE from 'three';


export function installRoutes(root,panel,cutPlane){
 const routes=[];
 root.traverse(node=>{
  if(!node.userData.axionRoutes)return;
  const paths=JSON.parse(node.userData.axionRoutes);
  for(const path of paths){
   const points=[];
   for(const xyz of path){
    const v=new THREE.Vector3().fromArray(xyz).applyMatrix4(node.matrixWorld);
    v.y=0;
    if(!points.length||points.at(-1).distanceToSquared(v)>1e-8)points.push(v);
   }
   if(points.length>1)routes.push(points);
  }
 });
 if(!routes.length)return null;
 const group=new THREE.Group();
 group.name='Circulación';
 const reduced=matchMedia('(prefers-reduced-motion: reduce)');
 const plan=planRoutes(routes);
 const drivers=plan.routes.map(route=>carRoute(group,route,plan,cutPlane));
 root.add(group);
 const label=document.createElement('label'),input=document.createElement('input');
 input.type='checkbox';input.setAttribute('role','switch');input.checked=true;
 label.append(input,'Circulación');panel.append(label);
 let start=null;
 input.onchange=()=>{group.visible=input.checked;start=null;};
 return {restart(){start=null;},get moving(){return group.visible&&!reduced.matches;},update(now){
  if(!group.visible)return;
  start??=now;
  const time=plan.routes[0].arrival-3+(reduced.matches?0:(now-start)*.001);
  const fade=reduced.matches?1:THREE.MathUtils.smoothstep(now-start,0,1350);
  for(const drive of drivers)drive(time,fade);
 }};
}
