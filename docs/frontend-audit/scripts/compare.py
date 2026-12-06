#!/usr/bin/env python3
"""Before/after prototype comparison renderer for the audit server."""
import json, re, sys, time, traceback
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parent
sys.path.insert(0,str(ROOT))
import collect
AUDIT=ROOT.parent
PROTO=AUDIT/'prototypes'
COMP=AUDIT/'comparisons'
COMP.mkdir(parents=True,exist_ok=True)
BASE='http://127.0.0.1:8765'
DATA=collect.load_routes(); ACC=DATA['accounts']; ROUTES={r['name']:r for r in DATA['routes']}
COURSE=ROUTES['guest-course-direct']['path']
VPS={'1280':{'width':1280,'height':800,'mobile':False},'390':{'width':390,'height':844,'mobile':True}}

SHOTS=[
 {'id':'f1-course-dark','route':COURSE,'role':'user','vp':'390','theme':'dark','layers':['S']},
 {'id':'f1-admin-search-dark','route':'/manage','role':'admin','vp':'1280','theme':'dark','layers':['S'],'setup':"(async()=>{document.querySelector('.admin-tab[data-tab=\"users\"]')?.click(); for(let i=0;i<60&&!window.switchAdminUserSection;i++)await new Promise(r=>setTimeout(r,100)); if(!window.switchAdminUserSection)return 'switchAdminUserSection-missing'; switchAdminUserSection('users'); for(let i=0;i<60&&!document.querySelector('.admin-search-box');i++)await new Promise(r=>setTimeout(r,100)); return document.querySelector('.admin-search-box')?'users-list-ready':'users-list-timeout'})()",'setup_wait':500},
 {'id':'f1-confirm-dark','route':'/manage','role':'admin','vp':'1280','theme':'dark','layers':['S'],'setup':"(()=>{document.querySelector('.admin-tab[data-tab=\"placeholders\"]')?.click(); setTimeout(()=>{if(window.adminPlaceholderConfirm)adminPlaceholderConfirm('合成确认操作：用于本地前端审计截图',document.body)},500); return 'placeholders+confirm'})()",'setup_wait':1600},
 {'id':'f1-uploads-dark','route':'/uploads','role':'user','vp':'1280','theme':'dark','layers':['S']},
 {'id':'f1-newcourse-dark','route':'/new-course','role':'user','vp':'390','theme':'dark','layers':['S'],'setup':"(()=>{if(window.switchNewCourseType)switchNewCourseType('general'); return 'general-active'})()"},
 {'id':'f2-admin-1280','route':'/manage','role':'admin','vp':'1280','theme':'warm','layers':['S'],'setup':"(()=>{document.querySelector('.admin-tab[data-tab=\"overview\"]')?.click(); return 'overview'})()",'setup_wait':1200},
 {'id':'f2-admin-390','route':'/manage','role':'admin','vp':'390','theme':'warm','layers':['S'],'setup':"(()=>{document.querySelector('.admin-tab[data-tab=\"overview\"]')?.click(); return 'overview'})()",'setup_wait':1200},
 {'id':'f3-home-guest-390','route':'/','role':'guest','vp':'390','theme':'warm','layers':['S'],'home':True},
 {'id':'f3-home-user-390-dark','route':'/','role':'user','vp':'390','theme':'dark','layers':['S'],'home':True},
 {'id':'s01-file-guest-1280','route':'/file/2','role':'guest','vp':'1280','theme':'warm','layers':['S','J:fileWall(2)']},
 {'id':'s01-file-guest-390','route':'/file/2','role':'guest','vp':'390','theme':'warm','layers':['S','J:fileWall(2)']},
 {'id':'s11-campus-user','route':'/','role':'user','vp':'1280','theme':'warm','layers':['S','J:campusCopy()'],'home':True},
 {'id':'p1-home-guest-1280','route':'/','role':'guest','vp':'1280','theme':'warm','layers':['S','F'],'home':True},
 {'id':'p1-home-user-1280','route':'/','role':'user','vp':'1280','theme':'warm','layers':['S','F'],'home':True},
 {'id':'p1-home-user-390','route':'/','role':'user','vp':'390','theme':'warm','layers':['S','F'],'home':True},
 {'id':'p1-home-user-1280-dark','route':'/','role':'user','vp':'1280','theme':'dark','layers':['S','F'],'home':True},
 {'id':'p2-course-1280','route':COURSE,'role':'user','vp':'1280','theme':'warm','layers':['S','F']},
 {'id':'p2-upload-1280','route':'/upload','role':'user','vp':'1280','theme':'warm','layers':['S','F']},
 {'id':'p2-profile-1280','route':'/profile','role':'user','vp':'1280','theme':'warm','layers':['S','F']},
 {'id':'p3-admin-overview-1280','route':'/manage','role':'admin','vp':'1280','theme':'warm','layers':['S','F'],'setup':"(()=>{document.querySelector('.admin-tab[data-tab=\"overview\"]')?.click(); return 'overview'})()",'setup_wait':1200},
]

