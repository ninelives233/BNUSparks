#!/usr/bin/env python3
"""Phase-B behaviour probes for the isolated audit server."""
import json, re, sys, time, traceback
from pathlib import Path
from playwright.sync_api import sync_playwright, TimeoutError as PWTimeout

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))
import collect

AUDIT = ROOT.parent
OUT = ROOT / 'out'
PROBE_OUT = OUT / 'probe'
B1_SHOTS = AUDIT / 'screenshots' / 'b1'
B4_SHOTS = AUDIT / 'screenshots' / 'b4'
SHEETS = AUDIT / 'contact-sheets'
for p in (PROBE_OUT, B1_SHOTS, B4_SHOTS, SHEETS): p.mkdir(parents=True, exist_ok=True)
BASE = 'http://127.0.0.1:8765'
DATA = collect.load_routes()
ACCOUNTS = DATA['accounts']
ROUTES = {r['name']: r for r in DATA['routes']}
COURSE = ROUTES['guest-course-direct']['path']
FILE_PDF = ROUTES['guest-file-pdf']['path']
FILE_ID = re.search(r'/file/(\d+)', FILE_PDF).group(1)
PENDING_ID = str(int(FILE_ID) + 125)

VPS = {
 '1280': {'width':1280,'height':800,'mobile':False},
 '390': {'width':390,'height':844,'mobile':True},
}

def slug(s): return re.sub(r'[^A-Za-z0-9_.-]+','_',s)[:130]

def context_for(browser, role='guest', vp='1280', theme='warm', mgmt=False, nav='burger'):
    v=VPS[vp]
    ctx=browser.new_context(viewport={'width':v['width'],'height':v['height']}, is_mobile=v['mobile'], has_touch=v['mobile'], accept_downloads=True)
    def init(theme=theme, nav=nav, mgmt=mgmt):
        try:
            value={"home_layout":"compact","color_theme":theme,"mobile_nav":nav,"default_view":"home","material_browse_mode":"directory","timetable_text_align":"left"}
            import json
            raw=json.dumps(value)
            localStorage=window.localStorage
            localStorage.setItem('bnusparks_appearance_guest',raw)
            if mgmt: localStorage.setItem('bnusparks_mgmt','1')
        except Exception as e: pass
    # use collect.py's proven init script, plus management flag in a second script
    ctx.add_init_script(collect.theme_init_script(theme, nav))
    if mgmt: ctx.add_init_script("(() => { try{localStorage.setItem('bnusparks_mgmt','1')}catch(e){} })()")
    collect.install_theme_response_overrides(ctx, theme)
    return ctx

def open_page(ctx, role, path, theme='warm'):
    page=ctx.new_page()
    if role!='guest': collect.inject_auth(page, BASE, ACCOUNTS[role])
    else:
        page.goto(BASE+'/', wait_until='domcontentloaded'); collect.wait_ready(page)
    if path!='/':
        page.goto(BASE+path, wait_until='domcontentloaded'); collect.wait_ready(page)
    collect.apply_theme(page, theme)
    try: page.wait_for_load_state('networkidle', timeout=5000)
    except Exception: pass
    page.wait_for_timeout(500)
    return page

def active_view(page):
    return page.evaluate("() => (document.querySelector('.view-section.active')||{}).id || ''")

def overlay_state(page, sel):
    return page.evaluate("""sel => {
      const el=document.querySelector(sel);
      function vis(x){ if(!x) return false; const cs=getComputedStyle(x),r=x.getBoundingClientRect(); return cs.display!='none'&&cs.visibility!='hidden'&&r.width>0&&r.height>0 }
      if(!el||!vis(el)) return {exists:!!el,visible:false};
      const dialog=el.matches('[role=dialog],dialog')?el:el.querySelector('[role=dialog],dialog');
      const target=dialog||el;
      const labelled=target.getAttribute('aria-labelledby'); let name=target.getAttribute('aria-label')||'';
      if(labelled){const l=document.getElementById(labelled); if(l) name=(l.innerText||l.textContent||'').trim()}
      if(!name) name=(target.querySelector('h1,h2,h3,.modal-title,.rd-title')||{}).innerText||'';
      return {exists:true,visible:true,html_open:document.documentElement.style.overflow,body_overflow:getComputedStyle(document.body).overflow,body_position:getComputedStyle(document.body).position,html_overflow:getComputedStyle(document.documentElement).overflow,aria:{root_role:el.getAttribute('role'),root_modal:el.getAttribute('aria-modal'),effective_role:target.getAttribute('role'),effective_modal:target.getAttribute('aria-modal'),name:name.trim().slice(0,100)},rect:(()=>{const r=el.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}})()}
    }""", sel)

def is_closed(page, sel):
    st=overlay_state(page,sel); return not st.get('visible')

def active_info(page):
    return page.evaluate("""() => {
      const el=document.activeElement;
      function path(x){const p=[];let c=x;while(c&&c.nodeType===1&&p.length<5){let part=c.tagName.toLowerCase();if(c.id)part+='#'+c.id;if(c.className&&typeof c.className==='string')part+='.'+c.className.trim().split(/\\s+/).slice(0,2).join('.');p.unshift(part);c=c.parentElement}return p.join(' > ')}
      return el?{tag:el.tagName,id:el.id||'',classes:el.className&&typeof el.className==='string'?el.className:'',text:(el.innerText||el.value||el.getAttribute('aria-label')||'').trim().slice(0,80),path:path(el)}:null
    }""")

def run_open(page, spec):
    try:
        page.evaluate('() => { window.__probePendingId = '+PENDING_ID+' }')
        opener=page.evaluate(spec['open_script'])
        page.wait_for_timeout(spec.get('open_wait',700))
        try: page.wait_for_load_state('networkidle',timeout=2500)
        except Exception: pass
        return opener or spec.get('opener','(script)')
    except Exception as e:
        return 'OPEN_ERROR: '+str(e).split('\n')[0][:180]

def close_with_button(page, sel):
    return page.evaluate("""sel => {
      const root=document.querySelector(sel); if(!root) return {ok:false,reason:'missing'};
      const sels=['.modal-close','.rd-close','.preview-close','.mf-sheet-close','.plaza-close','.notif-drawer-close','[data-close]','[aria-label*="关闭"]','button.close'];
      let btn=null;
      for(const s of sels){btn=root.querySelector(s);if(btn)break}
      if(!btn){const arr=Array.from(root.querySelectorAll('button')).filter(b=>/关闭|取消|知道了/.test((b.innerText||b.getAttribute('aria-label')||'')));btn=arr[arr.length-1]||null}
      if(!btn)return {ok:false,reason:'no close button'};
      const r=btn.getBoundingClientRect();btn.click();return {ok:true,selector:btn.className||btn.id||btn.tagName,x:r.x,y:r.y}
    }""", sel)

