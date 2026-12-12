"use strict";
// A page-local session: PIN and bearer are never persisted by this helper.
window.lindusStaff=(()=>{
 let token="",expires=0,name="",enabled=null;
 const device=()=>localStorage.getItem("vl_epos_device_token")||"";
 async function config(){if(enabled===null){const r=await fetch("/api/staff/config",{cache:"no-store"});if(!r.ok)throw Error("Staff access unavailable");enabled=(await r.json()).enabled===true}return enabled}
 async function headers(permission){
  const base={Authorization:"Bearer "+device()};
  if(!await config())return base;
  if(!device())throw Error("Register this device first.");
  if(!token||Date.now()>=expires){
   const pin=await askPin();
   const r=await fetch("/api/staff/login",{method:"POST",headers:{...base,"Content-Type":"application/json"},body:JSON.stringify({pin})});
   const d=await r.json();if(!r.ok)throw Error("PIN incorrect or temporarily locked.");
   token=d.token;name=d.name;expires=Date.now()+14*60*1000;
   if(!d.permissions.includes(permission)){await logout();throw Error("You do not have permission for this task.")}
  }
  return {...base,"x-epos-staff-session":token};
 }
 function askPin(){return new Promise((resolve,reject)=>{
  const dialog=document.createElement("dialog"),label=document.createElement("label"),input=document.createElement("input"),ok=document.createElement("button"),cancel=document.createElement("button"),pad=document.createElement("div");
  label.textContent="Enter your four-digit staff PIN";input.type="password";input.inputMode="numeric";input.maxLength=4;input.autocomplete="off";label.append(input);
  pad.style.cssText="display:grid;grid-template-columns:repeat(3,1fr);gap:8px";
  for(const digit of ["1","2","3","4","5","6","7","8","9","Clear","0","Delete"]){const b=document.createElement("button");b.textContent=digit;b.style.minHeight="48px";b.onclick=()=>{input.value=digit==="Clear"?"":digit==="Delete"?input.value.slice(0,-1):(input.value+digit).slice(0,4)};pad.append(b)}
  ok.textContent="Sign in";cancel.textContent="Cancel";dialog.append(label,pad,ok,cancel);document.body.append(dialog);
  const finish=(value)=>{input.value="";dialog.close();dialog.remove();value===null?reject(Error("Login cancelled")):resolve(value)};
  ok.onclick=()=>{if(/^\d{4}$/.test(input.value))finish(input.value);else input.focus()};cancel.onclick=()=>finish(null);dialog.oncancel=e=>{e.preventDefault();finish(null)};input.onkeydown=e=>{if(e.key==="Enter")ok.click()};dialog.showModal();input.focus();
 })}
 async function logout(){const old=token;token="";expires=0;name="";if(old)await fetch("/api/staff/logout",{method:"POST",headers:{Authorization:"Bearer "+device(),"x-epos-staff-session":old}}).catch(()=>{})}
 return {config,headers,logout};
})();