def ctx_for(browser,role,vp,theme):
 v=VPS[vp]
 ctx=browser.new_context(viewport={'width':v['width'],'height':v['height']},is_mobile=v['mobile'],has_touch=v['mobile'])
 ctx.add_init_script(collect.theme_init_script(theme,'burger'))
 collect.install_theme_response_overrides(ctx,theme)
 return ctx

def open_page(ctx,role,path,theme):
 page=ctx.new_page()
 if role!='guest': collect.inject_auth(page,BASE,ACC[role])
 else: page.goto(BASE+'/',wait_until='domcontentloaded'); collect.wait_ready(page)
 if path!='/': page.goto(BASE+path,wait_until='domcontentloaded'); collect.wait_ready(page)
 collect.apply_theme(page,theme)
 try: page.wait_for_load_state('networkidle',timeout=5000)
 except Exception: pass
 page.wait_for_timeout(700)
 return page

def settle_page(page,home=False):
 if home:
  page.evaluate("""() => {
    document.querySelectorAll('.h8-carousel-track').forEach(el=>{el.style.transition='none';el.style.animation='none'});
    document.querySelectorAll('[data-motion-reveal]').forEach(el=>{el.style.transition='none';el.style.animation='none';el.classList.add('is-visible')});
  }""")
 page.wait_for_timeout(500)

def shot(page,path,home):
 if home:
  page.screenshot(path=str(path),full_page=True)
  try:
   from PIL import Image
   im=Image.open(path); im.crop((0,0,im.width,min(im.height,1700))).save(path)
  except Exception: pass
 else: page.screenshot(path=str(path),full_page=False)

def layers_label(layers):
 out=[]
 for x in layers:
  if x=='S':out.append('safe.css')
  elif x=='F':out.append('proposal-flat.css')
  elif x.startswith('J:'):out.append('safe.js '+x[2:])
 return ' + '.join(out)

def apply_layers(page,layers):
 problems=[]
 try:
  if 'S' in layers: page.add_style_tag(path=str(PROTO/'safe.css'))
 except Exception as e: problems.append('safe.css add failed: '+str(e).split('\n')[0])
 if any(x.startswith('J:') for x in layers):
  try:
   page.add_script_tag(path=str(PROTO/'safe.js'))
   for x in layers:
    if x.startswith('J:'):
     fn=x[2:]
     ok=page.evaluate("fn => !!(window.__protoSafe && window.__protoSafe[fn.split('(')[0]])",fn)
     if not ok: problems.append('safe.js function missing: '+fn)
     else: page.evaluate("fn => eval('window.__protoSafe.'+fn)",fn)
  except Exception as e: problems.append('safe.js apply failed: '+str(e).split('\n')[0])
 if 'F' in layers:
  try: page.add_style_tag(path=str(PROTO/'proposal-flat.css'))
  except Exception as e: problems.append('proposal-flat.css add failed: '+str(e).split('\n')[0])
 page.wait_for_timeout(400)
 # report whether key layer rules appear to match DOM / computed changes
 applied=page.evaluate("""layers => {
   const q=s=>!!document.querySelector(s);
   return {
     admin_tabs:q('.admin-tabs'), h8:q('.home-eight'), primary_button:q('.mf-upload-btn,.admin-btn-primary,.admin-search-box button,.ap-confirm-submit'),
     proto_wall:q('.proto-wall'), dark:document.documentElement.getAttribute('data-bnu-theme')||document.documentElement.dataset.bnuTheme||''
   }
 }""",layers)
 return problems,applied

