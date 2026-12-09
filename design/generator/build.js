const fs=require('fs');const W=require('./web');const {screens}=require('./tv');
const OUT=process.argv[2];
const webCss=fs.readFileSync('/tmp/gen/web.css','utf8'),tvCss=fs.readFileSync('/tmp/gen/tv.css','utf8');
const LOGO=(()=>{let x=fs.readFileSync('/home/michele/projects/Materialious-wt-design/materialious/static/logo.svg','utf8');const inner=x.replace(/^[\s\S]*?<defs[^>]*\/>/,'').replace(/<\/svg>\s*$/,'').replace(/ id="[^"]*"/g,'').replace(/color:#000000;/g,'').replace(/fill:#ffffff/g,'fill:currentColor');return `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs><g id="mlogo">${inner}</g></defs></svg>`})();
const DECISION=`<div class="note decision"><h3>DECISION</h3><p>Variant A chosen by Michele on 2026-12-09; Materialious logo only, no product name text, no YouTube marks.</p><p>QWERTY on-screen keyboard on every client that draws its own keyboard (TV search; the PIN uses a numeric keypad; phone and web use the system keyboard).</p><p>Status: <b>accepted</b></p></div>`;
const pageCss=`*{box-sizing:border-box}body{margin:0;background:#0b0b0c;color:#e8e8e8;font:15px/1.5 system-ui,Roboto,sans-serif}
.page{max-width:1700px;margin:0 auto;padding:32px 24px 80px}h1{font-size:30px;margin:0 0 6px}h2{font-size:22px;margin:40px 0 4px}h3{font-size:16px;margin:0 0 8px;color:#fff}
.lead{color:#a8a8a8;max-width:900px}.note{background:#17171a;border:1px solid #2a2a30;border-radius:14px;padding:18px 22px;margin:18px 0}
.note.q ol li{margin-bottom:8px}.note em{color:#9fd0ff;font-style:normal}code,.mono{font-family:ui-monospace,Consolas,monospace;font-size:13px;color:#ffd58a}
table{border-collapse:collapse;font-size:13px}td,th{border:1px solid #2a2a30;padding:4px 10px;text-align:left}
.row{display:flex;flex-wrap:wrap;align-items:flex-start}.fw{margin:0 24px 28px 0}.cap{font-size:12px;color:#8a8a92;margin-bottom:6px}
.fscale{position:relative;overflow:hidden;border-radius:14px;border:1px solid #2a2a30}.frame,.tv{transform-origin:0 0}
.var{border-top:1px solid #2a2a30;margin-top:30px;padding-top:6px}.axis{color:#9fd0ff;margin:0 0 12px}
.ch li{margin-bottom:4px}a{color:#9fd0ff}
body.solo{background:#000}.solo .nosolo,.solo .cap{display:none!important}.solo .page{max-width:none;padding:0;margin:0}.solo .var{border:0;margin:0;padding:0}.solo .var>h2,.solo .var>.axis{display:none}.solo .fw{margin:0}.solo .row{display:block}.solo .fscale{border:0;border-radius:0}
#stage{display:none}.live #stage{display:block;position:absolute;left:0;top:0;width:1920px;height:1080px;-webkit-transform-origin:0 0;transform-origin:0 0}`;
const fw=(id,cap,html,w,h,s)=>`<div class="fw" id="w-${id}" data-w="${w}" data-h="${h}"><div class="cap">${cap}</div><div class="fscale" style="width:${w*s}px;height:${h*s}px"><div class="scalein" style="width:${w}px;height:${h}px;transform:scale(${s});transform-origin:0 0">${html}</div></div></div>`;
const js=`(function(){var h=location.hash.slice(1);
function solo(id){var w=document.getElementById('w-'+id);if(!w)return;document.body.className+=' solo';var all=document.querySelectorAll('.fw');for(var i=0;i<all.length;i++){if(all[i]!==w)all[i].style.display='none'}var fs=w.querySelector('.fscale'),sc=w.querySelector('.scalein');fs.style.width=w.getAttribute('data-w')+'px';fs.style.height=w.getAttribute('data-h')+'px';sc.style.transform='none'}
if(h.indexOf('f-')===0)solo(h.slice(2));
document.addEventListener('click',function(e){var t=e.target;while(t&&t!==document){if(t.className&&typeof t.className==='string'){if(/(^| )(meb|me2)( |$)/.test(t.className)){var f=t;while(f&&!(f.className&&/(^| )frame( |$)/.test(f.className)))f=f.parentNode;if(f)f.className=f.className.indexOf(' open')>-1||f.className.indexOf('openpop')>-1?f.className.replace(' openpop','').replace(' open',''):f.className+(f.className.indexOf(' dk ')>-1?' openpop':' open');return}
if(/(^| )scrim( |$)/.test(t.className)){var g=t;while(g&&!(g.className&&/(^| )frame( |$)/.test(g.className)))g=g.parentNode;if(g)g.className=g.className.replace(' open','');return}}t=t.parentNode}});
if(typeof TVS!=='undefined'&&h.indexOf('live-')===0)live(h.slice(5));
function live(v){document.body.className+=' solo live';var st=document.getElementById('stage');document.querySelector('.page').style.display='none';var cur='profiles',hist=[],prof=['Anna',330];
function scale(){st.style.transform='scale('+(window.innerWidth/1920)+')'}scale();window.addEventListener('resize',scale);
function setFocus(el){var o=st.querySelectorAll('.foc');for(var i=0;i<o.length;i++)o[i].classList.remove('foc');el.classList.add('foc');
 var s=el.parentNode;while(s&&s!==st&&!(s.className&&String(s.className).indexOf('shelf-in')>-1))s=s.parentNode;
 if(s&&s!==st){var host=el.parentNode;while(host&&host.parentNode!==s)host=host.parentNode;var first=s.firstElementChild;var step=host.offsetWidth+parseInt(host.style.marginRight||28,10);var sh=Math.max(0,host.offsetLeft-first.offsetLeft-step);s.style.transform='translateX(-'+sh+'px)'}}
function show(name,push){if(push!==false&&cur!==name&&!(name==='home'&&cur==='switcher'))hist.push(cur);cur=name;st.innerHTML=TVS[v][name];var cn=st.querySelectorAll('.cavn');for(var q=0;q<cn.length;q++)cn[q].textContent=prof[0];var c=st.querySelectorAll('.cav');for(var i=0;i<c.length;i++){c[i].textContent=prof[0][0];c[i].style.background='hsl('+prof[1]+',50%,40%)'}var r=st.querySelectorAll('.ril');for(var j=0;j<r.length;j++){}var f=st.querySelector('.swpA .foc,.swpB .foc,.swpC .foc')||st.querySelector('.foc');if(f)setFocus(f)}
function cands(){var all=st.querySelectorAll('[data-f]');var panel=cur==='switcher'?st.querySelector('.swpA,.swpB,.swpC'):null;var o=[];for(var i=0;i<all.length;i++){var e=all[i];if(panel&&!panel.contains(e))continue;var r=e.getBoundingClientRect();var host=e.parentNode;while(host&&host!==st&&!(host.className&&String(host.className).indexOf('shw')>-1||host.className&&String(host.className).indexOf('upr')>-1||host.className&&String(host.className).indexOf('shC')>-1))host=host.parentNode;if(host&&host!==st&&host!==document){var hr=host.getBoundingClientRect();if(r.left<hr.left-2||r.left>1920)continue}o.push(e)}return o}
function move(d){var f=st.querySelector('.foc');if(!f)return;var a=f.getBoundingClientRect();var ax=a.left+a.width/2,ay=a.top+a.height/2;var best=null,bs=1e9,c=cands();for(var i=0;i<c.length;i++){if(c[i]===f)continue;var b=c[i].getBoundingClientRect();var bx=b.left+b.width/2,by=b.top+b.height/2;var dx=bx-ax,dy=by-ay;var p,q;if(d==='l'){if(dx>-4)continue;p=-dx;q=Math.abs(dy)}else if(d==='r'){if(dx<4)continue;p=dx;q=Math.abs(dy)}else if(d==='u'){if(dy>-4)continue;p=-dy;q=Math.abs(dx)}else{if(dy<4)continue;p=dy;q=Math.abs(dx)}var sc=p+q*3;if(sc<bs){bs=sc;best=c[i]}}if(best)setFocus(best)}
function ok(){var f=st.querySelector('.foc');if(!f)return;var p=f.getAttribute('data-p');if(p){var x=p.split('|');prof=[x[0],parseInt(x[1],10)]}var g=f.getAttribute('data-go');if(g)show(g)}
function back(){if(cur==='profiles')return;if(cur==='switcher'){show('home',false);return}if(cur==='home'){show('profiles',false);hist=[];return}var p=hist.pop();show(p||'home',false)}
document.addEventListener('keydown',function(e){var k=e.keyCode;if(k===37)move('l');else if(k===39)move('r');else if(k===38)move('u');else if(k===40)move('d');else if(k===13)ok();else if(k===10009||k===27||k===8)back();else return;e.preventDefault()});
window.__tv={show:show,cur:function(){return cur},prof:function(){return prof}};show('profiles',false)}
})();`;
const list=(a)=>`<ol>${a.map(x=>`<li>${x}</li>`).join('')}</ol>`;
// ---------- phone/web
function phonePage(){
 const v='vA',id='pA';
 const row=(items,w,h,s,pre)=>`<div class="row">`+items.map(x=>fw(pre+x[0],x[2]||x[0],x[1],w,h,s)).join('')+`</div>`;
 const body=`<section class="var"><div class="cap">Phone 390 × 844</div>`+
   row([['feed',W.P_feed(v)],['watch',W.P_watch(v)],['search',W.P_search(v)],['channel',W.P_channel(v)]],390,844,1,id+'-')+
   `<div class="cap">Multi-user: profile sheet, shared-device picker, add by code, add by password, light</div>`+
   `<div class="row">`+[['sheet',W.P_feed(v,{sheet:1})],['picker',W.P_picker(v)],['add-code',W.P_add(v)],['add-password',W.P_addpw(v)]].map(x=>fw(id+'-'+x[0],x[0],x[1],390,844,1)).join('')+fw(id+'-light','feed, light',W.P_feed(v,{light:1}),390,844,.75)+`</div>`+
   `<div class="cap">Desktop 1440 × 900 at 50 %. From 1280 px: 6 columns, no avatars on cards; below: 4 columns with avatars</div><div class="row">`+
   [['feed',W.D_feed(v)],['watch',W.D_watch(v)],['search',W.D_search(v)],['channel',W.D_channel(v)],['switcher',W.D_pop(v)],['picker',W.D_picker(v)],['add',W.D_add(v)]].map(x=>fw(id+'-d-'+x[0],'desktop '+x[0],x[1],1440,900,.5)).join('')+`</div></section>`;
 const qs=[
 '<em>Theme.</em> Follow the system, dark by default; light shown inset. Surfaces neutral; only accents use the user\'s seed colour <code>--primary</code>.',
 '<em>Picker at launch on a shared device.</em> Optional per device, off by default; switched on in Settings, Profiles.',
 '<em>Add a profile.</em> Code first on a device that is not the owner\'s, password on the personal device; both in one screen.',
 '<em>Profile switch.</em> <code>switchProfile</code> reloads the page today; confirm that is acceptable on a phone.'];
 const be=`<div class="note"><h3>Multi-user: what exists and what is new</h3><ul><li><b>Exists:</b> <code>lib/auth.ts</code> device profile registry (<code>addProfile</code>, <code>switchProfile</code>, <code>addAccount</code>): one credentials slot and one storage namespace per profile; a switch reloads. Accounts are Materialious internal accounts or Invidious accounts.</li><li><b>Exists:</b> quick connect (<code>/api/user/quickConnect/*</code>): the device shows a code and a libsodium public key, a signed-in device sends its credentials sealed to it; 5-minute expiry, I/L/O normalised.</li><li><b>New (UI only):</b> avatar sheet and popover, shared-device picker, add-profile screens, a launch-picker device setting, profile colour and initial derived from the username, optional PIN per profile, Guest.</li></ul></div>`;
 const tokens=`<div class="note"><h3>Tokens</h3><table><tr><td>surface</td><td class="mono">#0f0f0f</td></tr><tr><td>surface-container</td><td class="mono">#272727, #1f1f1f</td></tr><tr><td>on-surface / variant</td><td class="mono">#f1f1f1 / #aaaaaa</td></tr><tr><td>outline</td><td class="mono">#3f3f3f</td></tr><tr><td>accent</td><td class="mono">#ff4e45 progress; #f1f1f1 filled buttons</td></tr><tr><td>radius</td><td>12 cards, 8 chips, 18 pills</td></tr><tr><td>type</td><td>Roboto 15/500 titles (2-line clamp), 12 meta, 18/500 watch title; touch targets 48 px</td></tr></table></div>`;
 return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="status" content="accepted"><title>Materialious: new interface (phone and web)</title><style>${pageCss}\n${webCss}</style></head><body>${LOGO}<div class="page"><div class="nosolo"><h1>New interface, phone and web</h1>${DECISION}${tokens}${be}<div class="note q"><h3>Open questions</h3>${list(qs)}</div></div>${body}</div><script>${js}</script></body></html>`;
}
// ---------- tv
function tvPage(){
 const n='A';const TV={};TV.tA=screens('tA');
 const S=TV.tA;
 const body=`<section class="var"><p class="axis"><a href="#live-tA" target="_blank">Open it live</a> (arrow keys, Enter, Esc or Backspace for Back)</p><div class="row">`+
   [['profiles','Profile picker (launch)'],['pin','Profile with PIN'],['add','Add profile: code'],['home','Home: Subscriptions'],['switcher','Switch profile from here. Reloads the app: a few seconds on the TV'],['watch','Watch'],['search','Search']].map(x=>fw('tA-'+x[0],x[1],S[x[0]],1920,1080,.5)).join('')+`</div></section>`;
 const qs=[
 '<em>Hero updates on focus.</em> Debounced 400 ms; swapping the backdrop on every key press makes Chromium 69 repaint a full-screen image at key-repeat speed.',
 '<em>Focus style.</em> 6 px white ring, scale 1.08, bold title; only transform and opacity are animated. Rail items invert to white.',
 '<em>On-screen keyboard.</em> QWERTY layout (digits row on top, space and backspace below) with live suggestions; results appear as you type.',
 '<em>Profile picker at launch.</em> Shown when two or more profiles exist, focus on the last used one; skipped with one profile. No timeout.',
 '<em>PIN.</em> Optional, 4 digits, device-local, off by default. It protects the feed, not the account.',
 '<em>Guest.</em> One tile: no sign-in, no history written, trending shelf instead of subscriptions.',
 '<em>Adding a profile.</em> Code and QR shown by the TV; the phone approves. Code expires in 5 minutes.',
 '<em>Switching profile.</em> From the rail avatar at any time; Back closes the panel. Today the switch reloads the page; a warm switch without a reload is a later optimisation.',
 '<em>Back key.</em> Hides the player overlay, then leaves the video; from Home it returns to the picker; never exits from a nested screen.'];
 const be=`<div class="note"><h3>Multi-user: what exists and what is new</h3><ul><li><b>Exists:</b> internal accounts with per-account subscriptions, history, playlists and settings; the device profile registry in <code>lib/auth.ts</code> (<code>switchProfile</code> reloads the page, a few seconds on the TV).</li><li><b>Exists:</b> quick connect built for this device: <code>createQuickConnectPairing</code> shows the code and registers a public key, <code>sendToQuickConnectDevice</code> delivers the credentials sealed to it.</li><li><b>New:</b> picker screen and launch rule, rail profile panel, Guest profile, optional PIN, QR deep link on the code screen, avatar colour from the username.</li></ul></div>`;
 const cons=`<div class="note"><h3>Samsung Tizen 5.5, Chromium 69</h3><p>No flexbox <code>gap</code>, <code>aspect-ratio</code>, <code>:is()</code>, <code>:has()</code>, <code>clamp()</code>, <code>inset</code>, <code>backdrop-filter</code>, optional chaining. Safe area 5 %: 96 px left and right, 54 px top and bottom (dashed). Text at least 22 px.</p></div>`;
 const tokens=`<div class="note"><h3>Tokens</h3><p>Dark only. Surface <span class="mono">#0f0f0f</span>, raised <span class="mono">#1b1b1b</span> / <span class="mono">#262626</span>, text <span class="mono">#ffffff</span> and <span class="mono">#b8b8b8</span>, accent <span class="mono">#ff4e45</span>, focus <span class="mono">#ffffff</span> ring 6 px with 1.08 scale. Card 340 px, 16:9.</p></div>`;
 const tvs=`var TVS={'tA':${JSON.stringify(TV.tA)}};`;
 return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="status" content="accepted"><title>Materialious: new interface (TV)</title><style>${pageCss}\n${tvCss}</style></head><body>${LOGO}<div class="page"><div class="nosolo"><h1>New interface, TV</h1>${DECISION}${tokens}${cons}${be}<div class="note q"><h3>Open questions</h3>${list(qs)}</div></div>${body}</div><div id="stage"></div><script>${tvs}</script><script>${js}</script></body></html>`;
}
fs.mkdirSync(OUT+'/new-ui-phone-web',{recursive:true});fs.mkdirSync(OUT+'/new-ui-tv',{recursive:true});
fs.writeFileSync(OUT+'/new-ui-phone-web/index.html',phonePage());fs.writeFileSync(OUT+'/new-ui-tv/index.html',tvPage());