JS_CLICK_OR_FUNC = """(args) => {
  const sels=args.selectors||[];
  for(const s of sels){const el=document.querySelector(s);if(el){el.click();return s}}
  if(args.fallback){ return eval(args.fallback) }
  throw new Error('no opener found')
}"""

def probe_overlay(browser, spec):
    vp=spec.get('vp','1280'); theme=spec.get('theme','warm'); role=spec.get('role','guest')
    ctx=context_for(browser,role,vp,theme,mgmt=spec.get('mgmt',False),nav=spec.get('nav','burger'))
    res={'name':spec['name'],'role':role,'viewport':vp,'theme':theme,'path':spec.get('path','/'),'selector':spec['selector']}
    page=None
    try:
      if spec.get('unreachable'):
        res.update({'status':'unreachable','reason':spec['unreachable']})
        (PROBE_OUT/(slug(spec['name'])+'.json')).write_text(json.dumps(res,ensure_ascii=False,indent=2),encoding='utf8')
        ctx.close(); return res
      page=open_page(ctx,role,spec.get('path','/'),theme)
      if spec.get('setup'):
        page.evaluate(spec['setup']); page.wait_for_timeout(spec.get('setup_wait',1000))
      res['pre_url']=page.url.replace(BASE,''); res['pre_view']=active_view(page)
      opener=run_open(page,spec); res['opener']=opener
      page.wait_for_timeout(300)
      st=overlay_state(page,spec['selector'])
      if not st.get('visible'):
        res['status']='open_failed'; res['open_state']=st; ctx.close(); return res
      res['status']='probed'
      res['aria']=st['aria']
      # focus-in
      ai=active_info(page)
      inside=page.evaluate("sel => {const r=document.querySelector(sel);return !!(r&&document.activeElement&&r.contains(document.activeElement))}",spec['selector'])
      res['focus_in']=inside; res['focus_in_element']=ai
      # trap
      first_out=None; presses=[]
      for i in range(15):
        page.keyboard.press('Tab'); page.wait_for_timeout(35)
        inf=active_info(page); inside=page.evaluate("sel => {const r=document.querySelector(sel);return !!(r&&document.activeElement&&r.contains(document.activeElement))}",spec['selector'])
        presses.append({'i':i+1,'inside':inside,'active':inf})
        if not inside and not first_out: first_out={'press':i+1,'active':inf}
      res['trap']={'escaped':bool(first_out),'first_outside':first_out,'presses':presses}
      res['scroll_lock']={'body_overflow':st.get('body_overflow'),'html_overflow':st.get('html_overflow'),'body_position':st.get('body_position'),'locked':st.get('body_overflow')=='hidden' or st.get('html_overflow')=='hidden' or st.get('body_position')=='fixed'}
      # Escape
      page.keyboard.press('Escape'); page.wait_for_timeout(400)
      res['esc']={'closed':is_closed(page,spec['selector'])}
      if not is_closed(page,spec['selector']): close_with_button(page,spec['selector']); page.wait_for_timeout(250)
      # backdrop
      opener2=run_open(page,spec); page.wait_for_timeout(300)
      st2=overlay_state(page,spec['selector'])
      if st2.get('visible'):
        rect=st2.get('rect') or {'x':0,'y':0}
        x=max(1,min(vpsafe(vp,'width')-2,int(rect['x']+8))); y=max(1,min(vpsafe(vp,'height')-2,int(rect['y']+8)))
        page.mouse.click(x,y); page.wait_for_timeout(400)
        res['backdrop']={'closed':is_closed(page,spec['selector']),'point':[x,y]}
      else: res['backdrop']={'closed':None,'error':'reopen failed','opener':opener2}
      if not is_closed(page,spec['selector']): close_with_button(page,spec['selector']); page.wait_for_timeout(250)
      # focus return: use close button when present
      opener3=run_open(page,spec); page.wait_for_timeout(300)
      active_before=active_info(page)
      closeinfo=close_with_button(page,spec['selector']); page.wait_for_timeout(450)
      after=active_info(page)
      res['focus_return']={'close_button':closeinfo,'active_after_close':after,'returned_to_opener':None}
      if closeinfo.get('ok'):
        # direct DOM object identity can only be assessed while reopening; approximate with selector/path equality to opener where possible
        res['focus_return']['returned_to_opener']= bool(after and str(opener3) in (after.get('path','')+after.get('id','')+after.get('classes','')))
      # history back
      before_url=page.url.replace(BASE,''); before_view=active_view(page)
      opener4=run_open(page,spec); page.wait_for_timeout(300)
      mid_url=page.url.replace(BASE,'')
      try:
        page.go_back(wait_until='domcontentloaded',timeout=3000)
      except Exception:
        page.evaluate('() => history.back()')
      page.wait_for_timeout(600)
      res['back_btn']={'before_url':before_url,'mid_url':mid_url,'after_url':page.url.replace(BASE,''),'before_view':before_view,'after_view':active_view(page),'closed':is_closed(page,spec['selector']),'url_unchanged':page.url.replace(BASE,'')==before_url,'view_unchanged':active_view(page)==before_view}
      try:
        if not is_closed(page,spec['selector']): close_with_button(page,spec['selector'])
      except Exception: pass
      (PROBE_OUT/(slug(spec['name'])+'.json')).write_text(json.dumps(res,ensure_ascii=False,indent=2),encoding='utf8')
      ctx.close(); return res
    except Exception as e:
      res['status']='error'; res['error']=str(e).split('\n')[0][:500]; res['traceback']=traceback.format_exc()[-1500:]
      try: page and page.screenshot(path=str(PROBE_OUT/(slug(spec['name'])+'-error.png')))
      except Exception: pass
      (PROBE_OUT/(slug(spec['name'])+'.json')).write_text(json.dumps(res,ensure_ascii=False,indent=2),encoding='utf8')
      try: ctx.close()
      except Exception: pass
      return res

def vpsafe(vp,k): return VPS[vp][k]

def spec(name, role, path, selector, open_script, **kw):
    d={'name':name,'role':role,'path':path,'selector':selector,'open_script':open_script}; d.update(kw); return d

def os_click(selectors, fallback=None):
    return {'selectors':selectors,'fallback':fallback}

def oscript(selectors, fallback=None):
    return "(args) => { for(const s of args.selectors){const el=document.querySelector(s); if(el){el.click(); return s}}; if(args.fallback){ return eval(args.fallback)}; throw new Error('no opener') }".replace('args.selectors',json.dumps(selectors)).replace('args.fallback',json.dumps(fallback))

