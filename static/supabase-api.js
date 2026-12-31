/* RoadGuard Supabase data adapter. Keeps the existing UI's API contract while removing Flask. */
const sb = window.roadGuardSupabase;
const departments = {
  "Potholes":"Roads & Engineering","Road cracks and damaged roads":"Roads & Engineering",
  "Footpath and sidewalk damage":"Roads & Engineering","Drainage blockage":"Drainage",
  "Waterlogging and flooding":"Drainage","Garbage dumping":"Sanitation",
  "Overflowing public bins":"Sanitation","Streetlight failure":"Electrical",
  "Exposed wires and electrical hazards":"Electrical","Damaged electric poles":"Electrical",
  "Water pipeline leakage":"Water Supply","Sewage overflow":"Sanitation",
  "Public toilet and sanitation":"Sanitation","Stray animal issues":"Public Health",
  "Fallen trees and blocked roads":"Parks & Roads","Traffic signal damage":"Traffic",
  "Other civic issues":"General"
};
const triage = (title="",description="") => {
  const s=(title+" "+description).toLowerCase();
  const terms=[["Potholes",/pothole|road hole/],["Drainage blockage",/drain|sewer|sewage/],["Waterlogging and flooding",/flood|waterlog/],["Garbage dumping",/garbage|trash|dump/],["Streetlight failure",/street.?light|lamp/],["Water pipeline leakage",/pipe|water leak/],["Fallen trees and blocked roads",/fallen tree|tree fell/]];
  const category=(terms.find(x=>x[1].test(s))||["Other civic issues"])[0];
  return {category,department:departments[category]};
};
const profile=async()=>{const {data:{user},error}=await sb.auth.getUser();if(error||!user)throw Error("Please sign in.");const {data,error:e}=await sb.from("profiles").select("*").eq("id",user.id).single();if(e)throw e;return {id:user.id,name:data.full_name,role:data.role,city:data.city,preferred_language:data.preferred_language,email:data.email};};
const signed=async path=>{const {data,error}=await sb.storage.from("complaint-proofs").createSignedUrl(path,3600);if(error)throw error;return data.signedUrl;};
async function packComplaint(row){
 const [{data:owner,error:ownerError},{data:media,error:mediaError},{data:feedback,error:feedbackError}] = await Promise.all([
  sb.from("profiles").select("full_name,city").eq("id",row.user_id).maybeSingle(),
  sb.from("complaint_media").select("*").eq("complaint_id",row.id).order("created_at"),
  sb.from("feedback").select("*").eq("complaint_id",row.id).order("created_at")
 ]);
 if(ownerError)throw ownerError;if(mediaError)throw mediaError;if(feedbackError)throw feedbackError;
 const items=await Promise.all((media||[]).map(async m=>({id:m.id,filename:m.storage_path,stage:m.stage,kind:m.kind,url:await signed(m.storage_path)})));
 return {...row,citizen:{name:owner?.full_name,city:owner?.city},media:items,feedback:feedback||[]};
}
async function api(url,opts={}){
 const method=(opts.method||"GET").toUpperCase(), body=opts.body, json=opts.headers?.["Content-Type"]==="application/json"?JSON.parse(body||"{}"):null;
 const path=url.split("?")[0], query=new URLSearchParams(url.split("?")[1]||"");
 if(path==="/api/login"){
  const identity=String(json.identity||"").trim();
  let email=identity;
  if(!identity.includes("@")){
   const {data:matchedEmail,error:lookupError}=await sb.rpc("lookup_login_email",{input_username:identity});
   if(lookupError)throw lookupError;
   if(!matchedEmail)throw Error("No account found for that username.");
   email=matchedEmail;
  }
  const {data,error}=await sb.auth.signInWithPassword({email,password:json.password});
  if(error)throw error;
  try{return {user:await profile()};}
  catch(profileError){await sb.auth.signOut();throw profileError;}
 }
 if(path==="/api/register"){
  const {data,error}=await sb.auth.signUp({email:json.email,password:json.password,options:{data:{full_name:json.name,phone:json.phone,username:json.username,city:json.city,address:json.address,role:json.role}}});
  if(error)throw error;
  if(json.role==="municipal")return {message:"Municipal registration submitted. An administrator must approve this account before sign-in."};
  return {message:"Account created. Check your email if email confirmation is enabled, then sign in."};
 }
 if(path==="/api/me")return {user:await profile()};
 if(path==="/api/logout"){const {error}=await sb.auth.signOut();if(error)throw error;return {ok:true};}
 if(path==="/api/classify")return triage(json.title,json.description);
 if(path==="/api/complaints"&&method==="GET"){
  const me=await profile();let q=sb.from("complaints").select("*").order("created_at",{ascending:false});
  if(me.role==="municipal"){if(query.get("status"))q=q.eq("status",query.get("status"));if(query.get("severity"))q=q.eq("severity",query.get("severity"));if(query.get("category"))q=q.eq("category",query.get("category"));if(query.get("search"))q=q.or("public_id.ilike.%"+query.get("search")+"%,title.ilike.%"+query.get("search")+"%,location_text.ilike.%"+query.get("search")+"%");}
  const {data,error}=await q;if(error)throw error;return {complaints:await Promise.all((data||[]).map(packComplaint))};
 }
 if(path==="/api/complaints"&&method==="POST"){
  const me=await profile(),f=body, title=String(f.get("title")||"").trim(),description=String(f.get("description")||"").trim();
  if(!title||!description)throw Error("Add a title and description before submitting.");
  const severity=f.get("severity")||"Medium";
  if(!["Low","Medium","High","Critical"].includes(severity))throw Error("Choose a valid severity.");
  const files=f.getAll("media").filter(file=>file?.size);
  if(files.some(file=>file.size>30*1024*1024)||files.reduce((sum,file)=>sum+file.size,0)>30*1024*1024)throw Error("Total evidence upload must be 30 MB or less.");
  const t=triage(title,description),category=f.get("category")==="Auto detect"?t.category:f.get("category");
  const public_id="RG-"+new Date().toISOString().slice(2,10).replaceAll("-","")+"-"+crypto.randomUUID().slice(0,6).toUpperCase();
  const {data:c,error}=await sb.from("complaints").insert({public_id,user_id:me.id,title,description,category,severity,latitude:f.get("latitude")?Number(f.get("latitude")):null,longitude:f.get("longitude")?Number(f.get("longitude")):null,location_text:f.get("location_text"),department:departments[category]||t.department,status:"Submitted"}).select().single();
  if(error)throw error;
  for(const file of files){const p=c.id+"/original/"+me.id+"/"+crypto.randomUUID()+"-"+file.name;const {error:e}=await sb.storage.from("complaint-proofs").upload(p,file,{upsert:false});if(e)throw e;const {error:m}=await sb.from("complaint_media").insert({complaint_id:c.id,uploaded_by:me.id,storage_path:p,kind:file.type.startsWith("video/")?"video":"image",stage:"original"});if(m)throw m;}
  return {complaint_id:public_id};
 }
 if(path.startsWith("/api/complaints/")&&path.endsWith("/resolution")&&method==="POST"){
  const me=await profile(),pid=path.split("/")[3],f=body,stage=f.get("stage");
  if(!["before","after"].includes(stage))throw Error("Choose before or after repair evidence.");
  const files=f.getAll("media").filter(file=>file?.size);
  if(!files.length)throw Error("Upload at least one photo or video.");
  if(files.some(file=>file.size>30*1024*1024)||files.reduce((sum,file)=>sum+file.size,0)>30*1024*1024)throw Error("Total evidence upload must be 30 MB or less.");
  const {data:c,error}=await sb.from("complaints").select("*").eq("public_id",pid).single();if(error)throw error;
  let uploaded=0;for(const file of files){const p=c.id+"/"+stage+"/"+me.id+"/"+crypto.randomUUID()+"-"+file.name;const {error:e}=await sb.storage.from("complaint-proofs").upload(p,file);if(e)throw e;const {error:m}=await sb.from("complaint_media").insert({complaint_id:c.id,uploaded_by:me.id,storage_path:p,kind:file.type.startsWith("video/")?"video":"image",stage});if(m)throw m;uploaded++;}
  if(!uploaded)throw Error("Upload at least one supported image or video.");
  if(stage==="after"){
   const status="Resolved – Awaiting Citizen Verification";
   const {error:statusError}=await sb.from("complaints").update({status}).eq("id",c.id);
   if(statusError)throw statusError;
  }
  return {ok:true,uploaded,stage};
 }
 if(path.startsWith("/api/complaints/")&&path.endsWith("/feedback")&&method==="POST"){
  const me=await profile(),pid=path.split("/")[3],{data:c,error}=await sb.from("complaints").select("*").eq("public_id",pid).eq("user_id",me.id).single();if(error)throw error;
  if(c.status!=="Resolved – Awaiting Citizen Verification")throw Error("Complaint is not awaiting verification.");
  if(!["Completely Solved","Partially Solved","Not Solved"].includes(json.outcome))throw Error("Choose a valid feedback outcome.");
  const status=json.outcome==="Completely Solved"?"Closed":"Reopened";
  const {error:e}=await sb.from("feedback").insert({complaint_id:c.id,user_id:me.id,outcome:json.outcome,note:String(json.note||"").trim()});if(e)throw e;
  return {status};
 }
 if(path==="/api/stats"){const {data,error}=await sb.from("complaints").select("status");if(error)throw error;const counts={};for(const x of data)counts[x.status]=(counts[x.status]||0)+1;return {total:data.length,counts};}
 if(path==="/api/municipal/overview"){
  const [{data:cs,error},{data:fs,error:feedbackError}] = await Promise.all([sb.from("complaints").select("*"),sb.from("feedback").select("*,complaints(public_id,title,location_text,department),profiles(full_name)"),]);if(error)throw error;if(feedbackError)throw feedbackError;await profile();
  const by={};for(const c of cs){const k=c.department||"Unassigned";by[k]??={department:k,total:0,closed:0,pending:0,in_progress:0};by[k].total++;if(c.status==="Closed")by[k].closed++;if(["Submitted","Under Review","Reopened"].includes(c.status))by[k].pending++;if(c.status==="Work in Progress")by[k].in_progress++;}
  const feedback=(fs||[]).map(f=>({outcome:f.outcome,note:f.note,created_at:f.created_at,public_id:f.complaints?.public_id,title:f.complaints?.title,location_text:f.complaints?.location_text,citizen_name:f.profiles?.full_name,department:f.complaints?.department}));
  const totals={};feedback.forEach(f=>totals[f.outcome]=(totals[f.outcome]||0)+1);
  const {data:proofs,error:proofErr}=await sb.from("complaint_media").select("id,complaint_id").eq("stage","after");
  if(proofErr)throw proofErr;
  const proofIds=(proofs||[]).map(x=>x.id), complaintById=new Map((cs||[]).map(x=>[x.id,x]));
  let discussion=[],reaction_posts=[];
  if(proofIds.length){
   const [{data:comments,error:commentErr},{data:reactions,error:reactionErr}]=await Promise.all([
    sb.from("media_comments").select("id,media_id,user_id,comment,created_at").in("media_id",proofIds).order("created_at",{ascending:false}),
    sb.from("media_reactions").select("media_id,outcome").in("media_id",proofIds)
   ]);
   if(commentErr)throw commentErr;if(reactionErr)throw reactionErr;
   const ids=[...new Set((comments||[]).map(x=>x.user_id))];
   const {data:authors,error:authorErr}=ids.length?await sb.from("profiles").select("id,full_name").in("id",ids):{data:[],error:null};
   if(authorErr)throw authorErr;
   const authorMap=new Map((authors||[]).map(x=>[x.id,x.full_name]));
   const proofComplaint=new Map((proofs||[]).map(x=>[x.id,complaintById.get(x.complaint_id)]));
   discussion=(comments||[]).map(x=>{const item=proofComplaint.get(x.media_id)||{};return {comment:x.comment,created_at:x.created_at,citizen_name:authorMap.get(x.user_id)||"Citizen",public_id:item.public_id,title:item.title,location_text:item.location_text};});
   const grouped=new Map();
   for(const x of reactions||[]){const item=proofComplaint.get(x.media_id)||{};if(!item.id)continue;const key=item.id;if(!grouped.has(key))grouped.set(key,{public_id:item.public_id,title:item.title,completely_solved:0,partially_solved:0,not_solved:0});const row=grouped.get(key);if(x.outcome==="Completely Solved")row.completely_solved++;else if(x.outcome==="Partially Solved")row.partially_solved++;else if(x.outcome==="Not Solved")row.not_solved++;}
   reaction_posts=[...grouped.values()];
  }
  return {by_department:Object.values(by),feedback,feedback_totals:totals,by_locality:[],discussion,reaction_posts};
 }
 if(path==="/api/notifications"){const me=await profile(),{data,error}=await sb.from("notifications").select("*").eq("user_id",me.id).order("created_at",{ascending:false}).limit(50);if(error)throw error;return {notifications:(data||[]).map(n=>({...n,read:n.is_read})),unread:(data||[]).filter(n=>!n.is_read).length};}
 if(path==="/api/notifications/read"){const me=await profile();const {error}=await sb.from("notifications").update({is_read:true}).eq("user_id",me.id).eq("is_read",false);if(error)throw error;return {ok:true};}
 if(path==="/api/preferences"){const me=await profile();if(!["en","te","hi"].includes(json.language))throw Error("Unsupported language.");
  const {error}=await sb.from("profiles").update({preferred_language:json.language}).eq("id",me.id);if(error)throw error;return {language:json.language};}
 if(path==="/api/my-feedback"){
  const me=await profile();
  const [{data:submitted,error:feedbackError},{data:cases,error:caseError}]=await Promise.all([
   sb.from("feedback").select("*,complaints(public_id,title,description,location_text,status)").eq("user_id",me.id).order("created_at",{ascending:false}),
   sb.from("complaints").select("id,public_id,title,description,location_text,status,updated_at").eq("user_id",me.id).eq("status","Resolved – Awaiting Citizen Verification").order("updated_at",{ascending:false})
  ]);
  if(feedbackError)throw feedbackError;if(caseError)throw caseError;
  const ids=(cases||[]).map(c=>c.id);
  const {data:media,error:mediaError}=ids.length?await sb.from("complaint_media").select("id,complaint_id,storage_path,kind,stage,created_at").in("complaint_id",ids).in("stage",["before","after"]).order("created_at"):{data:[],error:null};
  if(mediaError)throw mediaError;
  const pending=await Promise.all((cases||[]).map(async c=>({...c,media:await Promise.all((media||[]).filter(m=>m.complaint_id===c.id).map(async m=>({id:m.id,kind:m.kind,stage:m.stage,url:await signed(m.storage_path)})))})));
  return {feedback:(submitted||[]).map(f=>({...f,public_id:f.complaints?.public_id,title:f.complaints?.title,description:f.complaints?.description,location_text:f.complaints?.location_text})),pending};
 }
 if(path==="/api/community/feed"){
  const me=await profile();
  const {data:rows,error}=await sb.from("complaints").select("*").order("updated_at",{ascending:false}).limit(100);
  if(error)throw error;
  const published=[];
  for(const c of rows||[]){
   const {data:media,error:meErr}=await sb.from("complaint_media").select("*").eq("complaint_id",c.id).in("stage",["before","after"]).order("created_at");
   if(meErr)throw meErr;
   const after=(media||[]).filter(m=>m.stage==="after");
   if(!after.length)continue;
   const [{data:owner},{data:allReactions,error:re},{data:allComments,error:ce}]=await Promise.all([
    sb.from("profiles").select("full_name,city").eq("id",c.user_id).maybeSingle(),
    sb.from("media_reactions").select("media_id,outcome,user_id").in("media_id",after.map(m=>m.id)),
    sb.from("media_comments").select("id,media_id,user_id,comment,created_at").in("media_id",after.map(m=>m.id)).order("created_at")
   ]);
   if(re)throw re;if(ce)throw ce;
   const authorIds=[...new Set((allComments||[]).map(x=>x.user_id))];
   const {data:authors,error:ae}=authorIds.length?await sb.from("profiles").select("id,full_name").in("id",authorIds):{data:[],error:null};
   if(ae)throw ae;
   const names=new Map((authors||[]).map(x=>[x.id,x.full_name]));
   const before=(media||[]).filter(m=>m.stage==="before");
   const toItem=async m=>({id:m.id,filename:m.storage_path,stage:m.stage,kind:m.kind,url:await signed(m.storage_path),
    reaction_counts:(allReactions||[]).filter(x=>x.media_id===m.id).reduce((o,x)=>(o[x.outcome]=(o[x.outcome]||0)+1,o),{}),
    my_reaction:(allReactions||[]).find(x=>x.media_id===m.id&&x.user_id===me.id)?.outcome||"",
    comments:(allComments||[]).filter(x=>x.media_id===m.id).map(x=>({...x,author:names.get(x.user_id)||"Citizen"}))});
   published.push({...c,citizen:{name:owner?.full_name,city:owner?.city},media:await Promise.all([...before,...after].map(toItem))});
  }
  return {complaints:published};
 }
 if(path.startsWith("/api/media/")&&path.endsWith("/reaction")&&method==="POST"){
  const me=await profile(),id=path.split("/")[3],outcome=json.outcome;
  if(!["Completely Solved","Partially Solved","Not Solved"].includes(outcome))throw Error("Choose a valid reaction.");
  const {error}=await sb.from("media_reactions").upsert({media_id:id,user_id:me.id,outcome,updated_at:new Date().toISOString()},{onConflict:"media_id,user_id"});
  if(error)throw error;return {ok:true};
 }
 if(path.startsWith("/api/media/")&&path.endsWith("/comments")&&method==="POST"){
  const me=await profile(),id=path.split("/")[3],comment=String(json.comment||"").trim();
  if(!comment||comment.length>1000)throw Error("Comment must contain 1–1000 characters.");
  const {error}=await sb.from("media_comments").insert({media_id:id,user_id:me.id,comment});
  if(error)throw error;return {ok:true};
 }
 throw Error("This feature is not yet migrated: "+path);
}
window.roadGuardApi=api;
