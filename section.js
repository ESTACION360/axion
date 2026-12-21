import * as T from 'three';

// Horizontal sections in world coordinates. Join split vertices at UV/normal seams.
function contours(mesh,h){
 const {index,attributes:{position:p}}=mesh.geometry;
 const m=mesh.matrixWorld.elements, nodes=new Map(), edges=[];
 const a=new T.Vector3(),b=new T.Vector3(),c=new T.Vector3();
 function point(u,v){
  const t=(h-u.y)/(v.y-u.y),x=u.x+t*(v.x-u.x),z=u.z+t*(v.z-u.z);
  const key=Math.round(x*10000)*10000000+Math.round(z*10000);
  let node=nodes.get(key);
  if(!node){node={pos:new T.Vector2(x,z),links:[]};nodes.set(key,node);}
  return node;
 }
 function segment(u,v,w){
  const s=point(u,v),e=point(u,w);
  if(s===e||s.links.includes(e))return;
  s.links.push(e);e.links.push(s);edges.push(s);
 }
 const count=index?index.count:p.count;
 const height=i=>m[1]*p.getX(i)+m[5]*p.getY(i)+m[9]*p.getZ(i)+m[13];
 for(let i=0;i<count;i+=3){
  const x=index?index.getX(i):i,y=index?index.getX(i+1):i+1,z=index?index.getX(i+2):i+2;
  const low=height(x)<h,mid=height(y)<h,high=height(z)<h;
  if(low===mid&&mid===high)continue;
  a.fromBufferAttribute(p,x).applyMatrix4(mesh.matrixWorld);
  b.fromBufferAttribute(p,y).applyMatrix4(mesh.matrixWorld);
  c.fromBufferAttribute(p,z).applyMatrix4(mesh.matrixWorld);
  if(low===mid)segment(c,a,b);
  else if(low===high)segment(b,c,a);
  else segment(a,b,c);
 }
 // Remove open chains so isolated sheets never bridge an empty space.
 const ends=[...nodes.values()].filter(n=>n.links.length===1);
 while(ends.length){
  const n=ends.pop(),other=n.links.pop();
  if(!other)continue;
  other.links.splice(other.links.indexOf(n),1);
  if(other.links.length===1)ends.push(other);
 }
 const rings=[];
 for(const start of edges){
  if(!start.links.length)continue;
  const ring=[];
  let n=start;
  do{
   ring.push(n.pos);
   const next=n.links.pop();
   if(!next)break;
   next.links.splice(next.links.indexOf(n),1);n=next;
  }while(n!==start);
  if(n!==start||ring.length<3)continue;
  const area=Math.abs(T.ShapeUtils.area(ring));
  if(area>1e-7)rings.push({ring,area,bounds:new T.Box2().setFromPoints(ring),holes:[]});
 }
 return rings.sort((a,b)=>b.area-a.area);
}
function inside(p,ring){
 let hit=false;
 for(let i=0,j=ring.length-1;i<ring.length;j=i++){
  const a=ring[i],b=ring[j];
  if((a.y>p.y)!==(b.y>p.y)&&p.x<(b.x-a.x)*(p.y-a.y)/(b.y-a.y)+a.x)hit=!hit;
 }
 return hit;
}
export function createSection(root,meshes){
 const parts=meshes.map(mesh=>({mesh,box:new T.Box3().setFromObject(mesh)}));
 const cap=new T.Mesh(new T.BufferGeometry(),new T.MeshBasicMaterial({
  color:0xdec8f5,side:T.DoubleSide,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1
 }));
 cap.name='SectionFill';cap.raycast=()=>{};cap.visible=false;root.add(cap);
 const inverse=root.matrixWorld.clone().invert();
 let previous;
 return height=>{
  cap.visible=false;
  if(height==null)return;
  const key=height+':'+parts.map(({mesh})=>mesh.parent.visible?'1':'0').join('');
  if(previous===key){cap.visible=!!cap.geometry.index?.count;return;}
  previous=key;
  const vertices=[],indices=[];
  for(const {mesh,box} of parts){
   if(!mesh.parent.visible)continue;
   const h=height-.0002;
   if(h<=box.min.y||h>=box.max.y)continue;
   const rings=contours(mesh,h);
   // Preserve openings inside a closed profile, including nested islands.
   for(let i=0;i<rings.length;i++){
    const r=rings[i];
    for(let j=i-1;j>=0;j--){
     const parent=rings[j];
     if(parent.bounds.containsBox(r.bounds)&&inside(r.ring[0],parent.ring)){
      if(!parent.hole){r.hole=true;parent.holes.push(r.ring);}
      break;
     }
    }
   }
   for(const r of rings){
    if(r.hole)continue;
    const base=vertices.length/3;
    const faces=T.ShapeUtils.triangulateShape(r.ring,r.holes);
    for(const loop of [r.ring,...r.holes])for(const p of loop)vertices.push(p.x,height,p.y);
    for(const [a,b,c] of faces)indices.push(base+a,base+b,base+c);
   }
  }
  cap.geometry.dispose();
  cap.geometry=new T.BufferGeometry();
  cap.geometry.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
  cap.geometry.setIndex(indices);
  cap.geometry.applyMatrix4(inverse);
  cap.visible=indices.length>0;
 };
}