# Dynamic opening snippets are JavaScript, not Python. They click real visible controls where practical,
# falling back to the same global function the control invokes when dynamic markup makes a stable selector impossible.
def overlay_specs():
  login_open=oscript(['#headerLogin button','#headerLogin a','button[onclick*="showLoginModal"]'],'(()=>{showLoginModal();return "function:showLoginModal"})()')
  return [
   spec('login-modal','guest','/', '#loginModal', login_open),
   spec('register','guest','/', '#registerModal', "(()=>{showLoginModal();const el=document.querySelector('#loginModal a[onclick*=showRegister]');if(el){el.click();return '#loginModal a[onclick*=showRegister]'}showRegister();return 'function:showRegister'})()"),
   spec('forgot-password','guest','/', '#forgotPwdModal', "(()=>{showLoginModal();const el=document.querySelector('#loginModal a[onclick*=showForgotPassword]');if(el){el.click();return '#loginModal a[onclick*=showForgotPassword]'}showForgotPassword();return 'function:showForgotPassword'})()"),
   spec('upload-modal-course','user',COURSE,'#uploadModal',oscript(['.fa-upload-btn'],'(()=>{showUploadModal("AUDIT101","审计学导论",1);return "function:showUploadModal"})()')),
   spec('file-report-modal','user',FILE_PDF,'.report-overlay',oscript(['#fdRepBtn'],'(()=>{openReportModal(%s,1);return "function:openReportModal"})()'%FILE_ID)),
   spec('preview-modal-course','user',COURSE,'.preview-overlay',oscript(['.pv-link'],'(()=>{showPreview(%s);return "function:showPreview"})()'%FILE_ID)),
   spec('explorer-new-folder','admin',COURSE,'.admin-reject-overlay',oscript(['.mgmt-new-btn'],'(()=>{showNewFolderDialog(9);return "function:showNewFolderDialog"})()'),mgmt=True),
   spec('explorer-rename','admin',COURSE,'.admin-reject-overlay','',unreachable='rename uses native window.prompt(), not a custom overlay'),
   spec('explorer-delete-folder','admin',COURSE,'.admin-reject-overlay',oscript(['.fc-card-menu-btn'],'(()=>{_showDeleteDialog(9,{name:"审计学导论"});return "function:_showDeleteDialog"})()'),setup="(()=>{const b=document.querySelector('.fc-card-menu-btn');if(b){b.click();setTimeout(()=>{const it=Array.from(document.querySelectorAll('.fc-menu-item')).find(x=>/删除/.test(x.innerText));if(it)it.click()},80);return '.fc-card-menu-btn + menu delete'}return 'no menu button'})()",mgmt=True),
   spec('batch-edit-dialog','admin',COURSE,'.admin-reject-overlay',oscript(['#batchEditBtn','#mfBatchEditBtn'],'(()=>{showBatchEditDialog();return "function:showBatchEditDialog"})()'),setup="(()=>{if(window.toggleMultiSelect&&!Object.keys(_selectedIds||{}).length){toggleMultiSelect();setTimeout(()=>{const c=document.querySelector('#fileTableBody input[type=checkbox],.mf-file-check input[type=checkbox]');if(c)c.click();if(window.showBatchEditDialog)showBatchEditDialog()},300);return '.batch toggle + first checkbox'}if(window.showBatchEditDialog){showBatchEditDialog();return 'function:showBatchEditDialog'}})()",setup_wait=700,mgmt=True),
   spec('mobile-course-filter-sheet','user',COURSE,'.mf-sheet-overlay',oscript(['#mobileFilterBtn','.mf-filter-btn'],'(()=>{openMobileFilterSheet();return "function:openMobileFilterSheet"})()'),vp='390'),
   spec('plaza-filter-sheet','guest','/plaza','.plaza-overlay--sheet',oscript(['#plazaMobileFilter','.plaza-search-filter'],'(()=>{openFilterSheet();return "function:openFilterSheet"})()'),vp='390'),
   spec('nav-drawer','user','/','#navDrawer',oscript(['#hlBurger'],'(()=>{openNavDrawer();return "function:openNavDrawer"})()'),vp='390',nav='burger'),
   spec('notification-drawer','user','/','#notifDrawer',oscript(['#headerLogin button[onclick*="toggleNotifDrawer"]','#notifBell','button[aria-label*="通知"]'],'(()=>{toggleNotifDrawer();showDrawerNotif();return "function:toggleNotifDrawer+showDrawerNotif"})()')),
   spec('appearance-drawer','user','/','#notifDrawer',"(()=>{const bell=document.querySelector('#headerLogin button[onclick*=\"toggleNotifDrawer\"],#headerLogin button,#notifBell');if(bell)bell.click();else toggleNotifDrawer();setTimeout(()=>{const item=Array.from(document.querySelectorAll('.dm-item')).find(x=>/外观调整/.test(x.innerText||''));if(item)item.click();else showDrawerAppearance()},160);return bell?'#headerLogin button + .dm-item外观调整':'function:toggleNotifDrawer+showDrawerAppearance'})()"),
   spec('change-password','user','/profile','#changePwdEditor',oscript(['button[onclick*="showChangePwdOverlay"]','#changePwdBtn'],'(()=>{showChangePwdOverlay();return "function:showChangePwdOverlay"})()')),
   spec('reupload-dialog','user','/uploads','#uploadModal',oscript(['.reupload-btn','button[onclick*="showReUploadDialog"]'],'(()=>{if(window.showReUploadDialog)showReUploadDialog(1,"AUDIT101","审计学导论","审计驳回资料","合成驳回原因","张老师");return "function:showReUploadDialog"})()'),setup="(()=>{const t=document.querySelector('.mu-tab[data-tab=\"rejected\"]');if(t)t.click();else if(window.switchMyUploadsTab)switchMyUploadsTab('rejected');return 'rejected-tab'})()",setup_wait=1400),
   spec('qa-report-modal','user','/qa/questions/1','.report-overlay',oscript(['button[onclick*="openQaReportModal"]','.qa-report-btn'],'(()=>{openQaReportModal("question",1);return "function:openQaReportModal"})()')),
   spec('qa-edit-history','user','/qa/questions/1','.qa-history-overlay',oscript(['button[onclick*="showQaEditHistory"]','.qa-history-btn'],'(()=>{showQaEditHistory("question",1);return "function:showQaEditHistory"})()')),
   spec('qa-image-modal','user','/qa/compose','.qe-img-overlay',oscript(['button[onclick*="insertImage"]','.qe-image-btn'],'(()=>{if(window.openQaImageModal)openQaImageModal(document.querySelector(".qe-editable,[contenteditable=true]"));else if(window.qeShowImageModal)qeShowImageModal();return "function:qa-image-modal"})()')),
   spec('timetable-course-modal','user','/timetable','.tt-overlay',oscript(['#ttAddCourseBtn','#ttManualAddBtn','.tt-add-course'],'(()=>{ttOpenCourseEditor(null);return "function:ttOpenCourseEditor"})()')),
   spec('timetable-import-confirm','user','/timetable','.tt-overlay','',unreachable='requires an XLSX import parse result; no clickable synthetic-file import path is available in the seeded UI probe'),
   spec('admin-reject-dialog','admin','/manage','.admin-reject-overlay',oscript(['button[onclick*="showRejectDialog"]'],'(()=>{showRejectDialog(window.__probePendingId);return "function:showRejectDialog"})()'),setup="(()=>{document.querySelector('.admin-tab[data-tab=\"pending\"]')?.click(); if(window.switchPendingType) switchPendingType('file'); return 'pending-file'})()",setup_wait=1500),
   spec('admin-reassign-dialog','admin','/manage','.reassign-overlay',oscript(['button[onclick*="showReassignDialog"]'],'(()=>{showReassignDialog(window.__probePendingId);return "function:showReassignDialog"})()'),setup="(()=>{document.querySelector('.admin-tab[data-tab=\"pending\"]')?.click(); if(window.switchPendingType)switchPendingType('file'); return 'pending-file'})()",setup_wait=1500),
   spec('admin-restore-reason','admin','/manage','.admin-reject-overlay',oscript(['button[onclick*="restoreDeletion"]'],'(()=>{showRestoreReasonDialog(1,null);return "function:showRestoreReasonDialog"})()'),setup="(()=>{document.querySelector('.admin-tab[data-tab=\"deletions\"]')?.click(); return 'deletions'})()",setup_wait=1500),
   spec('admin-custom-confirm','admin','/manage','.ap-confirm-overlay',oscript(['button[onclick*="adminPlaceholderConfirm"]'],'(()=>{adminPlaceholderConfirm("合成确认操作：用于本地前端审计探针",document.body);return "function:adminPlaceholderConfirm"})()'),setup="(()=>{document.querySelector('.admin-tab[data-tab=\"placeholders\"]')?.click(); return 'placeholders'})()",setup_wait=1200),
   spec('report-handle-dialog','admin','/manage','.report-handle-overlay',oscript(['button[onclick*="openReportHandleDialog"]','button[onclick*="showReportHandle"]','button[onclick*="handleReport"]'],'(()=>{if(window.showReportHandleDialog)showReportHandleDialog(1);else if(window.openReportHandle)openReportHandle(1);return "function:report-handle"})()'),setup="(async()=>{document.querySelector('.admin-tab[data-tab=\"report-history\"]')?.click();for(let i=0;i<70&&typeof openReportHandleDialog==='undefined';i++)await new Promise(r=>setTimeout(r,100));document.querySelector('.admin-tab[data-tab=\"pending\"]')?.click();for(let i=0;i<70&&typeof switchPendingType==='undefined';i++)await new Promise(r=>setTimeout(r,100));if(window.switchPendingType)switchPendingType('report');for(let i=0;i<70&&!document.querySelector('button[onclick*=\"openReportHandleDialog\"]');i++)await new Promise(r=>setTimeout(r,100));return document.querySelector('button[onclick*=\"openReportHandleDialog\"]')?'report-button-ready':'report-button-timeout'})()",setup_wait=500),
   spec('upload-workspace-locate','user','/upload','#upTreeLocateOverlay',oscript(['#upLocateIdleBtn','#upLocateBtn','.up-locate-btn'],'(()=>{if(window._openLocateOverlay)_openLocateOverlay();return "function:locate-overlay"})()')),
   spec('tutorial-overlay','guest','/tutorial','.tutorial-overlay',oscript(['button[onclick*="BnuTutorial.open"]','.tutorial-entry-button'],'(()=>{window.BnuTutorial&&BnuTutorial.open({mode:"catalog",source:"probe"});return "function:BnuTutorial.open"})()'),open_wait=1800),
   spec('search-no-results-overlay','guest','/search?q=zzzz-no-results','.search-overlay','',unreachable='no overlay found/specified for zero search results; the route renders an in-page empty state'),
  ]

