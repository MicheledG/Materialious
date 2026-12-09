const {ic,V,CH,chHue,bg,av,th,card,cards}=require('./common');
const PR=[['Anna',330],['Luca',205],['Giulia',140],['Piero',35]];
const pav=(n,h,cls='')=>`<div class="av ${cls}" style="background:${n==='Guest'?'#4a4a4a':'hsl('+h+',50%,40%)'}">${n[0]}</div>`;
const me=(cls='sm')=>pav('Anna',330,cls);
const ib=(n,extra='')=>`<span class="ib ${extra}">${ic(n)}</span>`;
const logo=`<span class="logo"><svg width="36" height="29" viewBox="50.17 104.37 109.67 88.27"><use xlink:href="#mlogo"/></svg></span>`;
const status=`<div class="status"><span>9:41</span><span>5G ▮▮▮</span></div>`;
const NAV=[['subs','Subscriptions'],['search','Search'],['list','Playlists'],['hist','History'],['me','You']];
const nav=(sel)=>`<div class="bn">${NAV.map((n,i)=>`<div class="ni${i===sel?' on':''}"><span class="pl">${n[0]==='me'?pav('Anna',330,'xs'):ic(n[0])}</span><span class="lb">${n[1]}</span></div>`).join('')}</div>`;
const chips=(a)=>`<div class="chips">${a.map((c,i)=>`<span class="chip${i===0?' on':''}">${c}</span>`).join('')}</div>`;
const strip=()=>`<div class="strip">${CH.slice(0,7).map((c,i)=>`<div class="s">${av(c,'lg'+(i===1?' dot':''))}<span>${c.split(' ')[0]}</span></div>`).join('')}</div>`;
const sub=()=>`<span class="sbtn">Subscribe</span>`;
const subd=()=>`<span class="sbtn d">Subscribed</span>`;
const player=(big)=>`<div class="pl16" style="${bg(20)}"><div class="ctr"><span class="pp">${ic('pause',32)}</span></div><div class="pt">${ic('chev',24)}<span class="sp"></span>${ic('more',22)}</div><div class="pb"><span>8:14 / 12:41</span></div><div class="sc"><i style="width:65%"></i><b style="left:65%"></b></div></div>`;
const acts=()=>`<div class="acts"><span class="act">${ic('like',20)}12K</span><span class="act">${ic('share',20)}Share</span><span class="act">${ic('list',20)}Save</span></div>`;
const chrow=()=>`<div class="chrow">${av('Cucina di Marta','lg')}<div class="tx"><b>Cucina di Marta</b><span>238K subscribers</span></div>${subd()}</div>`;
const topPh=()=>`<div class="tb"><span class="logowrap">${logo}</span><span class="sp"></span><span class="ib meb">${me()}</span></div>`;
const topPhC=()=>`<div class="tb"><div class="pill">${ic('search')}<span>Search subscriptions</span><span class="me2">${me('sm')}</span></div></div>`;
const sheetPh=()=>`<div class="scrim"></div><div class="sheet"><div class="grab"></div>${PR.map((p,i)=>`<div class="row2${i===0?' cur':''}">${pav(p[0],p[1],'md')}<div class="tx"><b>${p[0]}</b></div>${i===0?`<span class="chk">${ic('play',0)}<svg width="22" height="22" viewBox="0 0 24 24"><path fill="currentColor" d="M9 16.2L4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4z"/></svg></span>`:''}</div>`).join('')}<div class="row2 plain"><span class="ic0">${ic('add')}</span><div class="tx"><b>Add profile</b></div></div><div class="row2 plain"><span class="ic0">${ic('gear')}</span><div class="tx"><b>Settings</b></div></div><div class="row2 plain"><span class="ic0">${ic('logout')}</span><div class="tx"><b>Sign out Anna</b></div></div></div>`;
const phone=(v,inner,cls='')=>`<div class="frame ph ${v} ${cls}">${status}${inner}</div>`;

