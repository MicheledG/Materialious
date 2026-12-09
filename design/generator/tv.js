const {ic,V,CH,chHue,bg,P}=require('./common');
P.lock='M18 8h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2zm-6 9c-1.1 0-2-.9-2-2s.9-2 2-2 2 .9 2 2-.9 2-2 2zm3.1-9H8.9V6c0-1.71 1.39-3.1 3.1-3.1 1.71 0 3.1 1.39 3.1 3.1v2z';
P.tick='M9 16.2L4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4z';
const PR=[['Anna',330],['Luca',205],['Giulia',140],['Piero',35,1],['Guest',210]];
const pa=(p,s,cls='')=>p[0]==='Guest'?`<span class="pa ${cls}" style="width:${s}px;height:${s}px;background:#4a4a4a;padding-top:${Math.round(s*.2)}px">${ic('person',Math.round(s*.6)).replace('class="ic"','class="ic" style="margin:0 auto"')}</span>`:`<span class="pa ${cls}" style="width:${s}px;height:${s}px;line-height:${s}px;font-size:${Math.round(s*.46)}px;background:hsl(${p[1]},50%,40%)">${p[0][0]}</span>`;
const cav=(s)=>`<span class="pa cav" style="width:${s}px;height:${s}px;line-height:${s}px;font-size:${Math.round(s*.46)}px;background:hsl(330,50%,40%)">A</span>`;
const f=(cls,go,inner,extra='')=>`<div class="fx ${cls}" data-f="1"${go?` data-go="${go}"`:''}${extra}>${inner}</div>`;
const tcard=(v,w,foc,go='watch',pg)=>`<div class="fx tc${foc?' foc':''}" data-f="1" data-go="${go}" style="width:${w}px"><div class="tth" style="${bg(v[5])}"><span class="tdur">${v[4]}</span>${v[6]?`<i class="tpg" style="width:${v[6]}%"></i>`:''}</div><div class="tt">${v[0]}</div><div class="tm">${v[1]} · ${v[3]}</div></div>`;
const shelf=(title,from,n,w,focIdx,mr=28)=>`<div class="shelf"><div class="sh">${title}</div><div class="shw"><div class="shelf-in" style="white-space:nowrap">${Array.from({length:n},(_,i)=>`<span class="sc" style="margin-right:${mr}px">${tcard(V[(i+from)%V.length],w,i===focIdx)}</span>`).join('')}</div></div></div>`;
const NAVI=[['search','Search','search'],['subs','Subscriptions','home'],['list','Playlists','home'],['hist','History','home'],['gear','Settings','home']];
const rail=(sel,exp)=>`<div class="rail${exp?' exp':''}"><div class="ritems">${f('ri','switcher',`<span class="rii">${cav(64)}</span><span class="ril cavn">Anna</span>`,' data-profile="1"')}${NAVI.map((n,i)=>f('ri'+(n[0]===sel?' sel':''),n[2]==='home'&&n[0]!=='subs'?'home':n[2],`<span class="rii">${ic(n[0],44)}</span><span class="ril">${n[1]}</span>`)).join('')}</div></div>`;
const heroTxt=(v,btn)=>`<div class="ht">${v[0]}</div><div class="hc"><span class="pa" style="width:48px;height:48px;line-height:48px;font-size:22px;background:hsl(${chHue[v[1]]||200},45%,38%)">${v[1][0]}</span><span>${v[1]}</span></div><div class="hm">${v[2]} · ${v[3]} · ${v[4]}</div>`;
const kb=(foc)=>{const rows=['1234567890','qwertyuiop','asdfghjkl','zxcvbnm'];const ind=[0,0,38,76];let r='';rows.forEach((row,i)=>{r+='<div class="kr" style="margin-left:'+ind[i]+'px">'+row.split('').map(k=>`<span class="fx key${k===foc?' foc':''}" data-f="1">${k}</span>`).join('')+'</div>'});
 return r+`<div class="kr"><span class="fx key wide" data-f="1">space</span><span class="fx key wide2" data-f="1">${ic('bksp',36)}</span></div>`};
