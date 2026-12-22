(()=>{
 const menu=document.querySelector('.bottom');
 const standalone=matchMedia('(display-mode: standalone)');
 if(!menu||standalone.matches||navigator.standalone)return;
 const ios=/iPhone|iPad|iPod/.test(navigator.userAgent)||
  (navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
 const button=document.createElement('button');
 button.id='installAxion';
 button.innerHTML='<svg width="19" height="19" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="none" aria-hidden="true"><path d="M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5"/></svg>Instalar';
 const status=document.createElement('div');
 status.id='installStatus';
 status.setAttribute('role','status');
 status.hidden=true;
 document.body.append(status);
 menu.append(button);
 let pending=null,installed=false,timer;
 function message(text){
  clearTimeout(timer);
  status.textContent=text;
  status.hidden=false;
  timer=setTimeout(()=>status.hidden=true,4000);
 }
 function finish(){
  installed=true;
  pending=null;
  button.hidden=true;
  status.hidden=true;
 }
 window.addEventListener('beforeinstallprompt',event=>{
  if(installed||standalone.matches)return;
  event.preventDefault();
  pending=event;
  button.disabled=false;
  if(!status.hidden)message('Ya podés instalar AXION.');
 });
 window.addEventListener('appinstalled',finish);
 button.onclick=async()=>{
  if(ios&&!pending){
   if(!navigator.share){
    message('Compartir no está disponible en este navegador.');
    return;
   }
   button.disabled=true;
   status.hidden=true;
   try{
    // Compartir la portada sin parámetros de edición ni fragmentos.
    await navigator.share({url:new URL('./',location.href).href});
   }catch(error){
    if(error.name!=='AbortError')message('No se pudo abrir Compartir.');
   }finally{
    button.disabled=false;
   }
   return;
  }
  if(!pending){
   message('El navegador todavía no habilitó la instalación.');
   return;
  }
  const event=pending;
  pending=null;
  status.hidden=true;
  button.disabled=true;
  try{
   const result=await event.prompt();
   const choice=result||await event.userChoice;
   if(choice?.outcome==='accepted')finish();
  }catch{
   message('No se pudo abrir la instalación.');
  }finally{
   button.disabled=false;
  }
 };
})();
