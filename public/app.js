const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
let token = localStorage.getItem("findit_token");
let me = null, activeFeed = "found", activeClaimItem = null, activeChat = null, facultyDirectory = [];

async function api(url, options={}) {
  const headers = options.headers || {};
  if (token) headers.Authorization = "Bearer " + token;
  if (!(options.body instanceof FormData) && options.body) headers["Content-Type"] = "application/json";
  const res = await fetch(url, {...options, headers});
  const data = await res.json().catch(()=>({}));
  if (!res.ok) throw new Error(data.error || "Request failed.");
  return data;
}
function toast(message) {
  const el=$("#toast"); el.textContent=message; el.classList.add("show");
  setTimeout(()=>el.classList.remove("show"),2800);
}
function escapeHtml(s="") {
  return String(s).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
}
function showAuth() { $("#authView").classList.remove("hidden"); $("#appView").classList.add("hidden"); }
function showApp() { $("#authView").classList.add("hidden"); $("#appView").classList.remove("hidden"); }
function setAuthTab(tab) {
  $$(".auth-tabs .tab").forEach(b=>b.classList.toggle("active",b.dataset.auth===tab));
  $("#loginForm").classList.toggle("hidden",tab!=="login");
  $("#registerForm").classList.toggle("hidden",tab!=="register");
  $("#authError").textContent="";
}
$$(".auth-tabs .tab").forEach(b=>b.addEventListener("click",()=>setAuthTab(b.dataset.auth)));
$("#loginForm").addEventListener("submit", async e=>{
  e.preventDefault(); $("#authError").textContent="";
  const data=Object.fromEntries(new FormData(e.target));
  try { const r=await api("/api/auth/login",{method:"POST",body:JSON.stringify(data)}); saveSession(r); }
  catch(err){ $("#authError").textContent=err.message; }
});
$("#registerForm").addEventListener("submit", async e=>{
  e.preventDefault(); $("#authError").textContent="";
  const data=Object.fromEntries(new FormData(e.target));
  try { const r=await api("/api/auth/register",{method:"POST",body:JSON.stringify(data)}); saveSession(r); }
  catch(err){ $("#authError").textContent=err.message; }
});
function saveSession(r){ token=r.token; localStorage.setItem("findit_token",token); me=r.user; boot(); }
async function boot(){
  try { const r=await api("/api/me"); me=r.user; showApp(); $("#sideName").textContent=me.name; $("#sideRoll").textContent=me.rollNo; $("#avatar").textContent=me.name[0].toUpperCase(); $("#profileName").textContent=me.name; $("#points").textContent=me.points||0; await loadItems(); await loadClaims(); }
  catch { token=null; localStorage.removeItem("findit_token"); showAuth(); }
}
$("#logoutBtn").addEventListener("click",()=>{token=null;localStorage.removeItem("findit_token");showAuth();});
function page(name){
  $$(".page").forEach(p=>p.classList.add("hidden"));
  $("#"+name+"Page").classList.remove("hidden");
  $$(".nav-btn").forEach(b=>b.classList.toggle("active",b.dataset.page===name));
  const titles={feed:"Lost & Found",directory:"Campus directory",claims:"Claims & verification",chats:"Chats",notifications:"Notifications"};
  $("#pageTitle").textContent=titles[name];
  if(name==="directory") loadCampus();
  if(name==="claims") loadClaims();
  if(name==="chats") loadChats();
  if(name==="notifications") loadNotifications();
}
$$(".nav-btn").forEach(b=>b.addEventListener("click",()=>page(b.dataset.page)));
$$(".feed-tab").forEach(b=>b.addEventListener("click",()=>{$$(".feed-tab").forEach(x=>x.classList.toggle("active",x===b));activeFeed=b.dataset.feed;loadItems();}));
$("#itemSearch").addEventListener("input",()=>loadItems());
async function loadItems(){
  try{
    const q=encodeURIComponent($("#itemSearch").value||"");
    const items=await api(`/api/items?status=${activeFeed==="lost"?"open":"open"}&q=${q}`);
    const filtered=items.filter(i=>i.type==="found");
    $("#itemsGrid").innerHTML=filtered.length?filtered.map(i=>`
      <article class="item-card">
        <div class="item-photo">${i.photo?`<img src="${i.photo}" alt="Item photo">`:"⌁"}</div>
        <div class="item-body"><div class="item-meta"><span class="type-tag">${escapeHtml(i.type)}</span><span>${new Date(i.createdAt).toLocaleDateString()}</span></div>
          <h3>${escapeHtml(i.title)}</h3><p>${escapeHtml(i.description)}</p>
          <div class="item-foot"><span>⌖ ${escapeHtml(i.location||"Location not specified")}</span>
          ${i.ownerId===me.id?`<span>Your post</span>`:i.type==="found"?`<button class="text-btn" data-claim="${i.id}">Claim item →</button>`:"<span>Lost report</span>"}</div>
        </div></article>`).join(""):`<div class="empty">No ${activeFeed} posts yet. Be the first to add one.</div>`;
    $$("[data-claim]").forEach(b=>b.addEventListener("click",()=>openClaim(b.dataset.claim)));
  }catch(e){toast(e.message);}
}
$("#newPostBtn").addEventListener("click",()=>{$("#postError").textContent="";$("#postForm").reset();toggleSecurity();$("#postDialog").showModal();});
$("#postType").addEventListener("change",toggleSecurity);
function toggleSecurity(){ $("#securityFields").classList.toggle("hidden",$("#postType").value!=="found"); }
$$("[data-close]").forEach(b=>b.addEventListener("click",()=>$("#"+b.dataset.close).close()));
$("#postForm").addEventListener("submit",async e=>{
  e.preventDefault(); $("#postError").textContent="";
  const fd=new FormData(e.target);
  if(fd.get("type")==="found"){
    const qs=[];
    if(fd.get("q1")&&fd.get("a1")) qs.push({question:fd.get("q1"),answer:fd.get("a1")});
    if(fd.get("q2")&&fd.get("a2")) qs.push({question:fd.get("q2"),answer:fd.get("a2")});
    fd.set("questions",JSON.stringify(qs));
  }
  try{await api("/api/items",{method:"POST",body:fd});$("#postDialog").close();toast("Your listing has been published.");activeFeed="found";await loadItems();}
  catch(err){$("#postError").textContent=err.message;}
});
async function openClaim(id){
  try{
    const items=await api("/api/items?status=open");
    activeClaimItem=id;
    const item=items.find(x=>x.id===id);
    if(!item) return toast("This listing is no longer available.");
    // API returns only public data. Ask the server for questions through the claim dialog endpoint.
    // Questions are private. The server exposes only question text to a signed-in claimant.
    const r=await api(`/api/items/${id}/claim-form`);
    $("#claimItemName").textContent=item.title;
    $("#claimQuestions").innerHTML=r.questions.map((q,i)=>`<label>${escapeHtml(q)}<input name="answer${i}" required></label>`).join("");
    $("#claimQuestions").dataset.count=r.questions.length;
    $("#claimDialog").showModal();
  }catch(e){toast(e.message);}
}
$("#claimForm").addEventListener("submit",async e=>{
  e.preventDefault();$("#claimError").textContent="";
  const count=Number($("#claimQuestions").dataset.count||0);
  const answers=Array.from({length:count},(_,i)=>e.target.elements["answer"+i].value);
  try{const r=await api(`/api/items/${activeClaimItem}/claim`,{method:"POST",body:JSON.stringify({answers})});$("#claimDialog").close();toast(r.message);e.target.reset();}
  catch(err){$("#claimError").textContent=err.message;}
});
async function loadClaims(){
  try{
    const claims=await api("/api/claims");
    const pending=claims.filter(c=>c.isFinder&&c.status==="pending").length;
    $("#claimBadge").textContent=pending;$("#claimBadge").classList.toggle("hidden",!pending);
    $("#claimsList").innerHTML=claims.length?claims.map(c=>`
      <article class="list-card"><div class="item-meta"><span class="type-tag">${c.isFinder?"Claim received":"Your claim"}</span><span>${new Date(c.createdAt).toLocaleString()}</span></div>
      <h3>${escapeHtml(c.itemTitle)} — ${c.isFinder?"Claim by "+escapeHtml(c.claimantName):"Finder: "+escapeHtml(c.finderName)}</h3>
      ${c.questions.map((q,i)=>`<div class="claim-question"><b>${escapeHtml(q)}</b><p>Answer: ${escapeHtml(c.answers[i]||"")}</p></div>`).join("")}
      <p>Status: <b>${escapeHtml(c.status)}</b></p>
      ${c.isFinder&&c.status==="pending"?`<div class="claim-actions"><button class="primary" data-review="${c.id}" data-decision="approved">Approve & connect</button><button class="secondary danger" data-review="${c.id}" data-decision="rejected">Reject</button></div>`:""}
      ${c.isFinder&&c.status==="approved"?`<button class="secondary" data-return="${c.itemId}">Mark item returned (+10 points)</button>`:""}
    </article>`).join(""):`<div class="empty">No claims yet. Claims submitted on your found listings will appear here.</div>`;
    $$("[data-review]").forEach(b=>b.addEventListener("click",async()=>{try{await api(`/api/claims/${b.dataset.review}/review`,{method:"POST",body:JSON.stringify({decision:b.dataset.decision})});toast(b.dataset.decision==="approved"?"Claim approved. Chat is now available.":"Claim rejected.");loadClaims();}catch(e){toast(e.message);}}));
    $$("[data-return]").forEach(b=>b.addEventListener("click",async()=>{try{const r=await api(`/api/items/${b.dataset.return}/returned`,{method:"POST",body:"{}"});toast(r.message);await boot();loadClaims();}catch(e){toast(e.message);}}));
  }catch(e){toast(e.message);}
}


