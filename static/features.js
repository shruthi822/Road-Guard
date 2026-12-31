(() => {
  const $f = (s) => document.querySelector(s);
  const escf = (s) => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const dict = {
    en:{overview:"Overview",report:"Report an issue",mine:"My complaints",all:"All complaints",departments:"Department work",feedback:"Citizen feedback",myfeedback:"My feedback",notifications:"Notifications",signout:"Sign out",newreport:"New report",reporttitle:"Report a civic issue",reporthelp:"Share clear details so the right municipal team can respond.",feedbacktitle:"How was the repair?",markread:"Mark all as read",submitfeedback:"Submit feedback",comments:"Comments",solved:"Completely solved",partial:"Partially solved",not:"Not solved"},
    te:{overview:"అవలోకనం",report:"సమస్యను నివేదించండి",mine:"నా ఫిర్యాదులు",all:"అన్ని ఫిర్యాదులు",departments:"శాఖల పనులు",feedback:"పౌరుల అభిప్రాయాలు",myfeedback:"నా అభిప్రాయం",notifications:"నోటిఫికేషన్లు",signout:"సైన్ అవుట్",newreport:"కొత్త ఫిర్యాదు",reporttitle:"పౌర సమస్యను నివేదించండి",reporthelp:"సంబంధిత మున్సిపల్ శాఖ స్పందించేందుకు వివరాలు ఇవ్వండి.",feedbacktitle:"పరిష్కారం ఎలా ఉంది?",markread:"అన్నీ చదివినట్లు గుర్తించండి",submitfeedback:"అభిప్రాయం పంపండి",comments:"వ్యాఖ్యలు",solved:"పూర్తిగా పరిష్కరించబడింది",partial:"పాక్షికంగా పరిష్కరించబడింది",not:"పరిష్కారం కాలేదు"},
    hi:{overview:"अवलोकन",report:"समस्या दर्ज करें",mine:"मेरी शिकायतें",all:"सभी शिकायतें",departments:"विभागीय कार्य",feedback:"नागरिक प्रतिक्रिया",myfeedback:"मेरी प्रतिक्रिया",notifications:"सूचनाएँ",signout:"साइन आउट",newreport:"नई शिकायत",reporttitle:"नागरिक समस्या दर्ज करें",reporthelp:"संबंधित नगर निगम विभाग को कार्रवाई करने के लिए विवरण दें।",feedbacktitle:"मरम्मत कैसी रही?",markread:"सभी को पढ़ा हुआ मानें",submitfeedback:"प्रतिक्रिया भेजें",comments:"टिप्पणियाँ",solved:"पूरी तरह हल",partial:"आंशिक रूप से हल",not:"हल नहीं हुआ"}
  };
  window.roadGuardApplyLanguage = function(lang) {
    const t = dict[lang] || dict.en;
    document.documentElement.lang = lang;
    const set = (selector, value) => { const el = $f(selector); if (el) el.textContent = value; };
    set('[data-view="dashboard"] span', t.overview);
    set('[data-view="report"] span', t.report);
    set('[data-view="complaints"] .citizen-nav', t.mine);
    set('[data-view="complaints"] .municipal-nav', t.all);
    set('[data-view="departments"] span', t.departments);
    set('[data-view="feedback"] .citizen-nav', t.myfeedback);
    set('[data-view="feedback"] .municipal-nav', t.feedback);
    const notificationLabel = $f('[data-view="notifications"] span'); if (notificationLabel && notificationLabel.firstChild) notificationLabel.firstChild.nodeValue = t.notifications + ' ';
    set("#logout", "↪ " + t.signout); set("#headerLogout", "↪ " + t.signout);
    set("#markAllRead", t.markread); set("#feedbackModal h2", t.feedbacktitle);
    set("#reportView h2", t.reporttitle); set("#reportView .section-intro p", t.reporthelp);
    const active = ["dashboard","report","complaints","departments","feedback","notifications"].find(v => !$f("#"+v+"View").classList.contains("hidden"));
    const titles = {dashboard:t.overview,report:t.report,complaints:me?.role==="municipal"?t.all:t.mine,departments:t.departments,feedback:me?.role==="municipal"?t.feedback:t.myfeedback,notifications:t.notifications};
    if (active) set("#pageTitle", titles[active]);
  };
  async function loadNotifications() {
    if (!me) return;
    try {
      const data = await api("/api/notifications");
      const rows = data.notifications || [], count = data.unread || 0;
      ["#notificationBadge","#bellBadge"].forEach(selector => {
        const el = $f(selector); if (!el) return;
        el.textContent = count; el.classList.toggle("hidden", count === 0);
      });
      $f("#notificationList").innerHTML = rows.length ? rows.map(n =>
        '<article class="notification-item '+(n.read?"read":"unread")+'"><div><b>'+escf(n.message)+'</b><small>'+new Date(n.created_at).toLocaleString()+'</small></div>'+(n.read?"":'<span class="unread-dot"></span>')+'</article>'
      ).join("") : '<div class="empty">No notifications yet. Complaint updates will appear here.</div>';
    } catch (e) { toast(e.message); }
  }
  async function loadCitizenFeedback() {
    try {
      const data = await api("/api/my-feedback"), rows = data.feedback || [], pending = data.pending || [];
      $f("#feedbackSummary").innerHTML = "";
      const mediaHtml = m => m.kind === "video"
        ? '<video class="community-media" controls preload="metadata" src="'+escf(m.url)+'"></video>'
        : '<img class="community-media" loading="lazy" src="'+escf(m.url)+'" alt="'+(m.stage==="after"?"Municipal after-repair proof":"Before-repair evidence")+'">';
      const pendingHtml = pending.map(item => {
        const before=(item.media||[]).filter(m=>m.stage==="before"), after=(item.media||[]).filter(m=>m.stage==="after");
        return '<article class="community-post"><div class="community-post-head"><div><b>Municipal Corporation · Repair proof submitted</b><small>'+escf(item.public_id)+' · '+new Date(item.updated_at).toLocaleString()+'</small></div><span class="badge">Awaiting your review</span></div><h3>'+escf(item.title)+'</h3><p>'+escf(item.description||"")+'</p><div class="proof-media-grid">'+before.map(m=>'<div><small>Before repair</small>'+mediaHtml(m)+'</div>').join("")+after.map(m=>'<div><small>After repair</small>'+mediaHtml(m)+'</div>').join("")+'</div><form class="my-feedback-form" data-public-id="'+escf(item.public_id)+'"><label>Was the issue resolved?<select name="outcome" required><option value="Completely Solved">Completely solved</option><option value="Partially Solved">Partially solved</option><option value="Not Solved">Not solved</option></select></label><label>Your comment / feedback<textarea name="note" rows="3" maxlength="1000" placeholder="Describe whether the repair is satisfactory or what remains unresolved"></textarea></label><button class="primary">Submit feedback</button></form></article>';
      }).join("");
      const submittedHtml = rows.map(item =>
        '<article class="complaint"><div><h4>'+escf(item.title)+' · '+escf(item.public_id)+'</h4><p>'+escf(item.note || "No additional comment")+'</p></div><div class="case-actions"><span class="badge">'+escf(item.outcome)+'</span><small>'+new Date(item.created_at).toLocaleString()+'</small></div></article>'
      ).join("");
      $f("#feedbackList").innerHTML = pendingHtml + submittedHtml || '<div class="empty">No municipal repair proofs or feedback yet. When the municipal team uploads resolution proof for your complaint, it will appear here for review.</div>';
    } catch (e) { toast(e.message); }
  }
  $f("#feedbackList").addEventListener("submit", async event => {
    const form=event.target.closest(".my-feedback-form");
    if(!form)return;
    event.preventDefault();
    const values=new FormData(form),id=form.dataset.publicId;
    const button=form.querySelector("button");button.disabled=true;
    try {
      await api("/api/complaints/"+id+"/feedback",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({outcome:values.get("outcome"),note:values.get("note")})});
      toast("Your repair feedback was submitted.");
      await loadCitizenFeedback();
      await refresh();
    } catch(e) { toast(e.message);button.disabled=false; }
  });
  const feedbackViewObserver = new MutationObserver(() => {
    if (me?.role === "citizen" && !$f("#feedbackView").classList.contains("hidden")) loadCitizenFeedback();
  });
  feedbackViewObserver.observe($f("#feedbackView"), {attributes:true,attributeFilter:["class"]});
  function openFeedback(id) {
    const item = complaints.find(c => c.public_id === id); if (!item) return;
    $f("#citizenFeedbackForm").elements.public_id.value = id;
    $f("#feedbackComplaintId").textContent = id + " · " + item.title;
    $f("#feedbackModal").classList.remove("hidden");
  }
  function closeFeedback() { $f("#feedbackModal").classList.add("hidden"); }
  async function saveLanguage(lang) {
    try {
      const data = await api("/api/preferences", {method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({language:lang})});
      me.preferred_language = data.language; window.roadGuardApplyLanguage(lang);
    } catch (e) { toast(e.message); }
  }
  document.addEventListener("click", event => {
    const verify = event.target.closest("[data-verify]");
    if (verify) { event.preventDefault(); event.stopImmediatePropagation(); openFeedback(verify.dataset.verify); }
  }, true);
  $f("#notificationBell").addEventListener("click", () => { showView("notifications"); loadNotifications(); });
  $f("#languageSelect").addEventListener("change", event => saveLanguage(event.target.value));
  $f("#markAllRead").addEventListener("click", async () => {
    try { await api("/api/notifications/read", {method:"POST",headers:{"Content-Type":"application/json"},body:"{}"}); loadNotifications(); }
    catch (e) { toast(e.message); }
  });
  $f("#citizenFeedbackForm").addEventListener("submit", async event => {
    event.preventDefault();
    const form = new FormData(event.target), id = form.get("public_id");
    try {
      await api("/api/complaints/"+id+"/feedback", {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({outcome:form.get("outcome"),note:form.get("note")})});
      closeFeedback(); toast("Feedback submitted. Thank you."); refresh(); loadNotifications();
    } catch (e) { toast(e.message); }
  });
  ["#closeFeedback","#cancelFeedback"].forEach(selector => $f(selector).addEventListener("click", closeFeedback));
  $f("#feedbackModal").addEventListener("click", event => { if (event.target.id === "feedbackModal") closeFeedback(); });
  document.addEventListener("click", event => {
    const nav = event.target.closest('[data-view="feedback"]');
    if (nav && me?.role === "citizen") setTimeout(loadCitizenFeedback, 0);
    const notificationNav = event.target.closest('[data-view="notifications"]');
    if (notificationNav) setTimeout(loadNotifications, 0);
    if (nav && me?.role === "municipal") setTimeout(loadMunicipalDiscussion, 500);
  });
  const originalShowApp = showApp;
  window.addEventListener("load", () => {
    const language = me?.preferred_language || "en";
    $f("#languageSelect").value = language;
    window.roadGuardApplyLanguage(language);
    loadNotifications();
  });
  const observer = new MutationObserver(() => {
    if (me) {
      $f("#languageSelect").value = me.preferred_language || "en";
      window.roadGuardApplyLanguage(me.preferred_language || "en");
      loadNotifications();
      observer.disconnect();
    }
  });
  observer.observe($f("#appView"), {attributes:true,attributeFilter:["class"]});
  setInterval(() => { if (me) loadNotifications(); }, 30000);
  async function loadMunicipalDiscussion() {
    try {
      const data=await api("/api/municipal/overview");
      const comments=data.discussion||[], reactions=data.reaction_posts||[];
      const section='<div class="section-head"><div><div class="eyebrow">COMMUNITY RESPONSE</div><h3>Comments on municipal repair proof</h3></div></div>'+
        (comments.length?comments.map(c=>'<article class="complaint"><div><h4>'+escf(c.title)+' · '+escf(c.public_id)+'</h4><p>'+escf(c.citizen_name)+' · '+escf(c.location_text||"Location not specified")+'</p><p>'+escf(c.comment)+'</p></div><small>'+new Date(c.created_at).toLocaleString()+'</small></article>').join(""):'<div class="empty">No comments on repair proof yet.</div>')+
        '<div class="section-head"><div><div class="eyebrow">CITIZEN REACTIONS</div><h3>Repair verification sentiment</h3></div></div>'+
        (reactions.length?reactions.map(r=>'<article class="complaint"><div><h4>'+escf(r.title)+' · '+escf(r.public_id)+'</h4><p>Completely solved: '+Number(r.completely_solved||0)+' · Partially solved: '+Number(r.partially_solved||0)+' · Not solved: '+Number(r.not_solved||0)+'</p></div></article>').join(""):'<div class="empty">No citizen reactions yet.</div>');
      $f("#feedbackList").insertAdjacentHTML("beforeend",section);
    } catch(e) { toast(e.message); }
  }
  async function loadCommunityFeed() {
    try {
      const data = await api("/api/community/feed"), posts = data.complaints || [];
      const mediaUrl = m => m.url;
      const mediaHtml = m => m.kind === "video"
        ? '<video class="community-media" controls preload="metadata" src="'+mediaUrl(m)+'"></video>'
        : '<img class="community-media" loading="lazy" src="'+mediaUrl(m)+'" alt="Municipal repair evidence">';
      $f("#communityList").innerHTML = posts.length ? posts.map(post => {
        const before = (post.media||[]).filter(m=>m.stage==="before");
        const after = (post.media||[]).filter(m=>m.stage==="after");
        const proof = after.map(m => {
          const counts=m.reaction_counts||{},mine=m.my_reaction||"";
          const comments=(m.comments||[]).map(c=>'<div class="community-comment"><b>'+escf(c.author)+'</b><span>'+escf(c.comment)+'</span><small>'+new Date(c.created_at).toLocaleString()+'</small></div>').join("");
          return '<div class="proof-card" data-media-id="'+m.id+'"><div class="proof-media-grid">'+before.map(b=>'<div><small>Before repair</small>'+mediaHtml(b)+'</div>').join("")+'<div><small>After repair</small>'+mediaHtml(m)+'</div></div><div class="reaction-row">'+
            ['Completely Solved','Partially Solved','Not Solved'].map((v,i)=>'<button type="button" class="reaction-button '+(mine===v?'selected':'')+'" data-reaction="'+v+'" data-media="'+m.id+'">'+['✓','◐','✕'][i]+' '+v+' <b>'+(counts[v]||0)+'</b></button>').join("")+
            '</div><div class="community-comments">'+comments+'</div><form class="community-comment-form" data-media="'+m.id+'"><input name="comment" maxlength="1000" required placeholder="Write a comment about this repair..."><button class="primary">Comment</button></form></div>';
        }).join("");
        return '<article class="community-post"><div class="community-post-head"><div class="municipal-avatar">MC</div><div><b>Municipal Corporation · Official repair update</b><small>'+escf(post.department||"Municipal department")+' · '+escf(post.location_text||post.citizen?.city||"Locality not specified")+'</small></div><span class="badge Closed">'+escf(post.status)+'</span></div><h3>'+escf(post.title)+'</h3><p class="community-description">'+escf(post.description)+'</p><div class="community-meta">'+escf(post.category)+' · '+escf(post.public_id)+'</div>'+proof+'</article>';
      }).join("") : '<div class="empty">No municipal repair proofs have been published in your city yet.</div>';
    } catch (e) { toast(e.message); }
  }
  document.addEventListener("click", async event => {
    const button=event.target.closest("[data-reaction][data-media]");
    if(!button)return;
    const id=button.dataset.media,outcome=button.dataset.reaction;
    try {
      await api("/api/media/"+id+"/reaction",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({outcome})});
      loadCommunityFeed();
    } catch(e) { toast(e.message); }
  });
  document.addEventListener("submit", async event => {
    const form=event.target.closest(".community-comment-form");
    if(!form)return;
    event.preventDefault();
    const id=form.dataset.media,comment=new FormData(form).get("comment");
    try {
      await api("/api/media/"+id+"/comments",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({comment})});
      form.reset(); loadCommunityFeed();
    } catch(e) { toast(e.message); }
  });
  document.addEventListener("click", event => {
    const nav=event.target.closest('[data-view="community"]');
    if(nav && me?.role==="citizen") setTimeout(loadCommunityFeed,0);
  });

})();