const P_feed=(v,o={})=>{
 const top=v==='vC'?topPhC():topPh();
 const body=v==='vB'
  ?`${chips(['All','Unwatched','Today','Live'])}<div class="grid2">${cards(8)}</div>`
  :`${strip()}${chips(['All','Unwatched','Today','Live','Videos'])}<div class="list1">${cards(4)}</div>`;
 return phone(v,`${top}<div class="ct">${body}</div>${nav(0)}<div class="swrap">${sheetPh()}</div>`,(o.light?'light ':'')+(o.sheet?'open':''));
};
const P_watch=(v)=>{
 const rel=v==='vB'?V.slice(1,6).map(x=>`<div class="rw"><div class="th" style="${bg(x[5])}"><span class="dur">${x[4]}</span></div><div class="tx"><div class="t">${x[0]}</div><div class="m">${x[1]}<br>${x[2]} · ${x[3]}</div></div><span class="mo">${ic('more',20)}</span></div>`).join('')
   :cards(3,{},1);
 return phone(v,`${player()}<div class="ct watch"><div class="wt"><h1>Pasta alla gricia: la ricetta senza errori</h1><div class="m">182K views · 3 hours ago · <b>...more</b></div></div>${chrow()}${acts()}<div class="cm">${ic('comment',20)}<span><b>Comments</b> 214</span><span class="sp"></span>${ic('chev',20)}</div><div class="upn"><b>Up next</b><span class="sp"></span><span class="tg"><i></i></span></div><div class="${v==='vB'?'rws':'list1'}">${rel}</div></div>`);
};
const P_search=(v)=>{
 const chrw=`<div class="resch">${av('Cucina di Marta','xl')}<div class="tx"><b>Cucina di Marta</b><span>@cucinadimarta · 238K subscribers</span></div>${sub()}</div>`;
 const res=v==='vB'?V.slice(0,6).map(x=>`<div class="rw lg"><div class="th" style="${bg(x[5])}"><span class="dur">${x[4]}</span></div><div class="tx"><div class="t">${x[0]}</div><div class="m">${x[2]} · ${x[3]}<br>${x[1]}</div></div></div>`).join('')
   :cards(3,{},0);
 return phone(v,`<div class="tb sb">${ib('back')}<div class="inp"><span>pasta alla gricia</span>${ic('close',20)}</div></div><div class="ct">${chips(['All','Videos','Channels','Playlists','This week'])}${chrw}<div class="${v==='vB'?'rws':'list1'}">${res}</div></div>${nav(1)}`);
};
const P_channel=(v)=>{
 const head=v==='vB'
  ?`<div class="chh b">${av('Passo Lento','xl')}<div class="tx"><b>Passo Lento</b><span>@passolento · 96K subscribers · 214 videos</span></div>${sub()}</div>`
  :`<div class="ban" style="${bg(205)}"></div><div class="chh">${av('Passo Lento','xxl')}<div class="tx"><b>Passo Lento</b><span>@passolento · 96K subscribers</span><span>214 videos</span></div></div><div class="wide">${sub()}</div>`;
 return phone(v,`<div class="tb">${ib('back')}<span class="sp"></span>${ib('search')}${ib('more')}</div><div class="ct">${head}<div class="tabs"><span class="on">Videos</span><span>Live</span><span>Playlists</span><span>About</span></div><div class="${v==='vB'?'grid2':'list1'}">${cards(v==='vB'?6:3,{},1)}</div></div>${nav(0)}`);
};
const P_picker=(v)=>phone(v,`<div class="pk">${PR.concat([['Guest',210]]).map((p,i)=>`<div class="pkc${i===0?' on':''}">${pav(p[0],p[1],'pkav')}<span>${p[0]}</span></div>`).join('')}<div class="pkc">${`<div class="av pkav add">${ic('add',36)}</div>`}<span>Add</span></div></div>`);
const P_add=(v)=>phone(v,`<div class="tb">${ib('close')}<b class="ttl">Add profile</b></div><div class="ct addp"><div class="seg"><span class="on">Code</span><span>Password</span></div><div class="code">7KQ4-M2XD</div><div class="cinfo"><span class="spin"></span><span>Expires in 4:52</span></div></div>`);
const P_addpw=(v)=>phone(v,`<div class="tb">${ib('close')}<b class="ttl">Add profile</b></div><div class="ct addp"><div class="seg"><span>Code</span><span class="on">Password</span></div><div class="fld"><i>Username</i><span>luca</span></div><div class="fld"><i>Password</i><span>••••••••••</span></div><div class="btn">Sign in</div></div>`);
function qr(n){let s='',r=7;const c=21,u=n/c;for(let y=0;y<c;y++)for(let x=0;x<c;x++){const f=(x<7&&y<7)||(x>13&&y<7)||(x<7&&y>13);let on=f?((x%6===0||y%6===0||x%6===6||y%6===6||(x%6>1&&x%6<5&&y%6>1&&y%6<5))&&!(x%6===1&&y%6===1&&false)):((x*7+y*13+x*y)%5<2);if(f){const lx=x%14%7,ly=y%14%7;on=lx===0||lx===6||ly===0||ly===6||(lx>=2&&lx<=4&&ly>=2&&ly<=4)}if(on)s+=`<rect x="${(x*u).toFixed(1)}" y="${(y*u).toFixed(1)}" width="${u.toFixed(1)}" height="${u.toFixed(1)}"/>`}return `<svg width="${n}" height="${n}" viewBox="0 0 ${n} ${n}" fill="#111" style="background:#fff;padding:8px;border-radius:8px">${s}</svg>`}

