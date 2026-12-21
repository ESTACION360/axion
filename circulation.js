import {planRoutes} from './route-plan.js';
import * as THREE from 'three';

// A camera-facing ribbon with distances in metres, independent of FBX sampling.
export function installRoutes(root,panel,cutPlane){
 const routes=[];
 root.traverse(node=>{
  if(!node.userData.axionRoutes)return;
  const paths=JSON.parse(node.userData.axionRoutes);
  for(const path of paths){
   const points=[];
   for(const xyz of path){
    const v=new THREE.Vector3().fromArray(xyz).applyMatrix4(node.matrixWorld);
    v.y=Math.max(v.y,.36)+.07;
    if(!points.length||points.at(-1).distanceToSquared(v)>1e-8)points.push(v);
   }
   if(points.length>1)routes.push(points);
  }
 });
 if(!routes.length)return null;
 const group=new THREE.Group();
 group.name='Circulación';
 const clock={value:0},limit={value:cutPlane.constant};
 const reduced=matchMedia('(prefers-reduced-motion: reduce)');
 const plan=planRoutes(routes);
 for(const {points,delay} of plan.routes){
  const position=[],tangent=[],coords=[],indices=[];
  let length=0;
  const closed=points[0].distanceTo(points.at(-1))<.001;
  points.forEach((p,i)=>{
   const before=points[i-1]||(closed?points.at(-2):p);
   const after=points[i+1]||(closed?points[1]:p);
   const direction=after.clone().sub(before).normalize();
   if(i)length+=p.distanceTo(before);
   for(const side of [-1,1]){
    position.push(p.x,p.y,p.z);tangent.push(...direction.toArray());coords.push(length,side);
   }
   const j=i*2;
   if(i)indices.push(j-2,j-1,j,j,j-1,j+1);
  });
  const geometry=new THREE.BufferGeometry();
  for(const [name,data,n] of [['position',position,3],['along',tangent,3],['uv',coords,2]])
   geometry.setAttribute(name,new THREE.Float32BufferAttribute(data,n));
  geometry.setIndex(indices);
  const material=new THREE.ShaderMaterial({
   uniforms:{clock,limit,delay:{value:delay},speed:{value:plan.speed},period:{value:plan.period},lengthM:{value:length}},
   transparent:true,depthWrite:false,side:THREE.DoubleSide,forceSinglePass:true,
   vertexShader:`
   attribute vec3 along;
   varying vec2 coord; varying float level;
   void main(){
    coord=uv;level=position.y;
    vec4 v=viewMatrix*vec4(position,1.);
    vec2 d=(viewMatrix*vec4(along,0.)).xy;
    vec2 side=vec2(-d.y,d.x)/max(length(d),.00001);
    v.xy+=side*uv.y*clamp(-v.z*.008,.095,.72);
    gl_Position=projectionMatrix*v;
   }`,
   fragmentShader:`
   uniform float clock,limit,lengthM,delay,speed,period;

   varying vec2 coord; varying float level;
   void main(){
    if(level>limit)discard;
    float tail=min(8.,lengthM*.55);
    float travel=(clock-delay)*speed-coord.x;
    
    if(clock>=0. && (clock<delay || travel< -2.))discard;
    float delta=clock<0.?0.:mod(travel+2.,speed*period)-2.;
    // Round both ends in screen space, even on foreshortened branches.
    float width=max(length(vec2(dFdx(coord.y),dFdy(coord.y))),.0001);
    float scale=width/max(length(vec2(dFdx(coord.x),dFdy(coord.x))),.0001);
    float endDist=max(0.,max(-delta,delta-tail))*scale;
    float r=length(vec2(coord.y,endDist));
    if(r>1.)discard;
    float aa=clamp(width*.55,.02,.26);
    float core=1.-smoothstep(.34-aa,.34+aa,r);
    vec3 col=mix(vec3(.71,.42,.98),vec3(.64,.36,.90),smoothstep(.65,1.,delta/tail));
    gl_FragColor=vec4(col,core+.13*(1.-core)*(1.-smoothstep(.34,1.,r)));
    #include <colorspace_fragment>
   }`
  });
  const line=new THREE.Mesh(geometry,material);
  line.frustumCulled=false;line.renderOrder=-3;line.raycast=()=>{};
  group.add(line);
 }
 root.add(group);
 const label=document.createElement('label'),input=document.createElement('input');
 input.type='checkbox';input.checked=true;
 label.append(input,'Circulación');panel.append(label);
 let start=null;
 input.onchange=()=>{group.visible=input.checked;start=null;};
 return {get moving(){return group.visible&&!reduced.matches;},update(now){
  if(!group.visible)return;
  start??=now;
  clock.value=reduced.matches?-1:(now-start)*.001;limit.value=cutPlane.constant;
 }};
}