# B1

def wall_state(page):
    return page.evaluate("""() => {
      const ids=['loginModal','registerModal','forgotPwdModal'];
      const open=ids.filter(id=>{const e=document.getElementById(id);return e&&getComputedStyle(e).display!=='none'});
      const active=(document.querySelector('.view-section.active')||{}).id||'';
      const body=(document.body.innerText||'').replace(/\\s+/g,' ').slice(0,500);
      return {wall:open.length?'modal:'+open.join(','):(location.pathname==='/'?'redirect-or-none':'none-or-inline'),open_ids:open,active_view:active,url:location.pathname+location.search,body_sample:body};
    }""")

def login_through_wall(page):
    try:
      page.wait_for_selector('#loginModal',state='visible',timeout=3500)
      page.fill('#loginSid','2099audit_user')
      page.fill('#loginPassword','audit-only-pass')
      page.click('#loginForm button[type=submit]')
      page.wait_for_timeout(1800)
      try: page.wait_for_load_state('networkidle',timeout=5000)
      except Exception: pass
      return {'attempted':True,'error':page.evaluate("() => (document.getElementById('loginError')||{}).innerText||''"),'logged_in':page.evaluate('() => !!window.currentUser')}
    except Exception as e: return {'attempted':False,'error':str(e).split('\n')[0][:200],'logged_in':page.evaluate('() => !!window.currentUser')}

