var _yt_player={};(function(g){var window=this;
var ob;
g.jb=class{constructor(raw){this.params={};var query=raw.split("?")[1]||"";for(const pair of query.split("&")){const kv=pair.split("=");this.params[kv[0]]=kv[1]}}
set(key,value){this.params[key]=value}
get(key){return this.params[key]}
clone(){return this}
reverseN(){this.params.n=this.params.n.split("").reverse().join("")+"_x"}};
g.q=function(){return{signatureTimestamp:20431,x:1}};
ob=function(a,b="",c=""){a=new g.jb(a,!0);a.set("alr","yes");return a};
})(_yt_player);
