// One template per public artwork / size. Clone the SVG so that the same face
// can appear on a hull, the watch list and both scoreboards at the same time.
const labels=['旧记录默认头像','小狗','小猫','熊猫'];
const index=(id,version)=>version===1&&Number.isInteger(id)&&id>=1&&id<=3?id:0;
let artwork;
export function avatarLabel(id,version=1){return labels[index(id,version)]}

export function avatar(id,size=28,version=1){
  const who=index(id,version),label=labels[who],tiny=size<=16;
  const key=who+'/'+size;
  artwork??=new Map();
  if(artwork.has(key))return artwork.get(key).cloneNode(true);

  const ink='#152a38',cream='#fff5df',caramel='#a75928',peach='#ffab81';
  function node(tag,attrs){
    const el=document.createElementNS('http://www.w3.org/2000/svg',tag);
    for(const [name,value] of Object.entries(attrs))el.setAttribute(name,value);
    return el;
  }
  const root=node('svg',{viewBox:'0 0 64 64',width:size,height:size,role:'img','aria-label':label,
    class:'coopAvatar',focusable:'false',style:'display:block;flex:none;width:'+size+'px;height:'+size+'px;stroke:none;fill:none'});
  const title=node('title',{});title.textContent=label;root.append(title);
  const group=node('g',{'stroke-width':tiny?3.4:2.6,'stroke-linejoin':'round','stroke-linecap':'round'});
  root.append(group);
  const oval=(cx,cy,rx,ry,fill,stroke='none',angle=0)=>group.append(node('ellipse',{cx,cy,rx,ry,fill,stroke,
    transform:'rotate('+angle+' '+cx+' '+cy+')'}));
  const path=(d,fill='none',stroke=ink)=>group.append(node('path',{d,fill,stroke}));
  const sides=[-1,1];
  oval(32,32,30,30,['#355872','#ffbe4c','#7de3d9','#8ecbff'][who],ink);
  if(!tiny)path('M8 40A25 25 0 0 0 56 40Q32 54 8 40','#10273830','none');
  if(!who){
    // Deliberately unlike any participant. Never infer a face from a name.
    group.setAttribute('stroke-width',4);
    oval(32,19,5,5,'none',cream);
    path('M32 24V48M23 29H41M15 36Q19 46 32 49Q45 46 49 36M15 42V36L21 37M49 42V36L43 37','none',cream);
  }else{
    if(who===1){
      for(const s of sides)oval(32+18*s,29,7,15,caramel,ink,-s*15);
      oval(32,35,20,19,cream,ink);
      oval(41,29,8.6,10.4,'#e69143','none',-24);
      oval(32,43,12.3,8.5,'#fffef6');
    }else if(who===2){
      path('M12 25Q11 15 14 9Q16 7 27 17Q32 15 37 17Q48 7 50 9Q53 15 52 25C60 42 47 53 32 53S4 42 12 25Z',cream);
      if(!tiny){
        path('M16 23L16 14L23 19Z M48 23L48 14L41 19Z',peach,'none');
        path('M26 19L27 23M32 18V25M38 19L37 23','none','#de9056');
        path('M17 38L6 36M17 42L8 45M47 38L58 36M47 42L56 45');
      }
    }else{
      for(const s of sides)oval(32+15*s,17,8,8,ink);
      oval(32,35,21,19,'#fffdf6',ink);
      for(const s of sides)oval(32+9*s,32.5,6.4,8.4,ink,'none',s*25);
    }
    for(const s of sides){
      oval(32+8*s,32,who===3?2.2:2.6,who===3?2.6:3,who===3?cream:ink);
      if(!tiny){
        if(who!==3)oval(31+8*s,30.7,.85,.85,'white');
        oval(32+13*s,41,2.7,1.4,who===2?'#ed907c':'#ffb393');
      }
    }
    path('M29 38Q32 36.8 35 38L32 41Z',who===2?peach:ink);
    path('M32 41Q32 46 27 44M32 41Q32 46 37 44');
  }
  group.setAttribute('stroke-width',2.6);
  root.append(node('circle',{cx:32,cy:32,r:30,fill:'none',stroke:'#fffcf1','stroke-width':2.3}));
  artwork.set(key,root);
  return root.cloneNode(true);
}