const sugg=(foc)=>['pasta alla gricia','pasta alla gricia ricetta','pasta alla gricia vs carbonara'].map((s,i)=>`<div class="fx sg${i===foc?' foc':''}" data-f="1">${ic('search',32)}<span>${s}</span></div>`).join('');
const res=(n,w,from,foc)=>Array.from({length:n},(_,i)=>`<span class="sc" style="margin:0 28px 24px 0;display:inline-block;vertical-align:top">${tcard(V[(i+from)%V.length],w,i===foc)}</span>`).join('');
const frame=(v,inner,cls='')=>`<div class="tv ${v} ${cls}"><div class="safe"></div>${inner}</div>`;
const heroBg=(h,c)=>`<div class="hbg ${c||''}" style="${bg(h)}"></div>`;

/* profile picker */
const T_profiles=(v)=>{
 if(v==='tA')return frame(v,`<svg class="tlogo" width="72" height="58" viewBox="50.17 104.37 109.67 88.27"><use xlink:href="#mlogo"/></svg><div class="pkrow">${PR.map((p,i)=>`<span class="pkw"><div class="fx pk${i===0?' foc':''}" data-f="1" data-go="${p[2]?'pin':'home'}" data-p="${p[0]}|${p[1]}">${pa(p,220)}${p[2]?`<span class="lk">${ic('lock',40)}</span>`:''}</div><div class="pkn">${p[0]}</div></span>`).join('')}<span class="pkw"><div class="fx pk" data-f="1" data-go="add"><span class="pa addp" style="width:220px;height:220px;line-height:216px">${ic('add',96)}</span></div><div class="pkn">Add</div></span></div>`);
};
const qr=(n)=>{let s='';const c=25,u=n/c;for(let y=0;y<c;y++)for(let x=0;x<c;x++){const fnd=(x<7&&y<7)||(x>17&&y<7)||(x<7&&y>17);let on;if(fnd){const lx=x%18%7,ly=y%18%7;on=lx===0||lx===6||ly===0||ly===6||(lx>=2&&lx<=4&&ly>=2&&ly<=4)}else on=((x*7+y*13+x*y)%5<2);if(on)s+=`<rect x="${(x*u).toFixed(1)}" y="${(y*u).toFixed(1)}" width="${u.toFixed(1)}" height="${u.toFixed(1)}"/>`}return `<svg width="${n}" height="${n}" viewBox="0 0 ${n} ${n}" fill="#111" style="background:#fff;padding:20px">${s}</svg>`};
const T_add=(v)=>frame(v,`<div class="addw"><div class="addl"><div class="addt1">Add profile</div><div class="addcode">7KQ4-M2XD</div><div class="addst"><span class="spin"></span><span class="exp2" style="margin-left:0">4:52</span></div><div class="fx cbtn foc" data-f="1" data-go="profiles">Cancel</div></div><div class="addr">${qr(380)}</div></div>`);

/* switcher panel */
const swItems=(sel)=>PR.map((p,i)=>`<div class="fx sw${i===sel?' foc':''}" data-f="1" data-go="${p[2]?'pin':'home'}" data-p="${p[0]}|${p[1]}">${pa(p,72)}<span class="swn">${p[0]}</span>${i===0?`<span class="swc">${ic('tick',40)}</span>`:''}${p[2]?`<span class="swc">${ic('lock',36)}</span>`:''}</div>`).join('')+`<div class="fx sw" data-f="1" data-go="add"><span class="pa addp" style="width:72px;height:72px;line-height:70px">${ic('add',40)}</span><span class="swn">Add profile</span></div><div class="fx sw" data-f="1" data-go="profiles"><span class="pa addp" style="width:72px;height:72px;line-height:70px">${ic('subs',40)}</span><span class="swn">All profiles</span></div>`;