/* desktop */
const SB=[['subs','Subscriptions'],['search','Search'],['list','Playlists'],['hist','History']];
const side=(v,sel=0)=>{
 if(v==='vA')return `<div class="sb xp">${SB.map((n,i)=>`<div class="si${i===sel?' on':''}">${ic(n[0])}<span>${n[1]}</span></div>`).join('')}<hr><h4>Channels</h4>${CH.map(c=>`<div class="si">${av(c,'xs')}<span>${c}</span></div>`).join('')}<hr><div class="si">${ic('gear')}<span>Settings</span></div></div>`;
 return `<div class="sb mini">${SB.map((n,i)=>`<div class="si${i===sel?' on':''}"><span class="pl">${ic(n[0])}</span><span>${n[1]}</span></div>`).join('')}<div class="si"><span class="pl">${ic('gear')}</span><span>Settings</span></div></div>`;
};
const topD=(v,o={})=>`<div class="tbd">${ib('menu')}${logo}<div class="srch">${ic('search',20)}<span>${o.q||'Search subscriptions'}</span></div><span class="sp"></span><span class="meb">${me('sm')}</span>${popD()}</div>`;
const popD=()=>`<div class="pop"><div class="pcur">${pav('Anna',330,'md')}<div class="tx"><b>Anna</b><span>@anna</span></div></div>${PR.slice(1).map(p=>`<div class="row2">${pav(p[0],p[1],'md')}<div class="tx"><b>${p[0]}</b></div></div>`).join('')}<hr><div class="row2 plain"><span class="ic0">${ic('add')}</span><div class="tx"><b>Add profile</b></div></div><div class="row2 plain"><span class="ic0">${ic('gear')}</span><div class="tx"><b>Settings</b></div></div><div class="row2 plain"><span class="ic0">${ic('logout')}</span><div class="tx"><b>Sign out Anna</b></div></div></div>`;
const desk=(v,inner,cls='')=>`<div class="frame dk ${v} ${cls}">${inner}</div>`;
const D_feed=(v,o={})=>desk(v,`${topD(v,o)}<div class="body">${side(v)}<div class="main"><div class="chips">${['All','Unwatched','Today','Live','Videos'].map((c,i)=>`<span class="chip${i?'':' on'}">${c}</span>`).join('')}</div><div class="gridD">${cards(24)}</div></div></div>`);
const D_watch=(v)=>desk(v,`${topD(v)}<div class="body"><div class="main wmain"><div class="wl"><div class="pl16 dpl" style="${bg(20)}"><div class="ctr"><span class="pp">${ic('pause',44)}</span></div><div class="pb"><span>8:14 / 12:41</span></div><div class="sc"><i style="width:65%"></i><b style="left:65%"></b></div></div><h1>Pasta alla gricia: la ricetta senza errori</h1><div class="chrow">${av('Cucina di Marta','lg')}<div class="tx"><b>Cucina di Marta</b><span>238K subscribers</span></div>${subd()}<span class="sp"></span>${acts()}</div><div class="desc"><b>182K views · 3 hours ago</b><br>Guanciale, pecorino e pepe: i tre errori che rovinano la crema, e come evitarli.<br><b>...more</b></div></div><div class="wr"><div class="upn"><span class="chip on">All</span><span class="chip">From Cucina di Marta</span><span class="sp"></span><span class="tg"><i></i></span></div>${V.slice(1,7).map(x=>`<div class="rw"><div class="th" style="${bg(x[5])}"><span class="dur">${x[4]}</span></div><div class="tx"><div class="t">${x[0]}</div><div class="m">${x[1]}<br>${x[2]} · ${x[3]}</div></div></div>`).join('')}</div></div></div>`);
const D_search=(v)=>desk(v,`${topD(v,{q:'pasta alla gricia'})}<div class="body">${side(v,1)}<div class="main"><div class="chips">${['All','Videos','Channels','Playlists','This week'].map((c,i)=>`<span class="chip${i?'':' on'}">${c}</span>`).join('')}</div><div class="resl"><div class="resch">${av('Cucina di Marta','xxl')}<div class="tx"><b>Cucina di Marta</b><span>@cucinadimarta · 238K subscribers</span></div>${sub()}</div>${V.slice(0,5).map(x=>`<div class="rw lg"><div class="th" style="${bg(x[5])}"><span class="dur">${x[4]}</span></div><div class="tx"><div class="t">${x[0]}</div><div class="m">${x[2]} · ${x[3]}</div><div class="cr">${av(x[1],'xs')}<span>${x[1]}</span></div><div class="sn">${x[7]||'Guanciale, pecorino e pepe: la ricetta passo per passo.'}</div></div></div>`).join('')}</div></div></div>`);
const D_channel=(v)=>desk(v,`${topD(v)}<div class="body">${side(v)}<div class="main"><div class="ban" style="${bg(205)}"></div><div class="chh">${av('Passo Lento','xxl')}<div class="tx"><b>Passo Lento</b><span>@passolento · 96K subscribers · 214 videos</span><span class="bio">Escursioni e montagna, dall’Appennino alle Dolomiti.</span></div>${sub()}</div><div class="tabs"><span class="on">Videos</span><span>Live</span><span>Playlists</span><span>About</span></div><div class="gridD">${cards(12,{},1)}</div></div></div>`);
const D_pop=(v)=>desk(v,`${topD(v,{pop:1})}<div class="body">${side(v)}<div class="main"><div class="chips"><span class="chip on">All</span><span class="chip">Unwatched</span></div><div class="gridD">${cards(24)}</div></div></div>`,'openpop');
const D_picker=(v)=>desk(v,`<div class="pkD">${PR.concat([['Guest',210]]).map((p,i)=>`<div class="pkc${i===0?' on':''}">${pav(p[0],p[1],'pkav')}<span>${p[0]}</span></div>`).join('')}<div class="pkc"><div class="av pkav add">${ic('add',48)}</div><span>Add</span></div></div>`);
const D_add=(v)=>desk(v,`${topD(v)}<div class="body">${side(v)}<div class="main"><div class="gridD dim">${cards(24)}</div></div></div><div class="scrim"></div><div class="dlg"><div class="dh"><b>Add profile</b>${ic('close',22)}</div><div class="seg"><span class="on">Code</span><span>Password</span></div><div class="dcode"><div><div class="code">7KQ4-M2XD</div><div class="cinfo"><span class="spin"></span><span>Expires in 4:52</span></div></div><div class="qr">${qr(132)}</div></div></div>`);
module.exports={P_feed,P_watch,P_search,P_channel,P_picker,P_add,P_addpw,D_feed,D_watch,D_search,D_channel,D_pop,D_picker,D_add};
