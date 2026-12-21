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
 // Stagger departures, regardless of the distance to the common exit.
 const speed=4.2,interval=10,period=interval*routes.length;
 routes.forEach((r,i)=>{r.delay=i*interval;});
 return {routes,speed,period};
}