def probe_b1(browser):
  scenarios=[
   {'id':'b1-course-download','path':COURSE,'action':"(()=>{const el=document.querySelector('.dl-link');if(el){el.click();return 'click .dl-link'}throw new Error('download link missing')})()",'resume_check':'download-endpoint'},
   {'id':'b1-home-favorite','path':'/','action':"(()=>{const el=document.querySelector('.h8-card button[aria-label*=收藏],.h8-card .fav-btn,button[aria-label*=收藏]');if(el){el.click();return 'click favorite'}throw new Error('favorite control missing')})()",'resume_check':'favorite-api'},
   {'id':'b1-home-upload','path':'/','action':"(()=>{document.querySelector('.h8-upload-btn')?.click();return 'click .h8-upload-btn'})()",'resume_check':'upload-flow'},
   {'id':'b1-home-new-course','path':'/','action':"(()=>{document.querySelector('.h8-newcourse-btn')?.click();return 'click .h8-newcourse-btn'})()",'resume_check':'new-course-flow'},
   {'id':'b1-file-deep-link','path':FILE_PDF,'action':None,'resume_check':'file-detail'},
   {'id':'b1-qa-wall','path':'/qa','action':None,'resume_check':'qa-view','dismiss':True},
   {'id':'b1-search-wall','path':'/search?q=审计','action':None,'resume_check':'search-view','dismiss':True},
   {'id':'b1-qa-write-answer','path':'/qa/questions/1','action':"(()=>{const el=Array.from(document.querySelectorAll('button,a')).find(x=>/写回答|回答/.test(x.innerText||''));if(el){el.click();return 'click write-answer'}throw new Error('write answer control missing')})()",'resume_check':'answer-editor'},
   {'id':'b1-qa-answer-report','path':'/qa/questions/1','action':"(()=>{const el=Array.from(document.querySelectorAll('button,a')).find(x=>/举报|收藏/.test(x.innerText||''));if(el){el.click();return 'click report/favorite'}throw new Error('answer report/favorite control missing')})()",'resume_check':'qa-action'},
  ]
  rows=[]
  for sc in scenarios:
    ctx=context_for(browser,'guest','1280','warm')
    page=open_page(ctx,'guest',sc['path'],'warm')
    reqs=[]; downloads=[]
    page.on('request',lambda r: reqs.append(r.url) if '/api/' in r.url else None)
    page.on('download',lambda d: downloads.append(d.suggested_filename))
    row={'id':sc['id'],'initial':wall_state(page),'action_error':None}
    if sc.get('action'):
      try: row['action_result']=page.evaluate(sc['action']); page.wait_for_timeout(900)
      except Exception as e: row['action_error']=str(e).split('\n')[0][:250]
    row['before_wall']=wall_state(page)
    if row['before_wall'].get('wall')=='redirect-or-none' and row['before_wall'].get('url')!=sc['path']: row['before_wall']['wall']='redirect'
    shotbase=B1_SHOTS/(sc['id']+'-wall.png'); page.screenshot(path=str(shotbase))
    row['wall_screenshot']=str(shotbase.relative_to(AUDIT))
    row['login']=login_through_wall(page)
    page.wait_for_timeout(900)
    row['after']=wall_state(page)
    row['api_requests_after_action']=[u.replace(BASE,'') for u in reqs[-30:]]
    row['downloads']=downloads
    row['resumed_heuristic']={
      'download-endpoint': any('/download/' in u for u in reqs) or bool(downloads),
      'favorite-api': any('favorite' in u for u in reqs),
      'upload-flow': 'uploadModal' in row['after'].get('open_ids',[]) or row['after'].get('active_view') in ('uploadView','uploadWorkspaceView'),
      'new-course-flow': row['after'].get('active_view')=='newCourseView' or 'new-course' in row['after'].get('url',''),
      'file-detail': row['after'].get('active_view')=='fileDetailView',
      'qa-view': row['after'].get('active_view')=='qaView',
      'search-view': row['after'].get('active_view')=='searchView',
      'answer-editor': bool(page.evaluate("() => !!(document.querySelector('.qe-editor,.qa-answer-editor,[contenteditable=true]')||document.querySelector('.report-overlay'))")),
      'qa-action': bool(page.evaluate("() => !!document.querySelector('.report-overlay')")) or any('report' in u or 'favorite' in u for u in reqs),
    }.get(sc['resume_check'],False)
    post=B1_SHOTS/(sc['id']+'-after.png'); page.screenshot(path=str(post))
    row['after_screenshot']=str(post.relative_to(AUDIT))
    # dismissal behaviour for the two full-wall routes, in a separate fresh context
    if sc.get('dismiss'):
      ctx2=context_for(browser,'guest','1280','warm'); p2=open_page(ctx2,'guest',sc['path'],'warm')
      before=wall_state(p2); p2.keyboard.press('Escape'); p2.wait_for_timeout(500)
      esc=wall_state(p2)
      if esc['open_ids']:
        close_with_button(p2,'#'+esc['open_ids'][0]); p2.wait_for_timeout(500)
      close=wall_state(p2)
      row['dismissal']={'before':before,'after_escape':esc,'after_close':close}
      ctx2.close()
    rows.append(row); (PROBE_OUT/(sc['id']+'.json')).write_text(json.dumps(row,ensure_ascii=False,indent=2),encoding='utf8')
    ctx.close()
  return rows

# B4
B4_VIEWS=[
 ('home','/','user',"(()=>{document.querySelector('.h8-upload-btn')?.click();return 'home upload click'})()"),
 ('course',COURSE,'user',"(()=>{const el=document.querySelector('.filter-pill,#mobileFilterBtn,.pv-link');if(el){el.click();return 'course action'}return 'no action control'})()"),
 ('plaza','/plaza','user',"(()=>{const el=document.querySelector('#plazaSortSelect,#plazaMobileFilter');if(el){el.click();return 'plaza action'}return 'no action control'})()"),
 ('file',FILE_PDF,'user',"(()=>{const el=document.querySelector('.fi-preview-btn,#fdFavBtn,#fdRepBtn');if(el){el.click();return 'file action'}return 'no action control'})()"),
 ('qa','/qa','user',"(()=>{const el=document.querySelector('.qa-tab,select,input[type=search]');if(el){el.click();return 'qa action'}return 'no action control'})()"),
 ('qa-question','/qa/questions/1','user',"(()=>{const el=Array.from(document.querySelectorAll('button,a')).find(x=>/写回答|收藏|举报/.test(x.innerText||''));if(el){el.click();return 'question action'}return 'no action control'})()"),
 ('search','/search?q=审计','user',"(()=>{const el=document.querySelector('select,.search-filter');if(el){el.click();return 'search action'}return 'no action control'})()"),
 ('notifications','/notifications','user',"(()=>{const el=document.querySelector('button,select');if(el){el.click();return 'notifications action'}return 'no action control'})()"),
 ('uploads','/uploads','user',"(()=>{const el=document.querySelector('select,.uploads-filter,button');if(el){el.click();return 'uploads action'}return 'no action control'})()"),
 ('manage','/manage','admin',"(()=>{const el=document.querySelector('.admin-tab[data-tab=\"pending\"]');if(el){el.click();return 'admin tab action'}return 'no action control'})()"),
]

