(function(){ try { window.__gl && window.__gl.apply && window.__gl.apply(); } catch(e){} })();
(function(){
  "use strict";
  var URL_='https://ounpnthdxpbnyxfiwvsa.supabase.co', KEY='sb_publishable_OnhRtyaUazhnpuaaBPAoQA_Ho0elK_A';
  var AK='gymlog.auth', SK='gymlog.sync';
  function $(i){return document.getElementById(i);}
  function T(k,v){return window.__gl.t(k,v);}
  function lsg(k){try{return JSON.parse(localStorage.getItem(k)||'null');}catch(e){return null;}}
  function lss(k,v){try{if(v==null)localStorage.removeItem(k);else localStorage.setItem(k,JSON.stringify(v));}catch(e){}}
  var auth=lsg(AK), timer=null, pushing=false, syncing=false, lastSync='';
  function req(path,opt){
    opt=opt||{}; var h={apikey:KEY,'Content-Type':'application/json'};
    if(opt.tok) h.Authorization='Bearer '+opt.tok;
    if(opt.prefer) h.Prefer=opt.prefer;
    return fetch(URL_+path,{method:opt.method||'GET',headers:h,body:opt.body?JSON.stringify(opt.body):undefined}).then(function(r){
      return r.text().then(function(t){var j=null;try{j=t?JSON.parse(t):null;}catch(e){} if(!r.ok){var er=new Error((j&&(j.msg||j.message||j.error_description))||('HTTP '+r.status));er.status=r.status;throw er;} return j;});
    });
  }
  function setSession(r){
    auth={access:r.access_token,refresh:r.refresh_token,exp:Date.now()+(r.expires_in||3600)*1000-60000,uid:r.user.id,email:r.user.email};
    var prev=lsg('gymlog.lastuid'); lss('gymlog.lastuid',auth.uid);
    if(prev&&prev!==auth.uid&&window.__gl.reset) window.__gl.reset();
    lss(AK,auth);
  }
  function token(){
    if(!auth) return Promise.reject(new Error('signed out'));
    if(Date.now()<auth.exp) return Promise.resolve(auth.access);
    return req('/auth/v1/token?grant_type=refresh_token',{method:'POST',body:{refresh_token:auth.refresh}}).then(function(r){setSession(r);return auth.access;});
  }
  function ui(){
    var on=!!auth;
    $('acctChip').textContent=on?(auth.email.split('@')[0].slice(0,10)):T('signIn');
    $('authForm').hidden=on; $('authOut').hidden=!on;
    $('authTitle').textContent=on?T('account'):T('signIn');
    $('authWho').textContent=on?auth.email:'';
    var l=window.__gl.lang();
    $('langEn').classList.toggle('pri',l==='en'); $('langEn').classList.toggle('sec',l!=='en');
    $('langAr').classList.toggle('pri',l==='ar'); $('langAr').classList.toggle('sec',l!=='ar');
  }
  window.__glLang=function(){ ui(); if(window.__glPill) window.__glPill(); };
  function status(k,v){ window.__glSS={k:k,v:v}; if(window.__glPill) window.__glPill(); }
  var again=false, dirtyT=null;
  function setDirty(v){ lss('gymlog.dirty',v?1:0); }
  /* pull, merge per record, push only if the merge changed the cloud copy; compare-and-swap on updated_at */
  function round(t,n){
    return req('/rest/v1/app_state?select=data,updated_at&user_id=eq.'+auth.uid,{tok:t}).then(function(rows){
      var row=rows&&rows[0], local=window.__gl.get();
      var merged=row?GLCore.merge(local,row.data):local;
      if(row && GLCore.sig(merged)!==GLCore.sig(local)) window.__gl.replace(merged);
      if(row && GLCore.sig(merged)===GLCore.sig(row.data)) return;
      var now=new Date().toISOString();
      if(!row){
        return req('/rest/v1/app_state',{method:'POST',tok:t,prefer:'return=minimal',body:{user_id:auth.uid,data:merged,updated_at:now}}).catch(function(e){
          if(n<4) return round(t,n+1); throw e; });
      }
      return req('/rest/v1/app_state?user_id=eq.'+auth.uid+'&updated_at=eq.'+encodeURIComponent(row.updated_at),{method:'PATCH',tok:t,prefer:'return=representation',body:{data:merged,updated_at:now}}).then(function(r){
        if(r&&r.length) return;
        if(n<4) return round(t,n+1);
        throw new Error('conflict');
      });
    });
  }
  function syncNow(){
    if(!auth) return Promise.resolve();
    if(syncing){ again=true; return Promise.resolve(); }
    syncing=true; again=false; status('syncing');
    return token().then(function(t){ return round(t,0); }).then(function(){
      setDirty(false);
      status('synced',new Date().toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'}));
      return syncPhotos();
    }).catch(function(e){ setDirty(true); status('pending'); }).then(function(){
      syncing=false; if(again){ again=false; clearTimeout(dirtyT); dirtyT=setTimeout(syncNow,800); }
    });
  }
  window.__glSyncNow=syncNow;
  window.__glDirty=function(){
    if(!auth){ status('local'); return; }
    setDirty(true); status(navigator.onLine===false?'pending':'syncing');
    if(syncing){ again=true; return; }
    clearTimeout(dirtyT); dirtyT=setTimeout(syncNow,1500);
  };
  /* ---- photos in private storage: bucket machine-photos, path <uid>/<machineId>.jpg ---- */
  function b2blob(d){ var p=d.split(','), b=atob(p[1]), u=new Uint8Array(b.length); for(var i=0;i<b.length;i++) u[i]=b.charCodeAt(i); return new Blob([u],{type:'image/jpeg'}); }
  function blob2d(bl){ return new Promise(function(res,rej){ var f=new FileReader(); f.onload=function(){res(f.result);}; f.onerror=rej; f.readAsDataURL(bl); }); }
  /* PhotoStore: the ONLY place that knows where photos live (now Supabase Storage). To move to R2 or anywhere else, replace this object; put/get/del keep the same shapes. */
  var PhotoStore=(function(){
    function call(t,method,id,body,read){
      var h={apikey:KEY,Authorization:'Bearer '+t};
      if(body){ h['Content-Type']='image/jpeg'; h['x-upsert']='true'; }
      var base=read?'/storage/v1/object/authenticated/machine-photos/':'/storage/v1/object/machine-photos/';
      return fetch(URL_+base+auth.uid+'/'+encodeURIComponent(id)+'.jpg',{method:method,headers:h,body:body});
    }
    return {
      put:function(t,id,blob){ return call(t,'PUT',id,blob).then(function(r){ return r.ok; }); },
      get:function(t,id){ return call(t,'GET',id,null,1).then(function(r){ return r.ok?r.blob():null; }); },
      del:function(t,id){ return call(t,'DELETE',id).then(function(r){ return r.ok||r.status===404; }); }
    };
  })();
  var phBusy=false;
  function syncPhotos(){
    if(!auth||phBusy) return Promise.resolve();
    phBusy=true;
    var st=window.__gl.get(), jobs=[], redraw=false;
    return token().then(function(t){
      st.machines.forEach(function(m){
        var custom=/^custom:/.test(String(m.photo||'')), id=m.id;
        var data=localStorage.getItem('gymlog.ph.'+id), have=localStorage.getItem('gymlog.phv.'+id), up=localStorage.getItem('gymlog.phu.'+id);
        if(custom){
          if(data&&have===m.photo){
            if(up!==m.photo) jobs.push(PhotoStore.put(t,id,b2blob(data)).then(function(ok){ if(ok) localStorage.setItem('gymlog.phu.'+id,m.photo); }));
          } else {
            jobs.push(PhotoStore.get(t,id).then(function(bl){ if(!bl) return; return blob2d(bl).then(function(d){
              localStorage.setItem('gymlog.ph.'+id,d); localStorage.setItem('gymlog.phv.'+id,m.photo); localStorage.setItem('gymlog.phu.'+id,m.photo); redraw=true; }); }));
          }
        } else if(up){
          jobs.push(PhotoStore.del(t,id).then(function(ok){ if(ok){ ['ph','phv','phu'].forEach(function(p){ localStorage.removeItem('gymlog.'+p+'.'+id); }); } }));
        }
      });
      var del=(st.meta&&st.meta.del)||{}, ids={}; st.machines.forEach(function(m){ ids[m.id]=1; });
      for(var i=0;i<localStorage.length;i++){
        var k=localStorage.key(i); if(!k||k.indexOf('gymlog.phu.')!==0) continue;
        var id2=k.slice(11);
        if(!ids[id2] && del['m:'+id2] && Date.now()-del['m:'+id2]>30000){
          (function(id3){ jobs.push(PhotoStore.del(t,id3).then(function(ok){ if(ok){ ['ph','phv','phu'].forEach(function(p){ localStorage.removeItem('gymlog.'+p+'.'+id3); }); } })); })(id2);
        }
      }
      return Promise.all(jobs.map(function(j){ return j.catch(function(){}); }));
    }).catch(function(){}).then(function(){ phBusy=false; if(redraw&&window.__glImgs) window.__glImgs(); });
  }
  window.__glPhotos=function(){ if(auth) syncPhotos(); };
  function msg(k,good){ $('authMsg').textContent=k?T(k):''; $('authMsg').style.color=good?'#D6FF3C':'#FFB4AE'; }
  function creds(){return {email:$('authEmail').value.trim(),password:$('authPass').value};}
  $('acctChip').onclick=function(){ui();msg('');$('authBox').hidden=false;};
  $('authClose').onclick=function(){$('authBox').hidden=true;};
  $('langEn').onclick=function(){window.__gl.setLang('en');ui();};
  $('langAr').onclick=function(){window.__gl.setLang('ar');ui();};
  $('authIn').onclick=function(){
    var c=creds(); if(!c.email||c.password.length<6){msg('enterCreds');return;}
    msg('signingIn',true);
    req('/auth/v1/token?grant_type=password',{method:'POST',body:c}).then(function(r){
      setSession(r); ui(); msg(''); return syncNow().then(function(){$('authBox').hidden=true;window.__gl.toast(T('signedIn'));});
    }).catch(function(e){msg(/confirm/i.test(e.message)?'confirmFirst':(/invalid/i.test(e.message)?'wrongCreds':'wrongCreds'));});
  };
  $('authUp').onclick=function(){
    var c=creds(); if(!c.email||c.password.length<6){msg('enterCreds');return;}
    msg('creating',true);
    req('/auth/v1/signup',{method:'POST',body:c}).then(function(r){
      if(r&&r.access_token){setSession(r);ui();return syncNow().then(function(){$('authBox').hidden=true;});}
      msg('checkEmail',true);
    }).catch(function(e){$('authMsg').textContent=e.message;});
  };
  $('authSignOut').onclick=function(){auth=null;lss(AK,null);lss(SK,null);status('local');ui();$('authBox').hidden=true;window.__gl.toast(T('signedOut'));};
  var REDIR=location.origin+location.pathname;
  $('authGoogle').onclick=function(){ location.href=URL_+'/auth/v1/authorize?provider=google&redirect_to='+encodeURIComponent(REDIR); };
  $('authForgot').onclick=function(){
    var em=$('authEmail').value.trim(); if(!em){msg('needEmail');return;}
    req('/auth/v1/recover?redirect_to='+encodeURIComponent(REDIR),{method:'POST',body:{email:em}}).then(function(){msg('resetSent',true);}).catch(function(e){$('authMsg').textContent=e.message;});
  };
  function rmsg(k,good){ $('authResetMsg').textContent=k?T(k):''; $('authResetMsg').style.color=good?'#D6FF3C':'#FFB4AE'; }
  var recTok=null;
  $('authNewSave').onclick=function(){
    var pw=$('authNewPass').value; if(pw.length<6){rmsg('enterCreds');return;}
    req('/auth/v1/user',{method:'PUT',tok:recTok,body:{password:pw}}).then(function(){
      $('authReset').hidden=true; $('authNewPass').value=''; recTok=null; ui(); $('authBox').hidden=true; window.__gl.toast(T('passSaved'));
    }).catch(function(e){rmsg(/same|different/i.test(e.message)?null:'resetFail'); if(/same|different/i.test(e.message)) $('authResetMsg').textContent=e.message;});
  };
  /* return from Google sign-in or a reset email: tokens arrive in the URL hash */
  (function(){
    var h=location.hash||''; if(h.indexOf('access_token=')<0&&h.indexOf('error=')<0) return;
    var q={}; h.replace(/^#/,'').split('&').forEach(function(kv){var i=kv.indexOf('='); if(i>0) q[kv.slice(0,i)]=decodeURIComponent(kv.slice(i+1).replace(/\+/g,' '));});
    try{ history.replaceState(null,'',location.pathname+location.search); }catch(e){}
    if(!q.access_token){ $('authBox').hidden=false; $('authForm').hidden=false; $('authMsg').textContent=q.error_description||q.error; return; }
    req('/auth/v1/user',{tok:q.access_token}).then(function(u){
      setSession({access_token:q.access_token,refresh_token:q.refresh_token,expires_in:+q.expires_in||3600,user:u});
      ui();
      if(q.type==='recovery'){ recTok=q.access_token; $('authForm').hidden=true; $('authOut').hidden=true; $('authReset').hidden=false; rmsg(''); $('authBox').hidden=false; }
      return syncNow().then(function(){ if(q.type!=='recovery') window.__gl.toast(T('signedIn')); });
    }).catch(function(){ $('authBox').hidden=false; $('authMsg').textContent=T('resetFail'); });
  })();
  window.addEventListener('online',function(){ if(auth) syncNow(); });
  document.addEventListener('visibilitychange',function(){ if(auth&&!document.hidden) syncNow(); });
  ui(); status(auth?(lsg('gymlog.dirty')?'pending':'syncing'):'local');
  if(auth) syncNow();
})();
