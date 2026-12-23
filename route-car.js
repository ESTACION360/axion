import {distanceAt} from './route-plan.js';
import * as T from 'three';

// Compact hatchback. Local +Z faces forward, dimensions in metres.
function bodyGeometry(){
 const positions=[],colors=[];
 function triangle(a,b,c,color){
  const normal=new T.Triangle(...[a,b,c].map(p=>new T.Vector3(...p))).getNormal(new T.Vector3());
  const tone=.68+.26*Math.abs(normal.y)+.09*Math.abs(normal.x*.4+normal.z*.8);
  const rgb=new T.Color(color).multiplyScalar(tone).toArray();
  positions.push(...a,...b,...c);colors.push(...rgb,...rgb,...rgb);
 }
 function quad(a,b,c,d,color){triangle(a,b,c,color);triangle(a,c,d,color);}
 const paint=0xf9f8f1,glass=0x91a5a9,trim=0x555e60;
 // Cross sections: longitudinal position, width, belt, roof height and half width.
 const stations=[
 [-2.04,.53,.66,.75,.46],[-1.94,.77,.85,.95,.64],[-1.7,.87,.91,1.13,.72],
 [-1.23,.89,.92,1.46,.66],[-.95,.89,.91,1.52,.64],[-.35,.89,.88,1.54,.64],
 [-.24,.89,.88,1.54,.64],[.30,.89,.85,1.48,.64],[.43,.89,.84,1.43,.65],
 [1.08,.88,.79,.91,.75],[1.49,.86,.75,.83,.72],[1.88,.78,.66,.73,.66],[2.07,.56,.56,.63,.49]];
 const rows=stations.map(([z,w,h,r,k])=>[[0,.18,z],[w*.86,.19,z],[w,.37,z],[w,.66*h+.14,z],
  [w*.96,h,z],[k,r-.04,z],[k*.83,r,z],[0,r+.03,z]]);
 for(const side of [1,-1]){
  const mirror=([x,y,z])=>[side*x,y,z];
  const slices=rows.map(row=>row.map(mirror));
  for(let i=1;i<slices.length;i++){
   const a=slices[i-1],b=slices[i];
   for(let j=0;j<7;j++){
    let color=paint;
    if(j===1)color=trim;
    if(j===4&&[4,5,7,8].includes(i)||j===6&&[3,9].includes(i))color=glass;
    if(j===4&&i===6)color=trim;
    if(j===3&&i===11)color=0xfff5c0;
    if(j===3&&i===2)color=0xd96368;
    quad(a[j],a[j+1],b[j+1],b[j],color);
   }
  }
  for(const row of [slices[0],slices.at(-1)])for(let j=1;j<7;j++)triangle(row[0],row[j],row[j+1],paint);
  function patch(points,color){quad(...points.map(mirror),color);}
  patch([[0,.29,2.075],[.45,.29,2.075],[.52,.44,2.075],[0,.44,2.075]],trim);
  patch([[.31,.47,2.076],[.55,.45,2.076],[.55,.57,2.076],[.35,.54,2.076]],0xfff9d4);
  patch([[.18,.56,-2.045],[.52,.54,-2.045],[.52,.66,-2.045],[.18,.64,-2.045]],0xd96368);
  for(const z of [-1.27,1.26]){
   for(let i=0;i<16;i++){
    const wheel=(x,r,j)=>mirror([x,.333+r*Math.cos(j*Math.PI/8),z+r*Math.sin(j*Math.PI/8)]);
    for(const [x,r,u,s,color] of [[.72,.34,.88,.34,0x404848],[.88,.34,.918,.30,0x484f51],[.918,.30,.919,.21,0x464d50],[.919,.21,.924,.17,0xdfdfdc],[.924,.17,.925,.055,i%2?0x8d999c:0xc4cbcb]])
     quad(wheel(x,r,i),wheel(x,r,i+1),wheel(u,s,i+1),wheel(u,s,i),color);
    triangle(wheel(.926,.055,i),wheel(.926,.055,i+1),wheel(.926,0,i),trim);
   }
  }
 }
 const geo=new T.BufferGeometry();
 geo.setAttribute('position',new T.Float32BufferAttribute(positions,3));
 geo.setAttribute('color',new T.Float32BufferAttribute(colors,3));
 return geo;
}

export function carRoute(group,route,plan,plane){
 const {points,length,delay}=route;
 const geometry=bodyGeometry(),material=new T.MeshBasicMaterial({vertexColors:true,transparent:true,side:T.DoubleSide,clippingPlanes:[plane]});
 material.forceSinglePass=true;
 const shade=new T.PlaneGeometry(2.35,4.7).rotateX(-Math.PI/2);
 const shadow=new T.ShaderMaterial({uniforms:{fade:{value:1}},transparent:true,depthWrite:false,
  vertexShader:'varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader:'uniform float fade;varying vec2 v;void main(){vec2 d=abs(v*2.-1.);gl_FragColor=vec4(.1,.11,.12,.22*fade*(1.-smoothstep(.55,1.,pow(d.x,4.)+pow(d.y,4.))));}'});
 const distances=[0];
 for(let i=1;i<points.length;i++)distances.push(distances[i-1]+points[i].distanceTo(points[i-1]));
 function sample(d,out){
  d=T.MathUtils.clamp(d,0,length);
  let i=1;
  while(i<points.length-1&&distances[i]<d)i++;
  return out.lerpVectors(points[i-1],points[i],(d-distances[i-1])/(distances[i]-distances[i-1]));
 }
 const ahead=new T.Vector3(),behind=new T.Vector3(),duration=route.finish-delay;
 const cars=Array.from({length:Math.ceil(duration/plan.period)},()=>{
  const car=new T.Mesh(geometry,material),base=new T.Mesh(shade,shadow);
  car.raycast=base.raycast=()=>{};car.renderOrder=-3.5;base.renderOrder=-4;base.position.y=.016;
  car.add(base);group.add(car);return car;
 });
 return (time,startFade=1)=>{
  const phase=T.MathUtils.euclideanModulo(time-delay,plan.period);
  cars.forEach((car,i)=>{
   const age=phase+i*plan.period;
   car.visible=age<duration;
   if(!car.visible)return;
   const smooth=T.MathUtils.smoothstep;
   material.opacity=shadow.uniforms.fade.value=Math.min(startFade,smooth(age,0,1.1),smooth(duration-age,0,1.1));
   const d=distanceAt(age+delay,route,plan);
   sample(d,car.position);
   sample(d+1.2,ahead);sample(d-1.2,behind);
   car.rotation.y=Math.atan2(ahead.x-behind.x,ahead.z-behind.z);
   const {x,z}=car.position;
   const road=T.MathUtils.smoothstep(z,23,27);
   const plaza=T.MathUtils.smoothstep(x,-26,-21)*(1-road);
   car.position.y=.065+.155*plaza+.11*plaza*(1-T.MathUtils.smoothstep(Math.abs(z),5,8));
  });
 };
}
