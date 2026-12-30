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
      const data = await api("/api/my-feedback"), rows = data.feedback || [];
      $f("#feedbackSummary").innerHTML = "";
      $f("#feedbackList").innerHTML = rows.length ? rows.map(item =>
        '<article class="complaint"><div><h4>'+escf(item.title)+' · '+escf(item.public_id)+'</h4><p>'+escf(item.note || "No additional comment")+'</p></div><div class="case-actions"><span class="badge">'+escf(item.outcome)+'</span><small>'+new Date(item.created_at).toLocaleString()+'</small></div></article>'
      ).join("") : '<div class="empty">No feedback submitted yet. Verify completed repairs from My complaints.</div>';
    } catch (e) { toast(e.message); }
  }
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
})();