(()=>{
 const menu=document.getElementById('toolbarActions');
 const standalone=matchMedia('(display-mode: standalone)');
 if(!menu||standalone.matches||navigator.standalone)return;
 const button=document.createElement('button');
 button.id='installAxion';
 button.innerHTML='<svg width="19" height="19" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="none" aria-hidden="true"><path d="M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5"/></svg>Instalar';
 button.hidden=true;
 menu.append(button);
 let pending=null;
 window.addEventListener('beforeinstallprompt',event=>{
  if(standalone.matches)return;
  event.preventDefault();
  pending=event;
  button.hidden=false;
 });
 window.addEventListener('appinstalled',()=>{
  pending=null;
  button.hidden=true;
 });
 button.onclick=async()=>{
  if(!pending)return;
  const event=pending;
  pending=null;
  button.hidden=true;
  try{
   // Abrir el diálogo del navegador dentro del gesto del usuario.
   const result=event.prompt();
   if(!menu.hidden)document.getElementById('settingsToggle').click();
   await result;
  }catch(error){
   console.warn('El navegador no pudo abrir la instalación.',error);
  }
 };
})();
