import {sharedStorage,newId} from './shared-storage.js';
export function createPanoramaGroups({spots,authorize,getState,onChanged}){
 const $=id=>document.getElementById(id),key='station-panorama-groups-v1';let busy=false;
 let data={groups:[{id:'added',name:'Panoramas añadidos'}],assignments:{}};
 try{const saved=JSON.parse(sharedStorage.getItem(key)||'null');if(saved&&Array.isArray(saved.groups)&&saved.groups.every(g=>typeof g.id==='string'&&typeof g.name==='string')&&saved.assignments&&typeof saved.assignments==='object')data=saved;}catch{}
 const panel=document.createElement('section');panel.id='panoramaGroupsEditor';panel.innerHTML='<h3>Grupos del recorrido</h3><form id="newGroupForm"><label for="newGroupName">Nombre del nuevo grupo</label><input id="newGroupName" required maxlength="60" placeholder="Ej. Surtidores"><button type="submit">+ Crear grupo</button></form><label for="groupPanorama">Panorama a mover</label><select id="groupPanorama"></select><label for="panoramaGroup">Grupo de destino</label><select id="panoramaGroup"></select><button id="movePanoramaGroup">Mover al grupo</button><p id="groupStatus" role="status"></p>';
 $('nameEditor').before(panel);
 const container=document.createElement('div');container.id='panoramaGroups';$('mobileEditSlot').before(container);
 function groupFor(spot){return data.groups.find(g=>g.id===data.assignments[spot.id])||data.groups.find(g=>g.id==='added')||data.groups[0];}
 function selectGroup(){const spot=spots.find(s=>s.id===$('groupPanorama').value);if(spot)$('panoramaGroup').value=groupFor(spot)?.id||'';}
 $('groupPanorama').onchange=selectGroup;
 function sync(){$('movePanoramaGroup').disabled=!spots.length;const selected=$('groupPanorama').value||getState().spot.id||spots[0]?.id;$('groupPanorama').replaceChildren();$('panoramaGroup').replaceChildren();
 const cards=new Map(spots.map(s=>[s.id,$(s.button)]));container.replaceChildren();
 for(const group of data.groups){const section=document.createElement('div');section.className='section';section.dataset.group=group.id;const heading=document.createElement('div');heading.className='sectionTitle';const name=document.createElement('span');name.textContent=group.name.toUpperCase();const count=document.createElement('span');const members=spots.filter(s=>groupFor(s)?.id===group.id);count.textContent=String(members.length).padStart(2,'0');heading.append(name,count);section.append(heading);for(const spot of members){spot.section=group.name;const card=cards.get(spot.id);if(card)section.append(card);}container.append(section);const option=document.createElement('option');option.value=group.id;option.textContent=group.name;$('panoramaGroup').append(option);}
 for(const section of [...$('panel').querySelectorAll('.section')])if(!container.contains(section))section.remove();
 for(const spot of spots){const option=document.createElement('option');option.value=spot.id;option.textContent=spot.title;$('groupPanorama').append(option);}$('groupPanorama').value=selected;selectGroup();
 }
 async function save(next,message){if(busy||!getState().editing)return;busy=true;try{if(!await authorize()||!getState().editing)return;await sharedStorage.setItem(key,JSON.stringify(next));data=next;sync();onChanged();$('groupStatus').textContent=message;}catch{$('groupStatus').textContent='No se pudo guardar el grupo. Revisá la conexión y tu sesión.';}finally{busy=false;}}
 $('newGroupForm').onsubmit=async event=>{event.preventDefault();const name=$('newGroupName').value.trim();if(!name)return;if(data.groups.some(g=>g.name.toLocaleLowerCase()===name.toLocaleLowerCase())){$('groupStatus').textContent='Ya existe un grupo con ese nombre.';return;}await save({...data,groups:[...data.groups,{id:newId(),name}]},'Grupo creado y guardado en la PC.');};
 $('movePanoramaGroup').onclick=()=>{const id=$('groupPanorama').value,group=$('panoramaGroup').value;if(spots.some(s=>s.id===id)&&data.groups.some(g=>g.id===group))void save({...data,assignments:{...data.assignments,[id]:group}},'Panorama movido. La ubicación y los enlaces se conservan.');};
 sync();return{sync};
}