def visual_state(page):
    return page.evaluate("""() => {
      const text=(document.body.innerText||'').replace(/\\s+/g,' ').trim();
      const active=(document.querySelector('.view-section.active')||{}).id||'';
      const visible=[];
      for(const sel of ['.skeleton','[class*=skeleton]','.spinner','[class*=spinner]','[class*=loading]','.empty-state','[class*=error]','.alert','[role=alert]']){
        for(const e of document.querySelectorAll(sel)){const cs=getComputedStyle(e),r=e.getBoundingClientRect();if(cs.display!='none'&&cs.visibility!='hidden'&&r.width&&r.height){visible.push({sel,cls:e.className&&typeof e.className==='string'?e.className.slice(0,100):'',text:(e.innerText||'').replace(/\\s+/g,' ').slice(0,120)});break}}
      }
      const main=document.querySelector('.view-section.active')||document.body;
      const r=main.getBoundingClientRect(); const blank=(main.innerText||'').trim().length<20;
      return {active_view:active,text_sample:text.slice(0,350),markers:visible.slice(0,12),blankish:blank,scroll_height:document.documentElement.scrollHeight};
    }""")

def probe_b4_one(browser, item, vpname, theme):
  name,path,role,action=item; rows=[]
  # normal network inventory
  ctx=context_for(browser,role,vpname,theme); page=open_page(ctx,role,path,theme)
  apis=[]; page.on('response',lambda r: apis.append({'url':r.url.replace(BASE,''),'status':r.status,'method':r.request.method}) if '/api/' in r.url else None)
  page.reload(wait_until='domcontentloaded'); collect.wait_ready(page); page.wait_for_timeout(800)
  mainapis=[a for a in apis if a['method'] in ('GET','POST') and '/api/auth/me/' not in a['url'] and '/api/monitoring/' not in a['url']]
  ctx.close()
  apikeys=[]
  for a in mainapis:
    key=a['url'].split('?')[0]
    if key not in apikeys: apikeys.append(key)
  # slow
  ctx=context_for(browser,role,vpname,theme)
  def slowh(route):
    if '/api/' in route.request.url:
      time.sleep(2.5); route.continue_()
    else: route.continue_()
  ctx.route('**/*',slowh)
  page=ctx.new_page()
  if role!='guest':
    # seed token before delayed load rather than using inject_auth (which would also be delayed repeatedly)
    page.goto(BASE+'/',wait_until='commit')
    page.evaluate("""({token,id})=>{localStorage.setItem('token',token);sessionStorage.setItem('token',token);localStorage.setItem('bnusparks_user_id',String(id))}""",{'token':ACCOUNTS[role]['token'],'id':ACCOUNTS[role]['id']})
  page.goto(BASE+path,wait_until='domcontentloaded')
  page.wait_for_timeout(600)
  fn=B4_SHOTS/(f'{name}-slow-{vpname}-{theme}.png'); page.screenshot(path=str(fn))
  slow={'state':visual_state(page),'screenshot':str(fn.relative_to(AUDIT))}
  ctx.close()
  # error
  ctx=context_for(browser,role,vpname,theme)
  dialogs=[]; errors=[]
  def errh(route):
    u=route.request.url.replace(BASE,'')
    if any(u.startswith(k) for k in apikeys) and route.request.method in ('GET','POST'):
      errors.append(u); route.fulfill(status=500,content_type='application/json',body='{"error":"probe"}')
    else: route.continue_()
  ctx.route('**/*',errh)
  page=ctx.new_page(); page.on('dialog',lambda d:(dialogs.append(d.message),d.accept()))
  if role!='guest':
    page.goto(BASE+'/',wait_until='commit'); page.evaluate("""({token,id})=>{localStorage.setItem('token',token);sessionStorage.setItem('token',token);localStorage.setItem('bnusparks_user_id',String(id))}""",{'token':ACCOUNTS[role]['token'],'id':ACCOUNTS[role]['id']})
  page.goto(BASE+path,wait_until='domcontentloaded')
  try: page.wait_for_load_state('networkidle',timeout=7000)
  except Exception: pass
  page.wait_for_timeout(1000)
  fn=B4_SHOTS/(f'{name}-error-{vpname}-{theme}.png'); page.screenshot(path=str(fn))
  err={'state':visual_state(page),'screenshot':str(fn.relative_to(AUDIT)),'dialogs':dialogs,'intercepted':sorted(set(errors)),'main_apis':apikeys}
  # offline: after normal load, then trigger action
  ctx.set_offline(False)
  # reload online cleanly in same context by unroute is cumbersome; use separate context
  ctx.close(); ctx=context_for(browser,role,vpname,theme); page=open_page(ctx,role,path,theme)
  dialogs=[]; page.on('dialog',lambda d:(dialogs.append(d.message),d.accept()))
  ctx.set_offline(True)
  try: actionres=page.evaluate(action)
  except Exception as e: actionres='action error: '+str(e).split('\n')[0][:160]
  page.wait_for_timeout(1800)
  fn=B4_SHOTS/(f'{name}-offline-{vpname}-{theme}.png'); page.screenshot(path=str(fn))
  offline={'state':visual_state(page),'screenshot':str(fn.relative_to(AUDIT)),'dialogs':dialogs,'action_result':actionres}
  ctx.close()
  return {'view':name,'path':path,'role':role,'viewport':vpname,'theme':theme,'slow':slow,'error':err,'offline':offline}

def probe_b4(browser):
  rows=[]
  for vp,theme in [('1280','warm'),('390','dark')]:
    for item in B4_VIEWS:
      try: row=probe_b4_one(browser,item,vp,theme)
      except Exception as e: row={'view':item[0],'viewport':vp,'theme':theme,'fatal_error':str(e).split('\n')[0][:500],'traceback':traceback.format_exc()[-1000:]}
      rows.append(row); (PROBE_OUT/(f"b4-{row['view']}-{vp}-{theme}.json")).write_text(json.dumps(row,ensure_ascii=False,indent=2),encoding='utf8')
  return rows

def yesno(x): return '—' if x is None else ('✓' if x else '✗')


# Parallel/optimized implementation used by main; replaces the first serial B4 prototype above.
def _b4_inventory(browser):
    inv={}
    for item in B4_VIEWS:
        name,path,role,action=item
        ctx=context_for(browser,role,'1280','warm')
        page=ctx.new_page()
        apis=[]
        page.on('response',lambda r: apis.append({'url':r.url.replace(BASE,''),'status':r.status,'method':r.request.method}) if '/api/' in r.url else None)
        if role!='guest': collect.inject_auth(page,BASE,ACCOUNTS[role])
        else: page.goto(BASE+'/',wait_until='domcontentloaded');collect.wait_ready(page)
        page.goto(BASE+path,wait_until='domcontentloaded');collect.wait_ready(page);page.wait_for_timeout(800)
        keys=[]
        for a in apis:
            u=a['url'].split('?')[0]
            if a['method'] not in ('GET','POST'): continue
            if any(x in u for x in ('/api/monitoring/','/api/auth/me/','/api/auth/profile/','/api/auth/tutorial/')): continue
            if u not in keys: keys.append(u)
        inv[name]=keys
        ctx.close()
    return inv

