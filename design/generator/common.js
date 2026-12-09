const P = {
 home:'M10 20v-6h4v6h5v-8h3L12 3 2 12h3v8z',
 subs:'M20 8H4V6h16v2zm-2-6H6v2h12V2zm4 10v8c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2v-8c0-1.1.9-2 2-2h16c1.1 0 2 .9 2 2zm-6 4l-6-3.27v6.53L16 16z',
 search:'M15.5 14h-.79l-.28-.27A6.47 6.47 0 0016 9.5 6.5 6.5 0 109.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z',
 list:'M3 10h11v2H3zm0-4h11v2H3zm0 8h7v2H3zm13-1v8l6-4z',
 hist:'M13 3a9 9 0 00-9 9H1l3.89 3.89.07.14L9 12H6c0-3.87 3.13-7 7-7s7 3.13 7 7-3.13 7-7 7c-1.93 0-3.68-.79-4.94-2.06l-1.42 1.42A8.954 8.954 0 0013 21a9 9 0 000-18zm-1 5v5l4.28 2.54.72-1.21-3.5-2.08V8H12z',
 person:'M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 3c1.66 0 3 1.34 3 3s-1.34 3-3 3-3-1.34-3-3 1.34-3 3-3zm0 14.2a7.2 7.2 0 01-6-3.22c.03-1.99 4-3.08 6-3.08 1.99 0 5.97 1.09 6 3.08a7.2 7.2 0 01-6 3.22z',
 menu:'M3 18h18v-2H3v2zm0-5h18v-2H3v2zm0-7v2h18V6H3z',
 like:'M1 21h4V9H1v12zm22-11c0-1.1-.9-2-2-2h-6.31l.95-4.57.03-.32c0-.41-.17-.79-.44-1.06L14.17 1 7.59 7.59C7.22 7.95 7 8.45 7 9v10c0 1.1.9 2 2 2h9c.83 0 1.54-.5 1.84-1.22l3.02-7.05c.09-.23.14-.47.14-.73v-2z',
 share:'M18 16.08c-.76 0-1.44.3-1.96.77L8.91 12.7c.05-.23.09-.46.09-.7s-.04-.47-.09-.7l7.05-4.11c.54.5 1.25.81 2.04.81 1.66 0 3-1.34 3-3s-1.34-3-3-3-3 1.34-3 3c0 .24.04.47.09.7L8.04 9.81C7.5 9.31 6.79 9 6 9c-1.66 0-3 1.34-3 3s1.34 3 3 3c.79 0 1.5-.31 2.04-.81l7.12 4.16c-.05.21-.08.43-.08.65 0 1.61 1.31 2.92 2.92 2.92s2.92-1.31 2.92-2.92-1.31-2.92-2.92-2.92z',
 more:'M12 8c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm0 2c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm0 6c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2z',
 play:'M8 5v14l11-7z',
 pause:'M6 19h4V5H6v14zm8-14v14h4V5h-4z',
 bell:'M12 22c1.1 0 2-.9 2-2h-4c0 1.1.9 2 2 2zm6-6v-5c0-3.07-1.63-5.64-4.5-6.32V4c0-.83-.67-1.5-1.5-1.5s-1.5.67-1.5 1.5v.68C7.64 5.36 6 7.92 6 11v5l-2 2v1h16v-1l-2-2z',
 dl:'M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z',
 cast:'M21 3H3c-1.1 0-2 .9-2 2v3h2V5h18v14h-7v2h7c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zM1 18v3h3c0-1.66-1.34-3-3-3zm0-4v2c2.76 0 5 2.24 5 5h2c0-3.87-3.13-7-7-7zm0-4v2c4.97 0 9 4.03 9 9h2c0-6.08-4.93-11-11-11z',
 back:'M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z',
 next:'M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z',
 prev:'M6 6h2v12H6zm3.5 6l8.5 6V6z',
 bksp:'M22 3H7c-.69 0-1.23.35-1.59.88L0 12l5.41 8.11c.36.53.9.89 1.59.89h15c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm-3 12.59L17.59 17 14 13.41 10.41 17 9 15.59 12.59 12 9 8.41 10.41 7 14 10.59 17.59 7 19 8.41 15.41 12 19 15.59z',
 gear:'M19.43 12.98c.04-.32.07-.64.07-.98s-.03-.66-.07-.98l2.11-1.65c.19-.15.24-.42.12-.64l-2-3.46a.5.5 0 00-.61-.22l-2.49 1c-.52-.4-1.08-.73-1.69-.98l-.38-2.65A.488.488 0 0014 2h-4c-.25 0-.46.18-.49.42l-.38 2.65c-.61.25-1.17.59-1.69.98l-2.49-1a.566.566 0 00-.18-.03c-.17 0-.34.09-.43.25l-2 3.46c-.13.22-.07.49.12.64l2.11 1.65c-.04.32-.07.65-.07.98s.03.66.07.98l-2.11 1.65c-.19.15-.24.42-.12.64l2 3.46a.5.5 0 00.61.22l2.49-1c.52.4 1.08.73 1.69.98l.38 2.65c.03.24.24.42.49.42h4c.25 0 .46-.18.49-.42l.38-2.65c.61-.25 1.17-.59 1.69-.98l2.49 1c.06.02.12.03.18.03.17 0 .34-.09.43-.25l2-3.46c.12-.22.07-.49-.12-.64l-2.11-1.65zM12 15.5c-1.93 0-3.5-1.57-3.5-3.5s1.57-3.5 3.5-3.5 3.5 1.57 3.5 3.5-1.57 3.5-3.5 3.5z',
 close:'M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z',
 cc:'M19 4H5a2 2 0 00-2 2v12a2 2 0 002 2h14a2 2 0 002-2V6a2 2 0 00-2-2zm-8 7H9.5v-.5h-2v3h2V13H11v1c0 .55-.45 1-1 1H7c-.55 0-1-.45-1-1v-4c0-.55.45-1 1-1h3c.55 0 1 .45 1 1v1zm7 0h-1.5v-.5h-2v3h2V13H18v1c0 .55-.45 1-1 1h-3c-.55 0-1-.45-1-1v-4c0-.55.45-1 1-1h3c.55 0 1 .45 1 1v1z',
 add:'M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z',
 comment:'M21.99 4c0-1.1-.89-2-1.99-2H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h14l4 4-.01-18z',
 chev:'M7.41 8.59L12 13.17l4.59-4.58L18 10l-6 6-6-6 1.41-1.41z',
 logout:'M17 7l-1.41 1.41L18.17 11H8v2h10.17l-2.58 2.58L17 17l5-5zM4 5h8V3H4c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h8v-2H4V5z',
 live:'M16 8a4 4 0 010 8M8 16a4 4 0 010-8',
};
const ic=(n,s=24)=>`<svg class="ic" width="${s}" height="${s}" viewBox="0 0 24 24" fill="currentColor"><path d="${P[n]}"/></svg>`;
const V=[
 ['Pasta alla gricia: la ricetta senza errori','Cucina di Marta','182K views','3 hours ago','12:41',20,0],
 ['Gran Sasso in inverno: salita in giornata','Passo Lento','48K views','1 day ago','24:05',205,35],
 ['Perché il tuo Raspberry Pi si blocca','Officina Digitale','91K views','2 days ago','18:22',140,0],
 ['In treno attraverso 30 città italiane','Rotaie','1.2M views','5 days ago','31:48',275,70],
 ['Restauro di una Vespa del 1962, parte 3','Garage Bianchi','67K views','6 days ago','42:10',45,0],
 ['La fisica quantistica spiegata ai bambini','Piccoli Scienziati','320K views','1 week ago','9:57',170,0],
 ['Lo spazio tra le stelle: documentario','Cosmo Italia','2.4M views','2 weeks ago','58:03',240,12],
 ['Colazione perfetta in dieci minuti','Cucina di Marta','210K views','2 weeks ago','10:12',350,0],
 ['Come si costruisce un muretto a secco','Mani di Pietra','35K views','3 weeks ago','27:36',95,0],
 ['Le Dolomiti dall’alto, in 4K','Passo Lento','590K views','1 month ago','14:20',190,0],
 ['Chitarra: tre accordi per cento canzoni','Note a Margine','140K views','1 month ago','16:44',310,0],
 ['Orto sul balcone: cosa seminare a marzo','Verde Urbano','76K views','2 months ago','11:09',120,0],
];
const CH=['Cucina di Marta','Passo Lento','Officina Digitale','Rotaie','Garage Bianchi','Piccoli Scienziati','Cosmo Italia','Mani di Pietra'];
const chHue={}; CH.forEach((c,i)=>chHue[c]=[20,205,140,275,45,170,240,95][i]);
const bg=h=>`background:radial-gradient(circle at 72% 28%,hsla(${h+30},85%,62%,.55),transparent 42%),radial-gradient(circle at 20% 90%,hsla(${h-30},70%,45%,.45),transparent 50%),linear-gradient(135deg,hsl(${h},55%,30%),hsl(${h+50},50%,13%))`;
const av=(c,cls='')=>`<div class="av ${cls}" style="background:hsl(${chHue[c]||200},45%,38%)">${c[0]}</div>`;
const th=(v,o={})=>`<div class="th" style="${bg(v[5])}">${o.nodur?'':`<span class="dur">${v[4]}</span>`}${v[6]?`<i class="pg" style="width:${v[6]}%"></i>`:''}</div>`;
const card=(v,o={})=>`<div class="card${o.foc?' foc':''}">${th(v)}<div class="info">${av(v[1])}<div class="tx"><div class="t">${v[0]}</div><div class="m">${v[1]} · ${v[2]} · ${v[3]}</div></div><span class="mo">${ic('more',20)}</span></div></div>`;
const cards=(n,o={},from=0)=>Array.from({length:n},(_,i)=>card(V[(i+from)%V.length],o)).join('');
module.exports={P,ic,V,CH,chHue,bg,av,th,card,cards};