/* HOME */
const T_home=(v,sw)=>{
 const h=V[0],h2=V[1];
 if(v==='tA')return frame(v,`${heroBg(h2[5])}<div class="hfade"></div>${rail('subs',false)}<div class="mainA"><div class="hero">${heroTxt(h2)}</div>${shelf('New from your subscriptions',0,7,340,sw?-1:1)}${shelf('Continue watching',1,7,340,-1)}</div>${sw?`<div class="dim"></div><div class="swpA">${swItems(1)}</div>`:''}`,sw?'dimmed':'');
};
/* WATCH */
const ctrl=(foc)=>`<div class="cbar">${[['prev','prev'],['10','rw'],['pause','pp'],['10','ff'],['next','next']].map((b,i)=>`<span class="fx cb${b[1]==='pp'?' big':''}${foc===b[1]?' foc':''}" data-f="1">${b[0]==='10'?`<span class="n10">${b[1]==='rw'?'−10':'+10'}</span>`:ic(b[0],b[1]==='pp'?72:52)}</span>`).join('')}</div>`;
const chipsR=`<span class="cr1"><span class="fx cbs" data-f="1">${ic('cc',40)}</span><span class="fx cbs t" data-f="1">1x</span><span class="fx cbs t" data-f="1">1080p</span></span>`;
const T_watch=(v)=>{
 const w=V[0];const scr=(foc)=>`<div class="scw"><div class="scb"><i style="width:65%"></i></div><span class="fx knob${foc?' foc':''}" data-f="1" style="left:65%"></span><span class="tl">8:14</span><span class="tr">12:41</span></div>`;
 const top=`<div class="wtop"><div class="wtt">${w[0]}</div><div class="wch"><span class="pa" style="width:40px;height:40px;line-height:40px;font-size:20px;background:hsl(20,45%,38%)">C</span><span>${w[1]}</span></div></div>`;
 if(v==='tA')return frame(v,`${heroBg(w[5],'full')}<div class="wgrad"></div>${top}<div class="wbot">${scr(false)}<div class="crow">${chipsR}${ctrl('pp')}<span class="cr2"><span class="fx cbs t" data-f="1">Autoplay on</span></span></div><div class="upl">Up next</div><div class="upr"><div class="shelf-in" style="white-space:nowrap">${[1,2,3,4,5,6].map(i=>`<span class="sc" style="margin-right:24px">${tcard(V[i],300,false)}</span>`).join('')}</div></div></div>`);
};
/* SEARCH */
const T_search=(v)=>{
 const field=`<div class="fld2">${ic('search',44)}<span class="ft">pasta alla g</span><span class="caret"></span></div>`;
 if(v==='tA')return frame(v,`${rail('search',false)}<div class="srA"><div class="srL">${field}<div class="kb">${kb('o')}</div><div class="sgs">${sugg(-1)}</div></div><div class="srR">${res(6,320,0,-1)}</div></div>`);
};
const SCREENS={A:'tA',B:'tB',C:'tC'};
const T_pin=(v)=>frame(v,`<div class="pinw"><div class="pinav">${pa(PR[3],120)}</div><div class="pinn">Piero</div><div class="pind"><i class="on"></i><i class="on"></i><i></i><i></i></div><div class="pinpad">${[1,2,3,4,5,6,7,8,9].map(k=>`<span class="fx pk2${k===5?' foc':''}" data-f="1" data-go="home">${k}</span>`).join('')}<span class="fx pk2" data-f="1" data-go="profiles">${ic('back',44)}</span><span class="fx pk2" data-f="1" data-go="home">0</span><span class="fx pk2" data-f="1" data-go="home">${ic('bksp',44)}</span></div></div>`);
const screens=(v)=>({profiles:T_profiles(v),pin:T_pin(v),add:T_add(v),home:T_home(v),switcher:T_home(v,true),watch:T_watch(v),search:T_search(v)});
module.exports={screens};