def compose(before,after,out,caption,layerlabel):
 from PIL import Image,ImageDraw,ImageFont
 b=Image.open(before).convert('RGB'); a=Image.open(after).convert('RGB')
 w=min(b.width,a.width); targetw=min(760,w)
 def norm(im):
  ratio=targetw/im.width; return im.resize((targetw,int(im.height*ratio)))
 b=norm(b); a=norm(a); h=max(b.height,a.height)
 def pad(im):
  if im.height==h:return im
  x=Image.new('RGB',(targetw,h),(250,250,250));x.paste(im,(0,0));return x
 b=pad(b);a=pad(a)
 labelh=42; caph=34; gap=4
 canvas=Image.new('RGB',(targetw*2+gap,labelh+caph+h),(255,255,255)); d=ImageDraw.Draw(canvas)
 fontpaths=['/System/Library/Fonts/PingFang.ttc','/System/Library/Fonts/STHeiti Light.ttc','/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf']
 font=None; small=None
 for fp in fontpaths:
  try:
   if Path(fp).exists(): font=ImageFont.truetype(fp,20); small=ImageFont.truetype(fp,13); break
  except Exception: pass
 if font is None: font=ImageFont.load_default(); small=font
 d.rectangle((0,0,targetw,labelh),fill=(238,238,238));d.rectangle((targetw+gap,0,targetw*2+gap,labelh),fill=(226,235,244))
 d.text((14,9),'现状',fill=(20,20,20),font=font);d.text((targetw+gap+14,9),'方案 · '+layerlabel,fill=(20,20,20),font=font)
 d.text((12,labelh+8),caption,fill=(50,50,50),font=small)
 canvas.paste(b,(0,labelh+caph));canvas.paste(a,(targetw+gap,labelh+caph))
 canvas.save(out)

def compare_one(browser,s):
 tmp=COMP/'_tmp';tmp.mkdir(exist_ok=True)
 before=tmp/(s['id']+'-before.png');after=tmp/(s['id']+'-after.png')
 rec=dict(s);rec['problems']=[];rec['applied']={}
 ctx=ctx_for(browser,s['role'],s['vp'],s['theme'])
 try:
  page=open_page(ctx,s['role'],s['route'],s['theme'])
  if s.get('setup'):
   try: rec['setup_result']=page.evaluate(s['setup'])
   except Exception as e: rec['problems'].append('setup failed: '+str(e).split('\n')[0])
   page.wait_for_timeout(s.get('setup_wait',900))
  settle_page(page,s.get('home',False))
  rec['before_url']=page.url.replace(BASE,'');rec['before_view']=page.evaluate("() => (document.querySelector('.view-section.active')||{}).id||''")
  shot(page,before,s.get('home',False))
  problems,applied=apply_layers(page,s['layers']);rec['problems']+=problems;rec['applied']=applied
  shot(page,after,s.get('home',False))
  caption=f"{s['id']} · {s['route']} · {s['role']} · {s['vp']} · {s['theme']}"
  compose(before,after,COMP/(s['id']+'.png'),caption,layers_label(s['layers']))
  rec['image']='comparisons/'+s['id']+'.png'
 except Exception as e:
  rec['problems'].append('fatal: '+str(e).split('\n')[0][:300]);rec['traceback']=traceback.format_exc()[-1000:]
 finally: ctx.close()
 return rec

def write_readme(rows):
 lines=['# Before/after comparison images','', '| id | route | role | vp | theme | layers | apply problems |','|---|---|---|---|---|---|---|']
 for r in rows:
  probs='; '.join(r.get('problems') or []) or 'none observed'
  lines.append(f"| {r['id']} | `{r['route']}` | {r['role']} | {r['vp']} | {r['theme']} | {layers_label(r['layers'])} | {probs.replace('|','/')} |")
 lines.append('')
 (COMP/'README.md').write_text('\n'.join(lines),encoding='utf8')
 (COMP/'results.json').write_text(json.dumps(rows,ensure_ascii=False,indent=2),encoding='utf8')

def main():
 rows=[]
 with sync_playwright() as p:
  browser=p.chromium.launch(headless=True)
  for s in SHOTS:
   print('COMPARE',s['id'],flush=True)
   rows.append(compare_one(browser,s))
  browser.close()
 write_readme(rows)
 print('COMPARE_DONE',len(rows),'problems',sum(bool(r['problems']) for r in rows))

if __name__=='__main__':main()
