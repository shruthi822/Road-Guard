const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
let me=null,complaints=[],overview={};
const views=["dashboard","report","complaints","departments","community","feedback","notifications"];
const statuses=["Submitted","Under Review","Assigned","Work in Progress","Resolved – Awaiting Citizen Verification","Partially Resolved","Reopened","Closed"];
function toast(t){const x=$("#toast");x.textContent=t;x.classList.add("show");setTimeout(()=>x.classList.remove("show"),3000)}
async function api(url,opts={}){const r=await fetch(url,{credentials:"same-origin",...opts});let d={};try{d=await r.json()}catch{}if(!r.ok)throw Error(d.error||"Request failed");return d}
function esc(s){return String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
function showView(v){views.forEach(x=>$("#"+x+"View").classList.toggle("hidden",x!==v));$$(".nav").forEach(b=>b.classList.toggle("active",b.dataset.view===v));$("#pageTitle").textContent=({dashboard:"Overview",report:"Report an issue",complaints:me.role==="municipal"?"All complaints":"My complaints",departments:"Department work",community:"Community feed",feedback:me.role==="municipal"?"Citizen feedback":"My feedback",notifications:"Notifications"})[v];if(v==="complaints"&&me.role==="municipal"){$("#municipalFilters").classList.remove("hidden");$("#complaintsEyebrow").textContent="MUNICIPAL CASE REGISTER";$("#complaintsHeading").textContent="All citizen complaints";$("#complaintsSub").textContent="Review reports, inspect locations and assign repair responsibility."}else{$("#municipalFilters").classList.add("hidden")}refresh()}
function authMode(mode){$("#loginForm").classList.toggle("hidden",mode!=="login");$("#registerForm").classList.toggle("hidden",mode!=="register");$$(".tab").forEach(b=>b.classList.toggle("selected",b.dataset.auth===mode));$("#authMessage").textContent=""}
function showApp(){
 $("#authView").classList.add("hidden");$("#appView").classList.remove("hidden");$("#logout").classList.remove("hidden");$("#notificationNav").classList.remove("hidden");
 $("#userLabel").textContent=me.name+" · "+(me.role==="municipal"?"Municipal Corporation":"Citizen");
 $("#headerLogout").classList.remove("hidden");
 $("#welcomeTitle").textContent=me.role==="municipal"?"Municipal operations overview":"Welcome, "+me.name.split(" ")[0]+".";
 $$(".citizen-nav").forEach(x=>x.classList.toggle("hidden",me.role!=="citizen"));
 $$(".municipal-nav").forEach(x=>x.classList.toggle("hidden",me.role!=="municipal"));
 $("#dashboardView .welcome p").textContent=me.role==="municipal"?"Monitor community complaints, allocate repair work and verify service delivery.":"Every verified report moves your community forward.";
 const newBtn=$("[data-go=report]");if(newBtn)newBtn.classList.toggle("hidden",me.role!=="citizen");
 refresh();
}
async function refresh(){
 if(!me)return;
 try{
  let url="/api/complaints";
  if(me.role==="municipal"&&$("#complaintsView").classList.contains("view")&&!$("#complaintsView").classList.contains("hidden")){
   const p=new URLSearchParams();if($("#searchComplaints").value)p.set("search",$("#searchComplaints").value);if($("#filterStatus").value)p.set("status",$("#filterStatus").value);if($("#filterSeverity").value)p.set("severity",$("#filterSeverity").value);if($("#filterCategory").value)p.set("category",$("#filterCategory").value);url+="?"+p.toString();
  }
  const d=await api(url);complaints=d.complaints||[];renderComplaints();
  if(me.role==="municipal"){
   const s=await api("/api/stats");$("#mTotal").textContent=s.total;$("#mProgress").textContent=(s.counts.Assigned||0)+(s.counts["Work in Progress"]||0);$("#mVerify").textContent=s.counts["Resolved – Awaiting Citizen Verification"]||0;$("#mClosed").textContent=s.counts.Closed||0;
   overview=await api("/api/municipal/overview");renderDepartments();renderFeedback();
  }else{
   $("#mTotal").textContent=complaints.length;$("#mProgress").textContent=complaints.filter(x=>["Assigned","Work in Progress"].includes(x.status)).length;$("#mVerify").textContent=complaints.filter(x=>x.status.includes("Awaiting Citizen")).length;$("#mClosed").textContent=complaints.filter(x=>x.status==="Closed").length;
  }
 }catch(e){toast(e.message)}
}
function complaintCard(c){
 const municipal=me.role==="municipal";
 const who=c.citizen?.name?'<p>Citizen: '+esc(c.citizen.name)+' · '+esc(c.citizen.phone||c.citizen.email||"")+'</p>':"";
 const loc=c.location_text?'<p>⌖ '+esc(c.location_text)+'</p>':"";
 const feedback=c.feedback?.length?'<p>Latest feedback: '+esc(c.feedback[c.feedback.length-1].outcome)+'</p>':"";
 let actions=municipal?'<button class="secondary" data-manage="'+esc(c.public_id)+'">Assign / update</button>':(c.status.includes("Awaiting Citizen")?'<button class="secondary" data-verify="'+esc(c.public_id)+'">Verify repair</button>':"");
 if(municipal&&c.status==="Work in Progress")actions+='<button class="primary" data-manage="'+esc(c.public_id)+'">Complete work</button>';
 const media=(c.media||[]).map(m=>'<a target="_blank" rel="noopener" href="/uploads/'+encodeURIComponent(m.filename)+'">'+(m.stage==="after"?"After-repair proof":m.stage==="before"?"Before-repair proof":"Citizen evidence")+'</a>').join(" · ");
 return '<article class="complaint case-card"><div class="case-main"><h4>'+esc(c.title)+' <span class="case-id">· '+esc(c.public_id)+'</span></h4><p>'+esc(c.category)+' · '+esc(c.department||"Unassigned")+' · '+new Date(c.created_at).toLocaleString()+'</p>'+who+loc+(c.assignee?'<p>Assigned to: '+esc(c.assignee)+'</p>':"")+feedback+(media?'<p>'+media+'</p>':"")+'</div><div class="case-actions"><span class="badge '+esc(c.severity)+'">'+esc(c.severity)+'</span><span class="badge">'+esc(c.status)+'</span>'+actions+'</div></article>';
}
function renderComplaints(){const html=complaints.length?complaints.map(complaintCard).join(""):'<div class="empty">No complaints match this view.</div>';$("#recentList").innerHTML=html;$("#allList").innerHTML=html;bindCaseButtons()}
function bindCaseButtons(){$$("[data-verify]").forEach(b=>b.onclick=()=>verify(b.dataset.verify));$$("[data-manage]").forEach(b=>b.onclick=()=>openManage(b.dataset.manage))}
function renderDepartments(){const rows=overview.by_department||[];$("#departmentList").innerHTML=rows.length?rows.map(d=>'<article class="department-card"><div class="eyebrow">MUNICIPAL DEPARTMENT</div><h3>'+esc(d.department)+'</h3><div class="dept-number">'+d.total+'</div><p>Total assigned complaints</p><div class="dept-stats"><span>Pending <b>'+d.pending+'</b></span><span>In progress <b>'+d.in_progress+'</b></span><span>Closed <b>'+d.closed+'</b></span></div><button class="text-btn" data-dept="'+esc(d.department)+'">View department cases →</button></article>').join(""):'<div class="empty">No department assignments yet. New reports will appear here.</div>';$$("[data-dept]").forEach(b=>b.onclick=()=>{showView("complaints");$("#searchComplaints").value="";toast("Use the complaint list to inspect and assign cases for "+b.dataset.dept)})}
function renderFeedback(){const totals=overview.feedback_totals||{};const keys=["Completely Solved","Partially Solved","Not Solved"];$("#feedbackSummary").innerHTML=keys.map(k=>'<article><span>'+k+'</span><b>'+Number(totals[k]||0)+'</b><small>Citizen responses</small></article>').join("");const rows=overview.feedback||[];$("#feedbackList").innerHTML=rows.length?rows.map(f=>'<article class="complaint"><div><h4>'+esc(f.title)+' <span class="case-id">· '+esc(f.public_id)+'</span></h4><p>'+esc(f.citizen_name)+' · '+esc(f.department||"Department pending")+' · '+esc(f.location_text||"Location not specified")+'</p><p>'+esc(f.note||"No additional comment")+'</p></div><div class="case-actions"><span class="badge">'+esc(f.outcome)+'</span><small>'+new Date(f.created_at).toLocaleString()+'</small></div></article>').join(""):'<div class="empty">No citizen feedback has been submitted yet. Feedback will appear after citizens verify repairs.</div>'}
function openManage(id){const c=complaints.find(x=>x.public_id===id);if(!c)return;const f=$("#manageForm");f.public_id.value=id;f.department.value=c.department||"General Civic Services";f.assignee.value=c.assignee||"";f.status.value=["Under Review","Assigned","Work in Progress","Reopened"].includes(c.status)?c.status:"Under Review";f.note.value="";$("#modalComplaintId").textContent=id+" · "+c.title;$("#resolutionForm").dataset.id=id;$("#manageModal").classList.remove("hidden")}
function closeManage(){$("#manageModal").classList.add("hidden")}
async function verify(id){const outcome=prompt("Citizen repair verification — enter exactly: Completely Solved, Partially Solved, or Not Solved");if(!outcome)return;const note=prompt("Tell the municipal team what is still wrong (optional)")||"";try{await api("/api/complaints/"+id+"/feedback",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({outcome,note})});toast("Your verification was submitted");refresh()}catch(e){toast(e.message)}}
$$(".nav").forEach(b=>b.onclick=()=>showView(b.dataset.view));$$("[data-go]").forEach(b=>b.onclick=()=>showView(b.dataset.go));$$(".tab").forEach(b=>b.onclick=()=>authMode(b.dataset.auth));
$("#loginForm").onsubmit=async e=>{e.preventDefault();try{const d=await api("/api/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(Object.fromEntries(new FormData(e.target)))});me=d.user;showApp()}catch(x){$("#authMessage").textContent=x.message}};
$("#registerForm").onsubmit=async e=>{e.preventDefault();try{const d=await api("/api/register",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(Object.fromEntries(new FormData(e.target)))});$("#authMessage").textContent=d.message;authMode("login")}catch(x){$("#authMessage").textContent=x.message}};
async function signOut(){try{await api("/api/logout",{method:"POST"})}finally{me=null;$("#appView").classList.add("hidden");$("#authView").classList.remove("hidden");$("#logout").classList.add("hidden");$("#headerLogout").classList.add("hidden");$("#notificationNav").classList.add("hidden");authMode("login");$("#loginForm").reset();toast("Signed out successfully")}}
$("#logout").onclick=signOut;
$("#headerLogout").onclick=signOut;
async function classifyCurrentIssue(){
 const title=$('[name=title]').value.trim(),description=$('[name=description]').value.trim();
 if(!title&&!description)return;
 try{
  const d=await api("/api/classify",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({title,description})});
  $("#triageResult").textContent="Suggested: "+d.category+" → "+d.department+" (municipal review required)";
  if($("#category").value==="Auto detect")$("#triageResult").textContent+=" · will be used when submitted";
 }catch(e){$("#triageResult").textContent="Automatic triage unavailable. Select a category manually."}
}
$('[name=title]').addEventListener("blur",classifyCurrentIssue);
$('[name=description]').addEventListener("blur",classifyCurrentIssue);
$("#category").addEventListener("change",()=>{if($("#category").value==="Auto detect")classifyCurrentIssue();else $("#triageResult").textContent="Selected category: "+$("#category").value});
$("#locate").onclick=()=>{if(!navigator.geolocation){$("#locationState").textContent="GPS unavailable; enter a landmark instead.";return}$("#locationState").textContent="Requesting GPS permission…";navigator.geolocation.getCurrentPosition(p=>{$('[name=latitude]').value=p.coords.latitude;$('[name=longitude]').value=p.coords.longitude;$("#locationState").textContent="Location captured: "+p.coords.latitude.toFixed(5)+", "+p.coords.longitude.toFixed(5)},()=>$("#locationState").textContent="Location unavailable. You can still submit with a landmark.")};
$("#reportForm").onsubmit=async e=>{e.preventDefault();try{const d=await api("/api/complaints",{method:"POST",body:new FormData(e.target)});$("#reportMessage").textContent="Submitted: "+d.complaint_id;e.target.reset();toast("Complaint submitted");showView("complaints")}catch(x){$("#reportMessage").textContent=x.message}};
$("#manageForm").onsubmit=async e=>{e.preventDefault();const f=new FormData(e.target),id=f.get("public_id");try{await api("/api/complaints/"+id,{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({department:f.get("department"),assignee:f.get("assignee"),status:f.get("status"),note:f.get("note")})});toast("Department assignment updated");closeManage();refresh()}catch(x){toast(x.message)}};
$("#resolutionForm").onsubmit=async e=>{e.preventDefault();const id=e.target.dataset.id;try{await api("/api/complaints/"+id+"/resolution",{method:"POST",body:new FormData(e.target)});toast(new FormData(e.target).get("stage")==="after"?"After-repair proof published for citizen verification":"Before-repair evidence uploaded");closeManage();refresh()}catch(x){toast(x.message)}};
$("#closeModal").onclick=closeManage;$("#cancelModal").onclick=closeManage;$("#manageModal").onclick=e=>{if(e.target.id==="manageModal")closeManage()};
["#searchComplaints","#filterStatus","#filterSeverity","#filterCategory"].forEach(sel=>$(sel).addEventListener(sel==="#searchComplaints"?"input":"change",()=>{if(me?.role==="municipal")refresh()}));
(async()=>{try{const d=await api("/api/me");me=d.user;showApp()}catch{authMode("login")}})();