const FLOOR_COUNT = 4;
function makeFloorRooms(floorNo){
  const rooms=[];
  const add=(id,name,type,side,x,y,w,h,doorSide)=>rooms.push({id,name,type,side,x,y,w,h,doorSide});
  // Top classroom row: E001-E006, arranged in two groups around the central hall.
  for(let n=1;n<=6;n++){
    const i=n-1, x=i<3?100+i*110:580+(i-3)*110;
    add(`E${String(n).padStart(3,"0")}`,`E${String(n).padStart(3,"0")} · CSE Classroom`,"Classroom","top-row",x,25,100,78,"bottom");
  }
  // Bottom classroom row: E011-E016, leaving the centre aisle open.
  for(let n=11;n<=16;n++){
    const i=n-11, x=i<3?100+i*110:580+(i-3)*110;
    add(`E${String(n).padStart(3,"0")}`,`E${String(n).padStart(3,"0")} · CSE Classroom`,"Classroom","bottom-row",x,675,100,78,"top");
  }
  // Right-hand staffroom wing: four rooms facing the central passage.
  for(let i=0;i<4;i++) add(`E${String(21+i).padStart(3,"0")}`,`E${String(21+i).padStart(3,"0")} · Staff Room ${i+1}`,"Staff Room","right-inner",570,190+i*112,135,82,"left");
  // Left-hand staffroom wing: four rooms facing the same central passage.
  for(let i=0;i<4;i++) add(`E${String(31+i).padStart(3,"0")}`,`E${String(31+i).padStart(3,"0")} · Staff Room ${i+5}`,"Staff Room","left-inner",295,190+i*112,135,82,"right");
  // Three labs on each outer end, numbered E041-E046.
  add("E041","E041 · Left End Computer Lab 1","Computer Lab","left-outer",15,170,105,88,"right");
  add("E042","E042 · Left End Computer Lab 2","Computer Lab","left-outer",15,300,105,88,"right");
  add("E043","E043 · Left End Computer Lab 3","Computer Lab","left-outer",15,430,105,88,"right");
  add("E044","E044 · Right End Computer Lab 1","Computer Lab","right-outer",880,170,105,88,"left");
  add("E045","E045 · Right End Computer Lab 2","Computer Lab","right-outer",880,300,105,88,"left");
  add("E046","E046 · Right End Computer Lab 3","Computer Lab","right-outer",880,430,105,88,"left");
  // Lifts and stairs are positioned in open circulation areas, not inside classrooms.
  add("LIFT-L","Left Lift","Lift","left-inner",445,325,42,70,"right");
  add("LIFT-R","Right Lift","Lift","right-inner",513,325,42,70,"left");
  add("STAIR-L","Left Staircase","Stairs","left-inner",155,500,95,72,"right");
  add("STAIR-R","Right Staircase","Stairs","right-inner",750,500,95,72,"left");
  // Washrooms occupy the side gaps; the route reaches them from the side aisle.
  add("WASH-L","Left Washrooms","Washroom","left-inner",155,310,95,78,"left");
  add("WASH-R","Right Washrooms","Washroom","right-inner",750,310,95,78,"right");
  // The hall is E019: seminar hall on Floors 1/2/4, conference room on Floor 3.
  if(floorNo===3) add("E019","E019 · Conference Room","Conference Room","center",425,25,150,105,"bottom");
  else add("E019","E019 · Seminar Hall","Seminar Hall","center",425,25,150,105,"bottom");
  add("E020","E020 · Main Entrance","Entrance","bottom-row",455,740,90,48,"top");
  if(floorNo===2) rooms.forEach(r=>{if(r.type==="Staff Room")r.y+=5;if(r.type==="Computer Lab")r.y+=6;});
  if(floorNo===3) rooms.forEach(r=>{if(r.type==="Staff Room")r.y-=5;if(r.type==="Classroom"&&r.side==="top-row")r.x+=5;});
  if(floorNo===4) rooms.forEach(r=>{if(r.type==="Staff Room")r.y+=8;if(r.type==="Computer Lab")r.x+=5;});
  return rooms;
}
let eBlockRooms=makeFloorRooms(1);
let selectedRoomId="", selectedOriginId="", selectedOriginFloor="1", selectedDestFloor="1";
function iso(x,y,z=0){return {x:540+(x-y)*0.48,y:40+(x+y)*0.265-z};}
function poly(points,fill,stroke="#aab2ac",sw=1){return `<polygon points="${points.map(p=>`${p.x},${p.y}`).join(" ")}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" stroke-linejoin="round"/>`;}
function roomGeometry(r,floorNo,showDetails=true,baseOverride=null){
  const w=r.w||110,h=r.h||80,baseZ=baseOverride===null?(floorNo-1)*190:baseOverride,z=baseZ+48,wallH=44;
  const p1=iso(r.x,r.y,baseZ),p2=iso(r.x+w,r.y,baseZ),p3=iso(r.x+w,r.y+h,baseZ),p4=iso(r.x,r.y+h,baseZ);
  const q1=iso(r.x,r.y,z),q2=iso(r.x+w,r.y,z),q3=iso(r.x+w,r.y+h,z),q4=iso(r.x,r.y+h,z);
  const isClass=r.type==="Classroom";
  const top=poly([q1,q2,q3,q4],isClass?"#e7f1f8":r.type.includes("Lab")?"#d7eaf6":r.type.includes("Staff")?"#e2edf5":r.type==="Washroom"?"#d9eaf2":r.type==="Lift"?"#cbdfea":r.type==="Stairs"?"#dce9f2":r.type==="Seminar Hall"||r.type==="Conference Room"?"#d9e8f3":"#dcebf3","#8ea8bb",1.4);
  // Raise only the two outside-facing walls; leave the door edge visually open.
  const wall1=poly([p1,p2,q2,q1],"#91aabe","#58758d",1.2);
  const wall2=poly([p2,p3,q3,q2],"#718fa8","#48667f",1.2);
  const selected=(r.id===selectedRoomId||r.id===selectedOriginId) &&
    ((r.id===selectedRoomId&&floorNo===Number(selectedDestFloor))||(r.id===selectedOriginId&&floorNo===Number(selectedOriginFloor)));
  let furniture="";
  const center=iso(r.x+w/2,r.y+h/2,z+3);
  if(isClass){
    for(let i=0;i<2;i++)for(let j=0;j<2;j++){
      const a=iso(r.x+30+i*40,r.y+25+j*28,z+4);
      furniture+=`<g transform="translate(${a.x} ${a.y})"><rect x="-9" y="-5" width="18" height="10" rx="2" fill="#9caaab" stroke="#687775"/><circle cx="0" cy="7" r="2" fill="#6f7975"/></g>`;
    }
  }else if(r.type.includes("Lab")){
    for(let i=0;i<2;i++){const a=iso(r.x+30+i*42,r.y+42,z+4);furniture+=`<g transform="translate(${a.x} ${a.y})"><rect x="-13" y="-7" width="26" height="13" rx="2" fill="#6f9390" stroke="#496d69"/><rect x="-5" y="-13" width="10" height="6" fill="#354f52"/></g>`;}
  }else if(r.type.includes("Staff")||r.type==="Seminar Hall"||r.type==="Conference Room"){
    furniture=`<ellipse cx="${center.x}" cy="${center.y}" rx="24" ry="11" fill="#a88765" stroke="#715b46" stroke-width="1.4"/><circle cx="${center.x-29}" cy="${center.y}" r="4.5" fill="#6e8580"/><circle cx="${center.x+29}" cy="${center.y}" r="4.5" fill="#6e8580"/>`;
  }else if(r.type==="Lift"){
    furniture=`<rect x="${center.x-14}" y="${center.y-18}" width="28" height="36" rx="3" fill="#a7c1bb" stroke="#55766e" stroke-width="2"/><path d="M${center.x} ${center.y-12} v24 M${center.x-7} ${center.y-4} l7 -7 7 7" fill="none" stroke="#476b62" stroke-width="2"/>`;
  }else if(r.type==="Stairs"){
    for(let i=0;i<4;i++){const a=iso(r.x+20+i*18,r.y+40,z+4);furniture+=`<path d="M${a.x-7} ${a.y+7} l14 -7" stroke="#66756f" stroke-width="3.5"/>`;}
  }else if(r.type==="Washroom"){
    furniture=`<circle cx="${center.x-15}" cy="${center.y}" r="7" fill="#a8c6ca"/><circle cx="${center.x+15}" cy="${center.y}" r="7" fill="#a8c6ca"/>`;
  }
  const text=iso(r.x+w/2,r.y+h/2,z+22);
  const label=r.id.startsWith("E")?r.id:r.name;
  if(!showDetails) furniture="";
  const roomText=showDetails?`<text x="${text.x}" y="${text.y+3}" text-anchor="middle" font-size="${r.id.startsWith("E")?12:10}" font-weight="900" fill="#263a3c" stroke="#fffdf7" stroke-width="3" paint-order="stroke">${escapeHtml(label)}</text><text x="${text.x}" y="${text.y+15}" text-anchor="middle" font-size="8" font-weight="700" fill="#4c5e5b" stroke="#fffdf7" stroke-width="2" paint-order="stroke">${escapeHtml(r.type)}</text>`:"";
  return `<g class="iso-room ${selected?"selected":""}" data-room="${r.id}" data-floor="${floorNo}" tabindex="0" role="button" aria-label="${escapeHtml(r.name)}">${wall1}${wall2}${top}${furniture}${roomText}</g>`;
}
function resolveRoom(value,floorNo=1){
  const v=(value||"").trim().toLowerCase();
  if(!v)return null;
  const roomCode=v.match(/^e0*(\d{1,3})$/);
  const normalized=roomCode?`e${String(Number(roomCode[1])).padStart(3,"0")}`:v;
  const facultyMatch=facultyDirectory.find(f=>f.name.toLowerCase()===v || f.name.toLowerCase().includes(v));
  if(facultyMatch){
    const room=makeFloorRooms(Number(facultyMatch.floor||1)).find(r=>r.id===facultyMatch.cabinNumber);
    if(room)return {...room,name:`${facultyMatch.name} · Cabin ${facultyMatch.cabinNumber}`,facultyName:facultyMatch.name};
  }
  return makeFloorRooms(Number(floorNo)).find(r=>r.id.toLowerCase()===normalized || r.name.toLowerCase()===v || r.name.toLowerCase().startsWith(v+" ") || r.name.toLowerCase().includes(v));
}
function floorSlab(floorNo,baseOverride=null){
  const z=baseOverride===null?(floorNo-1)*190:baseOverride;
  return poly([iso(0,0,z),iso(1000,0,z),iso(1000,800,z),iso(0,800,z)],floorNo===1?"#dceaf4":"#d5e5f1","#8faac0",1.6);
}
function corridorRoute(room){
  const cx=room.x+room.w/2, cy=room.y+room.h/2;
  let door, aisle, spine;
  if(room.type==="Entrance" || room.type==="Exit"){
    door={x:cx,y:room.y,z:48}; aisle={x:cx,y:720,z:8}; spine={x:500,y:720,z:8};
    return [door,aisle,spine];
  }
  if(room.side==="top-row" || room.type==="Seminar Hall" || room.type==="Conference Room"){
    door={x:cx,y:room.y+room.h,z:48}; aisle={x:cx,y:155,z:8}; spine={x:500,y:155,z:8};
    return [door,aisle,spine];
  }
  if(room.side==="bottom-row"){
    door={x:cx,y:room.y,z:48}; aisle={x:cx,y:620,z:8}; spine={x:500,y:620,z:8};
    return [door,aisle,spine];
  }
  if(room.type==="Staff Room" || room.type==="Lift"){
    if(room.side==="left-inner"){
      door={x:room.x+room.w,y:cy,z:48}; aisle={x:480,y:cy,z:8};
    }else{
      door={x:room.x,y:cy,z:48}; aisle={x:520,y:cy,z:8};
    }
    spine={x:500,y:cy,z:8};
    return [door,aisle,spine];
  }
  if(room.side==="left-outer" || room.side==="right-outer" || room.type==="Washroom" || room.type==="Stairs"){
    const left=room.side==="left-outer" || room.id==="WASH-L" || room.id==="STAIR-L";
    const laneX=room.type==="Stairs"?(left?270:730):(left?140:860);
    if(room.side==="left-outer"){door={x:room.x+room.w,y:cy,z:48};aisle={x:laneX,y:cy,z:8};}
    else if(room.side==="right-outer"){door={x:room.x,y:cy,z:48};aisle={x:laneX,y:cy,z:8};}
    else if(room.id==="WASH-L"){door={x:room.x,y:cy,z:48};aisle={x:laneX,y:cy,z:8};}
    else if(room.id==="WASH-R"){door={x:room.x+room.w,y:cy,z:48};aisle={x:laneX,y:cy,z:8};}
    else if(left){door={x:room.x+room.w,y:cy,z:48};aisle={x:laneX,y:cy,z:8};}
    else {door={x:room.x,y:cy,z:48};aisle={x:laneX,y:cy,z:8};}
    const crossY=cy<380?155:620;
    const cross={x:laneX,y:crossY,z:8};
    spine={x:500,y:crossY,z:8};
    return [door,aisle,cross,spine];
  }
  door={x:cx,y:cy,z:48};aisle={x:cx,y:cy,z:8};spine={x:500,y:cy,z:8};
  return [door,aisle,spine];
}
function routeForSameFloor(origin,dest,floorNo){
  const a=corridorRoute(origin),b=corridorRoute(dest),base=(floorNo-1)*190;
  return [...a.map(p=>({...p,z:p.z+base})),...b.slice().reverse().map(p=>({...p,z:p.z+base}))];
}
function svgPolyline(points,cls="iso-route"){
  const pts=points.map(p=>{const q=iso(p.x,p.y,p.z);return `${q.x},${q.y}`;}).join(" ");
  return `<polyline class="${cls}" points="${pts}" fill="none" stroke="#1878c8" stroke-width="9" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="13 8"/>`;
}
function renderFloorplan(){
  const host=$("#floorplanCanvas");if(!host)return;
  const layers=[];
  const originFloor=Number($("#originFloor")?.value || selectedOriginFloor || 1);
  const destFloor=Number($("#destFloor")?.value || selectedDestFloor || originFloor);
  const visibleFloors=originFloor===destFloor?[originFloor]:[originFloor,destFloor];
  const displayBase=f=>visibleFloors.indexOf(f)*190;
  for(const f of visibleFloors){
    const base=displayBase(f), rooms=makeFloorRooms(f);
    const slab=floorSlab(f,base);
    const corridor1=poly([iso(480,155,base+2),iso(520,155,base+2),iso(520,720,base+2),iso(480,720,base+2)],"#c3c8c0","#9da79f",1);
    const corridor2=poly([iso(120,155,base+2),iso(880,155,base+2),iso(880,175,base+2),iso(120,175,base+2)],"#c3c8c0","#9da79f",1);
    const corridor3=poly([iso(120,610,base+2),iso(880,610,base+2),iso(880,630,base+2),iso(120,630,base+2)],"#c3c8c0","#9da79f",1);
    const sideLeft=poly([iso(120,155,base+2),iso(140,155,base+2),iso(140,620,base+2),iso(120,620,base+2)],"#c3c8c0","#9da79f",1);
    const sideRight=poly([iso(860,155,base+2),iso(880,155,base+2),iso(880,620,base+2),iso(860,620,base+2)],"#c3c8c0","#9da79f",1);
    const stairAccessLeft=poly([iso(250,500,base+2),iso(270,500,base+2),iso(270,620,base+2),iso(250,620,base+2)],"#c3c8c0","#9da79f",1);
    const stairAccessRight=poly([iso(730,500,base+2),iso(750,500,base+2),iso(750,620,base+2),iso(730,620,base+2)],"#c3c8c0","#9da79f",1);
    const active=true;
    const label=iso(970,760,base+8);
    layers.push(`<g>${slab}${corridor1}${corridor2}${corridor3}${sideLeft}${sideRight}${stairAccessLeft}${stairAccessRight}${rooms.map(r=>roomGeometry(r,f,active,base)).join("")}</g><g opacity=".96"><rect x="${label.x-34}" y="${label.y-18}" width="88" height="27" rx="7" fill="#ffffff" stroke="#477ca8"/><text x="${label.x+10}" y="${label.y+1}" text-anchor="middle" font-size="14" font-weight="900" fill="#24577e">FLOOR ${f}</text></g>`);
  }
  let route="",markers="";
  const origin=resolveRoom($("#originInput")?.value,originFloor),dest=resolveRoom($("#destinationInput")?.value,destFloor);
  if(origin&&dest){
    if(originFloor===destFloor){
      const pts=routeForSameFloor(origin,dest,originFloor);
      route=svgPolyline(pts.map(p=>({...p,z:p.z-(originFloor-1)*190+displayBase(originFloor)})));
      const start=iso(pts[0].x,pts[0].y,pts[0].z-(originFloor-1)*190+displayBase(originFloor)+8),end=iso(pts[pts.length-1].x,pts[pts.length-1].y,pts[pts.length-1].z-(originFloor-1)*190+displayBase(originFloor)+8);
      markers=`<circle cx="${start.x}" cy="${start.y}" r="10" fill="#287b70" stroke="white" stroke-width="4"/><circle cx="${end.x}" cy="${end.y}" r="10" fill="#1878c8" stroke="white" stroke-width="4"/>`;
    }else{
      const stairSide=(origin.side.includes("right")||dest.side.includes("right"))?"STAIR-R":"STAIR-L";
      const stairOrigin=makeFloorRooms(originFloor).find(r=>r.id===stairSide);
      const stairDest=makeFloorRooms(destFloor).find(r=>r.id===stairSide);
      const first=routeForSameFloor(origin,stairOrigin,originFloor);
      const second=routeForSameFloor(stairDest,dest,destFloor);
      const stairDoor=corridorRoute(stairOrigin)[0];
      const stairX=stairDoor.x,stairY=stairDoor.y;
      const originBase=displayBase(originFloor),destBase=displayBase(destFloor);
      const firstShown=first.map(p=>({...p,z:p.z-(originFloor-1)*190+originBase}));
      const secondShown=second.map(p=>({...p,z:p.z-(destFloor-1)*190+destBase}));
      const vertical=[{x:stairX,y:stairY,z:originBase+48},{x:stairX,y:stairY,z:destBase+48}];
      route=svgPolyline(firstShown)+svgPolyline(vertical,"iso-route iso-route-vertical")+svgPolyline(secondShown);
      const start=iso(firstShown[0].x,firstShown[0].y,firstShown[0].z+8),end=iso(secondShown[secondShown.length-1].x,secondShown[secondShown.length-1].y,secondShown[secondShown.length-1].z+8);
      markers=`<circle cx="${start.x}" cy="${start.y}" r="10" fill="#287b70" stroke="white" stroke-width="4"/><circle cx="${end.x}" cy="${end.y}" r="10" fill="#1878c8" stroke="white" stroke-width="4"/>`;
    }
  }
  host.innerHTML=`<svg viewBox="0 -180 1120 950" role="img" aria-label="${visibleFloors.length===1?`Architectural cutaway of E Block Floor ${visibleFloors[0]}`:`Architectural cutaway showing E Block Floors ${visibleFloors.join(" and ")}`}"><defs><filter id="buildingShadow" x="-20%" y="-20%" width="150%" height="160%"><feDropShadow dx="4" dy="9" stdDeviation="6" flood-color="#35423b" flood-opacity=".2"/></filter></defs><g filter="url(#buildingShadow)">${layers.join("")}${route}${markers}</g></svg>`;
  host.querySelectorAll("[data-room]").forEach(g=>{const choose=()=>{const r=g.dataset.room;const f=g.dataset.floor;if(!$("#originInput").value){$("#originInput").value=r;$("#originFloor").value=f;}else{$("#destinationInput").value=r;$("#destFloor").value=f;}updateRouteDetails();};g.addEventListener("click",choose);g.addEventListener("keydown",e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();choose();}});});
}
function setSteps(title,steps){$("#routeStepsTitle").textContent=title;$("#routeSteps").innerHTML=steps.map(s=>`<li>${escapeHtml(s)}</li>`).join("");}
function updateRouteDetails(){
  const origin=resolveRoom($("#originInput").value,Number($("#originFloor").value)),dest=resolveRoom($("#destinationInput").value,Number($("#destFloor").value));
  selectedOriginId=origin?.id||"";selectedRoomId=dest?.id||"";selectedOriginFloor=$("#originFloor").value;selectedDestFloor=$("#destFloor").value;
  if(!origin||!dest){
    setSteps("Your route will appear here",["Enter your current room or facility.","Enter your destination and select its floor.","Press Show route to generate directions."]);
  }else if(selectedOriginFloor!==selectedDestFloor){
    const stair=(origin.side.includes("right")||dest.side.includes("right"))?"Right Staircase":"Left Staircase";
    const direction=Number(selectedDestFloor)>Number(selectedOriginFloor)?"up":"down";
    setSteps(`${origin.id} → ${dest.id}`,[`Start at ${origin.name} on Floor ${selectedOriginFloor}.`,`Exit into the nearest open walkway; follow the blue line to the ${stair}.`,`Use the staircase and go ${direction} from Floor ${selectedOriginFloor} to Floor ${selectedDestFloor}.`,`Exit the staircase on Floor ${selectedDestFloor}.`,`Follow the orange corridor route to ${dest.name}.`,`You have reached ${dest.name}.`]);
  }else{
    const side=r=>r.side.includes("left")?"left":r.side.includes("right")?"right":"central";
    const startSide=side(origin),destSide=side(dest);
    const startVia=origin.side==="left-outer"?"Use the open left-side passage beside the outer labs.":origin.side==="right-outer"?"Use the open right-side passage beside the outer labs.":origin.type==="Washroom"?"Exit into the side passage beside the washrooms.":origin.type==="Stairs"?"Exit the staircase into the side passage.":"Enter the open corridor through the room doorway.";
    const destVia=dest.side==="left-outer"?"Follow the left-side passage, then enter the classroom from its corridor door.":dest.side==="right-outer"?"Follow the right-side passage, then enter the classroom from its corridor door.":dest.type==="Staff Room"?"Follow the central passage and enter the staffroom on the correct side.":dest.type==="Computer Lab"?"Follow the side passage to the computer lab entrance.":dest.type==="Washroom"?"Use the opening beside the washrooms to reach the washroom entrance.":`Follow the central corridor to the ${destSide} side and enter ${dest.name}.`;
    setSteps(`${origin.id} → ${dest.id}`,[`Start at ${origin.name}.`,startVia,`Follow the marked open walkway; pass through the gap between the room blocks, not through classrooms.`,destVia,`You have reached ${dest.name}.`]);
  }
  renderFloorplan();
}
function initFloorplan(){
  const originInput=$("#originInput");if(!originInput||originInput.dataset.ready)return;originInput.dataset.ready="1";
  $("#locationOptions").innerHTML=makeFloorRooms(1).map(r=>`<option value="${r.id}">${escapeHtml(r.name)}</option>`).join("");
  $("#routeRoomBtn").addEventListener("click",()=>{
    const of=$("#originFloor").value,df=$("#destFloor").value;
    const o=resolveRoom(originInput.value,Number(of)),d=resolveRoom($("#destinationInput").value,Number(df));
    if(!o){toast("Enter a valid current room or facility, such as E019.");return;}
    if(!d){toast("Enter a valid destination, such as E042 or Seminar Hall.");return;}
    originInput.value=o.id;$("#destinationInput").value=d.id;updateRouteDetails();
  });
  ["originInput","destinationInput","originFloor","destFloor"].forEach(id=>$("#"+id).addEventListener("change",updateRouteDetails));
  $("#toggle3d").addEventListener("click",()=>{const host=$("#floorplanCanvas");const flat=host.classList.toggle("topdown-view");$("#toggle3d").textContent=flat?"3D view":"Top view";});
  $("#clearRoomRoute").addEventListener("click",()=>{$("#originInput").value="";$("#destinationInput").value="";updateRouteDetails();});
  renderFloorplan();
}
function updateRouteDetails(){
  const origin=resolveRoom($("#originInput").value),dest=resolveRoom($("#destinationInput").value);
  selectedOriginId=origin?.id||"";selectedRoomId=dest?.id||"";selectedOriginFloor=$("#originFloor").value;selectedDestFloor=$("#destFloor").value;
  if(!origin||!dest){setSteps("Your route will appear here",["Enter your current location (room number or facility).","Enter your destination and select its floor.","Press Show route to generate directions."]);}
  else if(selectedOriginFloor!==selectedDestFloor){
    const stair=origin.side.includes("left")?"Left Staircase":"Right Staircase";
    const direction=Number(selectedDestFloor)>Number(selectedOriginFloor)?"up":"down";
    setSteps(`${origin.id} → ${dest.name}`,[`Start at ${origin.name} on Floor ${selectedOriginFloor}.`,`Walk out towards the central corridor.`,`Turn towards the ${stair} and follow the corridor signs.`,`Take the stairs ${direction} to Floor ${selectedDestFloor}.`,`At the landing, follow the corridor towards ${dest.name}.`,`The detailed destination-floor map will be enabled when that floor plan is added.`]);
  }else{
    const side=r=>r.side.includes("left")?"left":r.side.includes("right")?"right":"centre";
    const steps=[`Start at ${origin.name}.`,`Leave the room and enter the central corridor.`,origin.side===dest.side?`Continue along the corridor on the ${side(origin)} side.`:`Follow the central corridor towards the ${side(dest)} side.`,dest.type==="Staff Room"?`Look for the staffroom doors on the ${side(dest)} wall.`:dest.type==="Computer Lab"?`Continue to the far ${side(dest)} end and enter the computer lab.`:dest.type==="Seminar Hall"?"Continue towards the top end of the central corridor and enter the Seminar Hall.":`Turn ${side(dest)==="left"?"left":side(dest)==="right"?"right":"ahead"} at ${dest.id}.`,`You have reached ${dest.name}.`];
    setSteps(`${origin.id} → ${dest.id}` ,steps);
  }
  renderFloorplan();
}
function initFloorplan(){
  const originInput=$("#originInput");if(!originInput||originInput.dataset.ready)return;originInput.dataset.ready="1";
  $("#locationOptions").innerHTML=eBlockRooms.map(r=>`<option value="${r.id}">${escapeHtml(r.name)}</option>`).join("");
  $("#routeRoomBtn").addEventListener("click",()=>{
    const o=resolveRoom(originInput.value),d=resolveRoom($("#destinationInput").value);
    if(!o){toast("Enter a valid current room or facility, such as E019.");return;}
    if(!d){toast("Enter a valid destination, such as E042 or Seminar Hall.");return;}
    originInput.value=o.id;$("#destinationInput").value=d.id;updateRouteDetails();
  });
  ["originInput","destinationInput","originFloor","destFloor"].forEach(id=>$("#"+id).addEventListener("change",updateRouteDetails));
  $("#toggle3d").addEventListener("click",()=>{const host=$("#floorplanCanvas");const flat=host.classList.toggle("topdown-view");$("#toggle3d").textContent=flat?"3D view":"Top view";});
  $("#clearRoomRoute").addEventListener("click",()=>{$("#originInput").value="";$("#destinationInput").value="";updateRouteDetails();});
  renderFloorplan();
}
async function loadCampus(){
  try{
    initFloorplan();
    const [data,faculty]=await Promise.all([api("/api/campus"),api("/api/faculty")]);
    facultyDirectory=faculty;
    $("#facultyOptions").innerHTML=faculty.map(f=>`<option value="${escapeHtml(f.name)}">${escapeHtml(f.name)} · ${escapeHtml(f.cabinNumber)}</option>`).join("");
    $("#locationOptions").innerHTML=makeFloorRooms(1).map(r=>`<option value="${r.id}">${escapeHtml(r.name)}</option>`).join("")+faculty.map(f=>`<option value="${escapeHtml(f.name)}">${escapeHtml(f.name)} · Cabin ${escapeHtml(f.cabinNumber)}</option>`).join("");
    $("#facultyResults").innerHTML=faculty.map(f=>`<article class="location-card faculty-card"><div class="loc-icon">♙</div><span class="loc-type">${escapeHtml(f.department)}</span><h3>${escapeHtml(f.name)}</h3><p>Assigned staffroom / cabin: <strong>${escapeHtml(f.cabinNumber)}</strong></p><p>Floor ${escapeHtml(String(f.floor))}</p><span class="fine">${escapeHtml(f.allocationType)}</span><button class="secondary faculty-route-btn" data-faculty="${escapeHtml(f.id)}">Navigate here</button></article>`).join("");
    $$(".faculty-route-btn").forEach(btn=>btn.addEventListener("click",()=>{
      const f=facultyDirectory.find(x=>x.id===btn.dataset.faculty);if(!f)return;
      $("#destinationInput").value=f.name;$("#destFloor").value=String(f.floor||1);
      $("#directoryPage").scrollIntoView({behavior:"smooth",block:"start"});
      updateRouteDetails();
    }));
    if(!$("#facultyGoBtn").dataset.ready){
      $("#facultyGoBtn").dataset.ready="1";
      $("#facultyGoBtn").addEventListener("click",()=>{
        const q=$("#facultySearch").value.trim().toLowerCase();
        const f=facultyDirectory.find(x=>x.name.toLowerCase()===q || x.name.toLowerCase().includes(q));
        if(!f){toast("Choose a faculty member from the suggestions.");return;}
        $("#destinationInput").value=f.name;$("#destFloor").value=String(f.floor||1);
        updateRouteDetails();
      });
    }
    const renderCampus=data=>$("#campusResults").innerHTML=data.length?data.map(x=>`<article class="location-card"><div class="loc-icon">⌖</div><span class="loc-type">${escapeHtml(x.type)}</span><h3>${escapeHtml(x.name)}</h3><p>${escapeHtml(x.block)} · ${escapeHtml(x.floor)}</p><p>${escapeHtml(x.landmark)}</p><div class="directions">${escapeHtml(x.directions)}</div></article>`).join(""):`<div class="empty">No campus facilities are listed.</div>`;
    renderCampus(data);
  }catch(e){toast(e.message);}
}
async function loadNotifications(){
  try{const data=await api("/api/notifications");$("#notificationsList").innerHTML=data.length?data.map(n=>`<article class="list-card"><span class="type-tag">Possible match</span><h3>${escapeHtml(n.message)}</h3><p>Found listing: ${escapeHtml(n.title)} · ${escapeHtml(n.location||"Location not specified")}</p></article>`).join(""):`<div class="empty">No possible matches right now. We'll show suggestions when a found post shares words with one of your lost reports.</div>`;}
  catch(e){toast(e.message);}
}
async function loadChats(){
  try{const chats=await api("/api/chats");$("#chatsList").innerHTML=chats.length?chats.map(c=>`<article class="chat-card"><div><h3>${escapeHtml(c.itemTitle)}</h3><p>Conversation with ${escapeHtml(c.otherName)} · ${c.messages.length} messages</p></div><button class="primary" data-open-chat="${c.claimId}">Open chat</button></article>`).join(""):`<div class="empty">No chats yet. A chat opens after the finder approves a claim.</div>`;
  $$("[data-open-chat]").forEach(b=>b.addEventListener("click",()=>openChat(b.dataset.openChat)));
  }catch(e){toast(e.message);}
}
async function openChat(id){
  activeChat=id;
  try{const chats=await api("/api/chats");const c=chats.find(x=>x.claimId===id);if(!c)return;
    $("#chatTitle").textContent=c.itemTitle+" · "+c.otherName;
    renderMessages(c.messages);$("#chatDialog").showModal();
  }catch(e){toast(e.message);}
}
function renderMessages(messages){
  $("#messageList").innerHTML=messages.map(m=>`<div class="message ${m.senderId===me.id?"mine":""}"><small>${escapeHtml(m.senderName)} · ${new Date(m.createdAt).toLocaleTimeString()}</small>${escapeHtml(m.body)}</div>`).join("");
  $("#messageList").scrollTop=$("#messageList").scrollHeight;
}
$("#messageForm").addEventListener("submit",async e=>{
  e.preventDefault();const body=e.target.body.value.trim();if(!body||!activeChat)return;
  try{await api(`/api/chats/${activeChat}/messages`,{method:"POST",body:JSON.stringify({body})});e.target.reset();const chats=await api("/api/chats");const c=chats.find(x=>x.claimId===activeChat);if(c)renderMessages(c.messages);}
  catch(err){toast(err.message);}
});
if(token) boot(); else showAuth();
