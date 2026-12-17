// A single drawing surface between the sea and the HUD. Water adheres to
// the glass, then streaks down. It never moves the camera or covers text.
function bead() {
  const c=document.createElement('canvas');
  c.width=c.height=72;
  const p=c.getContext('2d');
  p.filter='blur(1.35px)';
  p.translate(36,36);
  p.beginPath();p.moveTo(-3,-25);p.bezierCurveTo(19,-28,26,-10,24,4);
  p.bezierCurveTo(22,30,-6,35,-20,18);p.bezierCurveTo(-32,1,-19,-22,-3,-25);
  const g=p.createRadialGradient(0,4,7,0,0,29);
  g.addColorStop(0,'#0513210a');g.addColorStop(.61,'#020c221b');
  g.addColorStop(.87,'#b9e2fa52');g.addColorStop(1,'#00061255');
  p.fillStyle=g;p.fill();
  const edge=p.createLinearGradient(0,-24,0,28);
  edge.addColorStop(0,'#020e1cdc');edge.addColorStop(.56,'#00112420');edge.addColorStop(1,'#bcddf686');
  p.lineWidth=3;p.strokeStyle=edge;p.stroke();
  p.lineCap='round';p.strokeStyle='#edffffb7';p.lineWidth=4;
  p.beginPath();p.arc(2,2,21,.78,1.7);p.stroke();
  p.fillStyle='#f5ffffdd';p.beginPath();p.ellipse(-10,-14,5,3,-.73,0,Math.PI*2);p.fill();
  return c;
}
export function lens(canvas){
  const ctx=canvas.getContext('2d'),drop=bead();
  const {min,max,random}=Math;
  let last=-1,cleared=false;
  function spawn(old=false){
    return {x:random(),y:random(),r:3+random()**3*22,fall:.009+random()**4*.124,
      speed:random()*.43,wait:random()*2.6,life:1.64+random()*4.5,age:old?random()*2:0};
  }
  const beads=Array.from({length:92},()=>spawn(true));
  const mist=Array.from({length:216},()=>[random(),random(),.32+.81*random()]);
  return function rain(t,amount,poster=false,pulse=0){
    if(amount<=0){
      if(!cleared)ctx.clearRect(0,0,canvas.width,canvas.height);
      cleared=true;return;
    }
    if(t-last<1000/30&&!cleared)return;
    const dt=Math.min(.072,(t-last)*.001);last=t;cleared=false;
    const scale=min(1,1536/innerWidth);
    const w=Math.ceil(innerWidth*scale),h=Math.ceil(innerHeight*scale);
    if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}
    ctx.clearRect(0,0,w,h);
    if(poster){
      ctx.strokeStyle='#c0dcea';ctx.lineWidth=.92;
      ctx.globalAlpha=.14;
      ctx.beginPath();
      for(const f of mist){
        const v=f[2],x=(f[0]+1-(t*.0003*v)%1)*w%w,y=((f[1]+t*.0013*v)%1)*h;
        ctx.moveTo(x,y);ctx.lineTo(x+v*6,y-16*v);
      }
      ctx.stroke();
      const flash=Math.exp(-Math.pow(((t*.001)%8.5-1.19)*6,2));
      if(flash>.001){
        const arc=ctx.createRadialGradient(w*.29,h*.26,1,w*.29,h*.26,w*.51);
        arc.addColorStop(0,'#dbf6ff');arc.addColorStop(1,'#acd7ff00');
        ctx.globalAlpha=.21*flash;ctx.fillStyle=arc;ctx.fillRect(0,0,w,h);
      }
    }
    for(let i=0;i<beads.length*amount;i++){
      const b=beads[i];
      b.age+=dt;
      if(b.age>=b.life||b.y>1.1){beads[i]=spawn();continue}
      const dy=b.fall*max(0,min(1,(b.age-b.wait)*4));
      b.y+=dy*dt;b.x-=dy*dt*b.speed;
      const width=b.r*max(.76,h/850),height=width*(1+dy*5.6);
      const edge=min(1,.28+2*Math.abs(b.x-.5));
      ctx.globalAlpha=min(1,b.age*6,(b.life-b.age)*2)*(.42+.27*amount+.23*pulse)*edge;
      ctx.drawImage(drop,b.x*w-width/2,b.y*h-height/2,width,height);
    }
  };
}