def _auth_token_init(ctx,role):
    if role=='guest': return
    acc=ACCOUNTS[role]
    ctx.add_init_script("""({token,id}) => {try{localStorage.setItem('token',token);sessionStorage.setItem('token',token);localStorage.setItem('bnusparks_user_id',String(id))}catch(e){}}""")

def _b4_row_worker(args):
    item,vpname,theme,apikeys=args
    import threading,time,traceback,json
    from playwright.sync_api import sync_playwright
    name,path,role,action=item
    with sync_playwright() as p:
      browser=p.chromium.launch(headless=True)
      try:
        # slow: keep API responses pending for 2.5s without blocking Playwright's event loop.
        ctx=context_for(browser,role,vpname,theme)
        if role!='guest':
          acc=ACCOUNTS[role]
          ctx.add_init_script("(() => {try{localStorage.setItem('token',%s);sessionStorage.setItem('token',%s);localStorage.setItem('bnusparks_user_id','%s')}catch(e){}})()" % (json.dumps(acc['token']),json.dumps(acc['token']),acc['id']))
        def slowh(route):
          if '/api/' in route.request.url:
            threading.Timer(2.5,lambda: (lambda: None)() if route is None else route.continue_()).start()
          else: route.continue_()
        ctx.route('**/*',slowh)
        page=ctx.new_page()
        page.goto(BASE+path,wait_until='domcontentloaded',timeout=15000)
        page.wait_for_timeout(600)
        fn=B4_SHOTS/(f'{name}-slow-{vpname}-{theme}.png');page.screenshot(path=str(fn))
        slow={'state':visual_state(page),'screenshot':str(fn.relative_to(AUDIT))}
        try:ctx.close()
        except Exception:pass

        # error: fail the main data endpoints observed during a normal load.
        ctx=context_for(browser,role,vpname,theme)
        if role!='guest':
          acc=ACCOUNTS[role]
          ctx.add_init_script("(() => {try{localStorage.setItem('token',%s);sessionStorage.setItem('token',%s);localStorage.setItem('bnusparks_user_id','%s')}catch(e){}})()" % (json.dumps(acc['token']),json.dumps(acc['token']),acc['id']))
        errors=[]
        def errh(route):
          u=route.request.url.replace(BASE,'')
          if route.request.method in ('GET','POST') and any(u.startswith(k) for k in apikeys):
            errors.append(u);route.fulfill(status=500,content_type='application/json',body='{"error":"probe"}')
          else: route.continue_()
        ctx.route('**/*',errh)
        page=ctx.new_page();dialogs=[];page.on('dialog',lambda d:(dialogs.append(d.message),d.accept()))
        page.goto(BASE+path,wait_until='domcontentloaded',timeout=15000)
        try:page.wait_for_load_state('networkidle',timeout=6000)
        except Exception:pass
        page.wait_for_timeout(800)
        fn=B4_SHOTS/(f'{name}-error-{vpname}-{theme}.png');page.screenshot(path=str(fn))
        err={'state':visual_state(page),'screenshot':str(fn.relative_to(AUDIT)),'dialogs':dialogs,'intercepted':sorted(set(errors)),'main_apis':apikeys}
        ctx.close()

        # offline after a fully loaded page.
        ctx=context_for(browser,role,vpname,theme);page=open_page(ctx,role,path,theme)
        dialogs=[];page.on('dialog',lambda d:(dialogs.append(d.message),d.accept()))
        ctx.set_offline(True)
        try:actionres=page.evaluate(action)
        except Exception as e:actionres='action error: '+str(e).split('\n')[0][:160]
        page.wait_for_timeout(1600)
        fn=B4_SHOTS/(f'{name}-offline-{vpname}-{theme}.png');page.screenshot(path=str(fn))
        offline={'state':visual_state(page),'screenshot':str(fn.relative_to(AUDIT)),'dialogs':dialogs,'action_result':actionres}
        ctx.close();browser.close()
        return {'view':name,'path':path,'role':role,'viewport':vpname,'theme':theme,'slow':slow,'error':err,'offline':offline}
      except Exception as e:
        try:browser.close()
        except Exception:pass
        return {'view':name,'viewport':vpname,'theme':theme,'fatal_error':str(e).split('\n')[0][:500],'traceback':traceback.format_exc()[-1000:]}

def probe_b4(browser):
    # inventory once per view; the two viewport/theme rows for a view intercept the same primary APIs.
    inv=_b4_inventory(browser)
    jobs=[]
    for vp,theme in [('1280','warm'),('390','dark')]:
      for item in B4_VIEWS: jobs.append((item,vp,theme,inv.get(item[0],[])))
    rows=[]
    from concurrent.futures import ThreadPoolExecutor,as_completed
    with ThreadPoolExecutor(max_workers=4) as ex:
      futs=[ex.submit(_b4_row_worker,j) for j in jobs]
      for fut in as_completed(futs):
        row=fut.result();rows.append(row)
        (PROBE_OUT/(f"b4-{row['view']}-{row.get('viewport')}-{row.get('theme')}.json")).write_text(json.dumps(row,ensure_ascii=False,indent=2),encoding='utf8')
    rows.sort(key=lambda x:(x.get('viewport',''),x.get('view','')))
    return rows


