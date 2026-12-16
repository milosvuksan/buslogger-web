// Run from the checkout with node prototype/build-network.cjs.
// Produce a small, offline route layer from the same assets as the clients.
const fs=require('node:fs');
const maps={};
const publicRoot=fs.existsSync(__dirname+'/../public/network')?'../public':'../web/public';
global.window={};
for(const dir of ['','belgrade/']){
  require(publicRoot+'/network/'+dir+'catalog.js');
  const {stations,lines,version}=window.busNetwork;
  const points=new Map(stations.map(([id,,p])=>[id,p]));
  // Project to metres as in web/public/network/network.js. Snap to 10 m for the small map.
  const xy=([x,y])=>dir?[Math.round((x-20.46)*7905), Math.round((44.81-y)*11119.5)]:
    [Math.round((x-19.84)*7835),Math.round((45.25-y)*11119.5)];
  const routes={};
  for(const [,number,name,,shape,stops] of lines){
    if(dir?!['Banovo brdo → Blok 45','Borča 3 → Blok 45'].includes(name)||!['13','95'].includes(number):
      !['2A','2B','3A','3B','4B','8A'].includes(number))continue;
    const path=shape.map(xy);
    const visits=stops.map(([id,p])=>p||points.get(id)).filter(Boolean).map(xy);
    routes[number]={path:'M'+path.join(' '),visits};
  }
  // Context is actual neighbouring lines, not a street grid or live coverage.
  const nearby=[];
  for(const [,,name,,shape,,,direction,mode] of lines){
    if(dir?(direction!=='0'||!['tram','trolleybus','bus'].includes(mode)):nearby.length>40&&!/(BUKOVAC|PETROVARADIN|BELILO 2|TRANDŽAMENT|VOJINOVO)/.test(name))continue;
    const path=shape.map(xy).filter(([x,y],i,a)=>!i||Math.hypot(x-a[i-1][0],y-a[i-1][1])>1);
    const limit=dir?1050:660;
    let pen=false, trace='';
    for(const [x,y] of path){
      if(Math.abs(x)>limit||Math.abs(y)>limit){pen=false;continue}
      trace+=(pen?' ':'M')+x+','+y;pen=true;
    }
    if(trace)nearby.push(trace);
    if(dir&&nearby.length>=58)break;
  }
  // Keep stable station membership for filtering even when a line lacks geometry.
  const stopIndex=new Map(stations.map(([id],index)=>[id,index]));
  const places=stations.map(([,name,point,,,,code])=>[name,...xy(point),code]);
  const services=[];
  for(const [,number,, ,shape,stops,groups,,mode='bus'] of lines){
    const type={bus:'Bus',tram:'Tram',bg_voz:'BG Voz'}[mode];
    if(!type)continue;
    const ids=stops.map(([id])=>stopIndex.get(id));
    if(ids.includes(undefined))throw Error('Unknown station for '+number);
    const path=shape.map(xy).filter(([x,y],i,a)=>!i||x!==a[i-1][0]||y!==a[i-1][1]);
    services.push({number,type,groups:dir?[]:groups,ids,shape:path.length?'M'+path.join(' '):''});
  }
  maps[dir?'Belgrade':'Novi Sad']={version,context:nearby.join(''),routes,places,services};
}
fs.writeFileSync(__dirname+'/assets/network.js','// Local route snapshot. See ../build-network.cjs and ../README.md for provenance.\nconst network='+JSON.stringify(maps)+';\n');
