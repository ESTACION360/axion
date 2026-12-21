import * as THREE from 'three';

// Join incoming spline ends to the nearest downstream segment, in metres.
export function planRoutes(paths){
 const continuations=new Map(),downstream=new Set();
 for(const path of paths){
  const end=path.at(-1);
  if(end.distanceTo(path[0])<.001)continue;
  let best=.22,join;
  for(const other of paths){
   if(path===other||end.distanceTo(other.at(-1))<.06)continue;
   for(let i=1;i<other.length;i++){
    const segment=new THREE.Line3(other[i-1],other[i]);
    const point=segment.closestPointToPoint(end,true,new THREE.Vector3());
    const gap=point.distanceTo(end);
    if(gap>=best)continue;
    best=gap;join={other,i,point};
   }
  }
  if(join){
   continuations.set(path,join);
   if(join.point.distanceTo(join.other[0])<.06)downstream.add(join.other);
  }
 }
 const starts=paths.filter(path=>!downstream.has(path));
 const routes=(starts.length?starts:paths).map(start=>{
  const points=start.slice(),seen=new Set([start]);
  let path=start;
  while(continuations.has(path)){
   const {other,i,point}=continuations.get(path);
   if(seen.has(other))break;
   seen.add(other);
   if(points.at(-2).distanceTo(point)>.001)points[points.length-1]=point;
   for(let j=i;j<other.length;j++)if(points.at(-1).distanceTo(other[j])>.001)points.push(other[j]);
   path=other;
  }
  const length=points.reduce((sum,p,i)=>sum+(i?p.distanceTo(points[i-1]):0),0);
  return {points,length};
 }).sort((a,b)=>b.length-a.length);
 // Reserve the entire route until the previous vehicle exits.
 const speed=4.2,ramp=1.6;
 let period=0;
 for(const r of routes){
  r.delay=period;
  let distance=0;
  r.stop=r.length/2;
  for(let j=1;j<r.points.length;j++){
   const a=r.points[j-1],b=r.points[j],segment=a.distanceTo(b);
   if(a.z>0&&b.z<=0&&Math.abs(b.x)<15){
    r.stop=distance+segment*a.z/(a.z-b.z);
    break;
   }
   distance+=segment;
  }
  r.arrival=r.delay+r.stop/speed+ramp/2;
  r.release=r.arrival+4;
  r.finish=r.release+(r.length-r.stop)/speed+ramp/2;
  period=r.finish+2;
 }
 return {routes,speed,period,ramp};
}

// Distance along a route, with continuous velocity down to zero and back.
export function distanceAt(t,r,{speed,ramp}){
 if(t<r.arrival-ramp)return (t-r.delay)*speed;
 if(t<r.arrival)return r.stop-speed*(r.arrival-t)**2/(2*ramp);
 if(t<=r.release)return r.stop;
 if(t<r.release+ramp)return r.stop+speed*(t-r.release)**2/(2*ramp);
 return r.stop+speed*(t-r.release-ramp/2);
}