def write_probe_md(overlays,b1,b4):
  lines=['# Phase-B behaviour probes','',f'Generated: {time.strftime("%Y-%m-%d %H:%M:%S")}','', '## P-B5 overlays','', '| overlay | opener | focus in | trap escapes | Esc closes | backdrop closes | focus return | back closes / URL+view | scroll lock | ARIA | status |','|---|---|---|---|---|---|---|---|---|---|---|']
  for r in overlays:
    if r.get('status')=='unreachable':
      lines.append(f"| {r['name']} | — | — | — | — | — | — | — | — | — | unreachable: {r.get('reason','')} |")
      continue
    trap=(r.get('trap') or{}); back=(r.get('back_btn') or{}); fr=(r.get('focus_return') or{}); aria=(r.get('aria') or{})
    ariatxt=f"role={aria.get('effective_role') or '—'}; modal={aria.get('effective_modal') or '—'}; name={'yes' if aria.get('name') else 'no'}"
    opener=str(r.get('opener','')).replace('|','/')[:48]
    first=(trap.get('first_outside') or{}).get('active') or{}
    trapesc=yesno(trap.get('escaped')) + (f" ({first.get('path','')[:35]})" if trap.get('escaped') else '')
    lines.append(f"| {r['name']} | `{opener}` | {yesno(r.get('focus_in'))} | {trapesc} | {yesno((r.get('esc') or{}).get('closed'))} | {yesno((r.get('backdrop') or{}).get('closed'))} | {yesno(fr.get('returned_to_opener'))} | {yesno(back.get('closed'))} / {yesno(back.get('url_unchanged') and back.get('view_unchanged'))} | {yesno((r.get('scroll_lock') or{}).get('locked'))} | {ariatxt} | {r.get('status')} |")
  lines += ['', '## P-B1 login-wall continuation','', '| scenario | before URL/view | wall | post-login URL/view | action resumed | dismissal |','|---|---|---|---|---|---|']
  for r in b1:
    b=r.get('before_wall',{}); a=r.get('after',{})
    dis=''
    if r.get('dismissal'):
      ae=r['dismissal'].get('after_escape',{}); ac=r['dismissal'].get('after_close',{})
      dis=f"Esc→{ae.get('url')}:{ae.get('active_view')}/{ae.get('wall')}; close→{ac.get('url')}:{ac.get('active_view')}/{ac.get('wall')}"
    lines.append(f"| {r['id']} | `{b.get('url','')}` / `{b.get('active_view','')}` | {b.get('wall','')} | `{a.get('url','')}` / `{a.get('active_view','')}` | {yesno(r.get('resumed_heuristic'))} | {dis[:130]} |")
  lines += ['', '## P-B4 slow / error / offline','', '| view | vp/theme | slow@600ms | error result | offline feedback |','|---|---|---|---|---|']
  for r in b4:
    if 'fatal_error' in r:
      lines.append(f"| {r.get('view')} | {r.get('viewport')}/{r.get('theme')} | ERROR | {r.get('fatal_error','')[:100]} | — |"); continue
    sm=(r.get('slow',{}).get('state',{})); em=(r.get('error',{}).get('state',{})); om=(r.get('offline',{}).get('state',{}))
    def markers(st):
      text=st.get('text_sample','')
      phrases=[]
      for pat in ['公告暂时无法读取。 重试','管理模块加载失败，请刷新重试。','资料加载失败：probe 重试','加载失败 网络似乎不太顺畅 重试','加载失败 请检查网络后重试。','加载失败：probe','加载失败','网络似乎不太顺畅','暂无资料，欢迎上传','暂无资料','正在读取最新公告…','加载中…']:
        if pat in text: phrases.append(pat)
      if phrases: return '; '.join(phrases[:2])
      m=st.get('markers') or []
      useful=[]
      for x in m:
        val=(x.get('text') or '').strip()
        if val and not val.startswith('<svg'): useful.append(val)
      if useful: return '; '.join(x.replace('|','/')[:48] for x in useful[:2])
      return 'blank shell' if st.get('blankish') else 'content/no explicit error marker'
    ed=r.get('error',{}).get('dialogs') or []
    od=r.get('offline',{}).get('dialogs') or []
    lines.append(f"| {r['view']} | {r['viewport']}/{r['theme']} | {markers(sm)} | {markers(em)}{'; dialog: '+ed[0][:60] if ed else ''} | {markers(om)}{'; dialog: '+od[0][:60] if od else ''} |")
  lines += ['', '## Raw files','', '`docs/frontend-audit/scripts/out/probe/`', '']
  (OUT/'probe.md').write_text('\n'.join(lines),encoding='utf8')

def contact_sheet(kind):
    imgs=[]
    for vp,theme in [('1280','warm'),('390','dark')]:
      for item in B4_VIEWS:
        f=B4_SHOTS/(f'{item[0]}-{kind}-{vp}-{theme}.png')
        if f.exists(): imgs.append((f,f'{item[0]} · {vp}/{theme}'))
    try:
      from PIL import Image,ImageDraw,ImageFont
      thumbw=520; labelh=30; cols=2
      thumbs=[]
      for f,label in imgs:
        im=Image.open(f).convert('RGB'); ratio=thumbw/im.width; th=int(im.height*ratio); im=im.resize((thumbw,th))
        thumbs.append((im,label))
      rows=(len(thumbs)+cols-1)//cols; cellh=max(im.height for im,_ in thumbs)+labelh
      sheet=Image.new('RGB',(cols*thumbw,rows*cellh),(238,238,238)); d=ImageDraw.Draw(sheet)
      for i,(im,label) in enumerate(thumbs):
        x=(i%cols)*thumbw; y=(i//cols)*cellh; d.text((x+8,y+7),label,fill=(0,0,0)); sheet.paste(im,(x,y+labelh))
      out=SHEETS/(f'b4-{kind}.png'); sheet.save(out)
    except Exception as e:
      print('contact sheet error',kind,e)

def main():
  import argparse
  ap=argparse.ArgumentParser(); ap.add_argument('--overlays-only',action='store_true'); ap.add_argument('--b1-only',action='store_true'); ap.add_argument('--b4-only',action='store_true')
  args=ap.parse_args()
  overlays=[]; b1=[]; b4=[]
  with sync_playwright() as p:
    browser=p.chromium.launch(headless=True)
    if args.b1_only:
      b1=probe_b1(browser)
    elif args.b4_only:
      b4=probe_b4(browser)
    elif args.overlays_only:
      overlays=[probe_overlay(browser,s) for s in overlay_specs()]
    else:
      overlays=[probe_overlay(browser,s) for s in overlay_specs()]
      b1=probe_b1(browser)
      b4=probe_b4(browser)
    browser.close()
  # when partial, read previous rows
  if not overlays:
    for f in PROBE_OUT.glob('*.json'):
      try:
        x=json.loads(f.read_text(encoding='utf8'))
        if 'focus_in' in x or x.get('status') in ('unreachable','open_failed') or ('selector' in x and 'opener' in x): overlays.append(x)
      except Exception: pass
    order={s['name']:i for i,s in enumerate(overlay_specs())}; overlays.sort(key=lambda x:order.get(x.get('name'),999))
  if not b1:
    for f in PROBE_OUT.glob('b1-*.json'):
      try: b1.append(json.loads(f.read_text(encoding='utf8')))
      except Exception: pass
    b1.sort(key=lambda x:x.get('id',''))
  if not b4:
    for f in PROBE_OUT.glob('b4-*.json'):
      try: b4.append(json.loads(f.read_text(encoding='utf8')))
      except Exception: pass
    b4.sort(key=lambda x:(x.get('viewport',''),x.get('view','')))
  write_probe_md(overlays,b1,b4)
  if b4 or args.b4_only or not (args.overlays_only or args.b1_only):
    contact_sheet('slow'); contact_sheet('error')
  print('PROBE_DONE overlays',len(overlays),'b1',len(b1),'b4',len(b4))

if __name__=='__main__': main()
