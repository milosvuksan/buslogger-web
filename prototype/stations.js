// Coordinates are projected in 10 m units by build-network.cjs.
// Only known guide aliases are interchangeable. Matching arbitrary street
// prefixes would collapse several different stops on the same road.
const guideNames={
  'Bulevar Mihajla Pupina - Dunavski park':'Dunavski park',
  'Bulevar Mihajla Pupina - Pothodnik':'Pothodnik',
  'Uspenska - Pozorišni trg':'Pozorišni trg',
  'Uspenska - Šafarikova':'Šafarikova',
  'Bulevar Kralja Petra I - Sajam':'Sajam',
  'Bulevar Cara Lazara - Urbis':'Urbis',
  'Futoška - Jodna banja':'Jodna banja',
  'Futoška - Bolnica':'Bolnica',
  'Petrovaradin - Okretnica':'Petrovaradin',
  'Novo naselje - Kružni tok':'Novo naselje',
  'Štrand - Okretnica':'Štrand',
  'Hadži Ruvimova - Janka Čmelika':'Janka Čmelika',
  'Železnička stanica (Rumenački put)':'Železnička stanica',
  'Narodnog fronta - Okretnica':'Liman IV',
  'Oblačića Rada - Janka Čmelika':'Detelinara',
  'Janka Čmelika - Oblačića Rada':'Detelinara'
};
const stopText=name=>normalize(name).trim().replace(/\s*[-–—]\s*/g,' - ').replace(/\s+/g,' ');
let aliases;
function guideStop(city,name){
  if(city!==ns||!name)return name;
  aliases??=new Map(Object.entries(guideNames).map(([full,short])=>[stopText(full),short]));
  return aliases.get(stopText(name))||name;
}
function stopKey(city,name){
  return stopText(guideStop(city,name));
}

function serviceNumber(service){
  return service.number==='BG Voz Batajnica–Ovča'?'BG:1':service.number;
}
function matchingServices({city,mode,line}){
  const routes=network[city].services.filter(s=>s.type===mode);
  if(!line)return routes;
  const exact=routes.filter(s=>serviceNumber(s).toUpperCase()===line||s.number.toUpperCase()===line);
  if(exact.length||city===bg)return exact;
  const grouped=routes.filter(s=>s.groups.includes(line));
  if(grouped.length||!/^\d+$/.test(line))return grouped;
  return routes.filter(s=>s.number.match(/^\d+/)?.[0]===line);
}
function stationOptions(scope,fix){
  const {city,line}=scope;
  const services=matchingServices(scope);
  const membership=new Map();
  for(const service of services){
    for(const id of service.ids){
      if(!membership.has(id))membership.set(id,new Set());
      membership.get(id).add(serviceNumber(service));
    }
  }
  const [ox,oy]=fix?(city===ns?[(fix[0]-19.84)*7835,(45.25-fix[1])*11119.5]:
    [(fix[0]-20.46)*7905,(44.81-fix[1])*11119.5]):(city===ns?[30,-50]:[-26,-47]);
  const stations=[...membership].map(([id,numbers])=>{
    const [name,x,y,code]=network[city].places[id];
    const label=name===name.toUpperCase()?name.toLowerCase().replace(/(^| - )\p{L}/gu,c=>c.toUpperCase()):name;
    return {id,name:label,x,y,code,numbers:[...numbers],key:normalize(label+' '+(code||'')),meters:Math.round(10*Math.hypot(ox-x,oy-y))};
  }).sort((a,b)=>a.meters-b.meters);
  return {stations,city,line,mode:scope.mode,origin:[ox,oy],trace:line?services.map(s=>s.shape).join(''):''};
}
const distanceLabel=m=>m>=1000?(m/1000).toFixed(1)+' km':m+' m';
function stationRow(s,selected){
  const routes=s.numbers.slice(0,4).join(', ')+(s.numbers.length>4?' +'+(s.numbers.length-4):'');
  return `<button type="button" data-station="${s.id}" aria-pressed="${s.id===selected}" class="station-choice">
    <span>${h(s.name)}<small>${s.code?'#'+h(s.code)+' / ':''}${h(routes)}</small></span>
    <b>${distanceLabel(s.meters)}</b></button>`;
}
function stopField(label,key,value){
  return `<div class="stop-field" data-key="${key}">
    <div class="stop-input"><label>${label}<textarea name="${key}" rows="1" placeholder="Search or enter a stop" maxlength="120" autocomplete="off">${h(value)}</textarea></label>
      <button type="button" class="outline map-open">${icon('map',17)} Map</button></div>
    <div class="nearby"></div>
  </div>`;
}
function searchStops(pool,text){
  const words=normalize(text).trim().split(/\s+/);
  return text?pool.filter(s=>words.every(w=>s.key.includes(w))):pool;
}
function bindStops(form,record){
  let scope,pool,fix,locating=false,denied=false;
  const deferred=form.elements.from?.closest('details');
  const inputs=[...form.querySelectorAll('.stop-field')].map(box=>{
    const field=box.querySelector('textarea');
    const key=field.name;
    if(record[key+'Id']!=null)field.dataset.sid=record[key+'Id'];
    const nearby=box.querySelector('.nearby');
    let expanded=!field.value && (key==='from'||!form.elements.from);
    let typed=false,more=false;
    function fit(){
      if(!field.clientWidth)return;
      field.style.height='auto';
      field.style.height=(field.scrollHeight+2)+'px';
    }
    field.addEventListener('keydown',event=>{
      if(event.key==='Enter'&&!event.isComposing)event.preventDefault();
    });
    field.closest('details')?.addEventListener('toggle',fit);
    const observer=new ResizeObserver(fit);
    observer.observe(field.parentElement);
    sheet.addEventListener('close',()=>observer.disconnect(),{once:true});
    function select(stop){
      field.value=stop.name;
      field.dataset.sid=stop.id;
      typed=false;
      expanded=false;
      field.dispatchEvent(new CustomEvent('input',{bubbles:true,detail:'station-picked'}));
      draw();
      box.querySelector('.near-toggle').focus({preventScroll:true});
    }
    function draw(){
      fit();
      const selected=field.dataset.sid==null?null:+field.dataset.sid;
      const options=searchStops(pool.stations,typed?field.value:'');
      const mismatch=selected!==null&&!pool.stations.some(s=>s.id===selected);
      const label=typed&&field.value?'Matches':'Nearby';
      const location=locating?'Locating…':fix?'Your location':denied?'Location unavailable. Sample location':'Sample location';
      const status=scope.line?' on '+h(scope.line):'';
      const empty=pool.stations.length?'No matching stops. You can enter the name manually.':'No stops for this line. Check the line or choose All stops on the map.';
      nearby.innerHTML=`<div class="near-head">
        <button type="button" class="near-toggle" aria-expanded="${expanded}">${label}${status} ${icon(expanded?'chevron-up':'chevron-down',15)}</button>
        <button type="button" class="locate" ${locating?'disabled':''}>${icon('locate-fixed',15)} ${fix?'Use sample':'Use my location'}</button>
      </div>${mismatch?'<small class="warning">Check this stop. It is outside the selected line.</small>':''}
      ${expanded?`<small class="location-note" role="status">${location} / ${scope.city}</small>
      <div class="near-list">${options.slice(0,more?5:2).map(s=>stationRow(s,selected)).join('')||`<p>${empty}</p>`}
        ${options.length>2?`<button class="more-near link" type="button" aria-expanded="${more}">${more?'Show fewer stops':'Show '+Math.min(options.length-2,3)+' more'}</button>`:''}</div>`:''}`;
    }
    nearby.onclick=event=>{
      const button=event.target.closest('button');
      if(!button)return;
      if(button.matches('.near-toggle')){
        expanded=!expanded;draw();nearby.querySelector('button').focus({preventScroll:true});
      }else if(button.matches('.more-near')){
        more=!more;draw();nearby.querySelector('.more-near').focus({preventScroll:true});
      }else if(button.matches('.locate')){
        expanded=true;locate();
      }else if(button.dataset.station)select(pool.stations.find(s=>s.id===+button.dataset.station));
    };
    field.addEventListener('input',event=>{
      if(field.value.includes('\n'))field.value=field.value.replace(/\n+/g,' ');
      if(event.detail==='station-picked')return;
      delete field.dataset.sid;
      typed=expanded=event.isTrusted;more=false;
      draw();
    });
    box.querySelector('.map-open').onclick=()=>pickOnMap(pool,scope,fix,field,select);
    return {draw,reset(changedCity){
      if(changedCity){delete field.dataset.sid;typed=false;}
      more=false;expanded=key==='from'||!form.elements.from||!!field.value;
    }};
  });
  function update(){
    if(deferred&&!deferred.open)return;
    pool=stationOptions(scope,fix);
    for(const item of inputs)item.draw();
  }
  deferred?.addEventListener('toggle',update);
  function locate(){
    if(fix){fix=null;update();return}
    locating=true;update();
    function finish(point){
      if(!form.isConnected||!sheet.open)return;
      locating=false;fix=point;denied=!point;update();
    }
    try {
      navigator.geolocation.getCurrentPosition(p=>finish([p.coords.longitude,p.coords.latitude]),()=>finish(null),
        {timeout:8000,maximumAge:0,enableHighAccuracy:true});
    }catch{finish(null)}
  }
  return v=>{
    if(scope)scope.kind=v.kind;
    if(scope&&scope.line===v.line&&scope.city===v.city&&scope.mode===v.mode)return;
    if(scope)for(const item of inputs)item.reset(scope.city!==v.city||scope.mode!==v.mode);
    scope={kind:v.kind,city:v.city,mode:v.mode,line:v.line};
    update();
    if(!form.elements.line)return;
    const catalog=scope.city+'|'+scope.mode;
    if(form.dataset.catalog!==catalog){
      form.dataset.catalog=catalog;
      const numbers=new Set(matchingServices({...scope,line:''}).map(serviceNumber));
      $('#lines').innerHTML=selectOptions([...numbers],'');
    }
  };
}

function pickOnMap(filtered,scope,fix,field,select){
  const dialog=$('#picker');
  const title=field.name==='to'?'Choose exit stop':scope.kind==='Sighting'?'Choose sighting stop':'Choose boarding stop';
  dialog.innerHTML=`<div class="modal-head"><h2 id="picker-title">${title}</h2><button aria-label="Close map" class="cancel-map">${icon('x',22)}</button></div>
    <div class="map-tools">
      <label class="search">${icon('search',17)}<input type="search" aria-label="Search stops" placeholder="Name or code"></label>
      ${scope.line?`<select aria-label="Map stop filter"><option value="line">${h(scope.line)}</option><option value="all">All stops</option></select>`:''}
    </div>
    <div class="picker-content">
      <div class="map-area"><div class="plot"></div>
        <div class="zoom"><button aria-label="Zoom in">${icon('plus')}</button><button aria-label="Zoom out">${icon('minus')}</button><button aria-label="Recenter">${icon('locate-fixed')}</button></div>
      </div>
      <div class="station-list"></div>
    </div>
    <div class="map-footer"><div aria-live="polite"></div><button class="primary use-stop">Use stop</button></div>`;
  const plot=dialog.querySelector('.plot'),area=plot.parentElement;
  const list=dialog.querySelector('.station-list'),search=dialog.querySelector('input');
  const use=dialog.querySelector('.use-stop'),filter=dialog.querySelector('select');
  let pool=filtered,choices=filtered.stations,limit=30,zoom=1;
  let selected=choices.find(s=>s.id===Number(field.dataset.sid))||choices.find(s=>normalize(s.name)===normalize(field.value));
  let center,drag;
  function recenter(s){
    const target=s||choices[0];
    center=target?[target.x,target.y]:pool.origin;
    zoom=1;
  }
  function draw(){
    const w=plot.clientWidth,ht=plot.clientHeight;
    const scale=Math.min(w/265,ht/160)*zoom;
    const [cx,cy]=center;
    const x0=cx-w/(2*scale),y0=cy-ht/(2*scale);
    const pos=(x,y)=>`left:${(x-x0)*scale}px;top:${(y-y0)*scale}px`;
    const visible=choices.filter(s=>Math.abs(s.x-cx)*scale<w/2+10&&Math.abs(s.y-cy)*scale<ht/2+10);
    const used=[],markers=[];
    const candidates=visible.sort((a,b)=>Number(b===selected)-Number(a===selected)||Math.hypot(a.x-cx,a.y-cy)-Math.hypot(b.x-cx,b.y-cy));
    for(const s of candidates){
      if(used.some(point=>Math.hypot(point.x-s.x,point.y-s.y)*scale<36))continue;
      used.push(s);
    }
    // Keep short stop names clear of other pins and the zoom controls.
    const taken=used.map(s=>[(s.x-x0)*scale,(s.y-y0)*scale,14,14]);
    taken.push([27,73,30,74],[(pool.origin[0]-x0)*scale,(pool.origin[1]-y0)*scale,10,10]);
    let labels=0;
    const names=new Set();
    for(const s of used){
      const name=s===selected?s.name:s.name.split(' - ').at(-1);
      const x=(s.x-x0)*scale,y=(s.y-y0)*scale;
      const halfWidth=Math.min(94,9+name.length*3.8);
      const halfHeight=s===selected?Math.ceil(name.length/21)*9+8:10;
      let label='';
      if(s===selected||labels<5&&name.length<=22&&!names.has(name)){
        for(const sign of [1,-1]){
          const cy=y+sign*(19+halfHeight);
          if(x-halfWidth<0||x+halfWidth>w||cy-halfHeight<0||cy+halfHeight>ht)continue;
          if(taken.some(([px,py,rx,ry])=>Math.abs(x-px)<halfWidth+rx&&Math.abs(cy-py)<halfHeight+ry))continue;
          label=`<span class="${sign<0?'above':'below'}">${h(name)}</span>`;
          taken.push([x,cy,halfWidth,halfHeight]);
          names.add(name);labels++;
          break;
        }
      }
      markers.push(`<button class="map-stop" style="${pos(s.x,s.y)}" data-station="${s.id}" aria-pressed="${s===selected}" aria-label="${h(s.name)}${s.code?' #'+h(s.code):''}">${label}</button>`);
    }
    plot.innerHTML=`<svg aria-hidden="true" width="100%" height="100%" viewBox="${x0} ${y0} ${w/scale} ${ht/scale}">
        <path class="context" d="${network[scope.city].context}"/>
        <path class="trace" d="${pool.trace}"/>
        </svg>
        <span class="map-origin" style="${pos(...pool.origin)}"></span>
        ${markers.join('')}
        ${!choices.length?'<span class="map-empty">No matching stops</span>':''}`;
    use.disabled=!selected;
    dialog.querySelector('.map-footer div').innerHTML=selected?`<strong>${h(selected.name)}</strong><small>${distanceLabel(selected.meters)}${selected.code?' / #'+h(selected.code):''}</small>`:'Select a stop on the map or in the list.';
  }
  function drawList(){
    list.innerHTML=`<p>${pool.city} / ${scope.mode} / ${fix?'Your location':'Sample location'}</p>`+
      choices.slice(0,limit).map(s=>stationRow(s,selected?.id)).join('')+
      (choices.length>limit?'<button class="more-stops link">Show more stops</button>':'')+
      (!choices.length?'<p>No stops found. Try a different search or filter.</p>':'');
  }
  function refresh(){
    pool=filter?.value==='all'?stationOptions({...scope,line:''},fix):filtered;
    choices=searchStops(pool.stations,search.value);
    selected=null;limit=30;recenter();drawList();draw();list.scrollTop=0;
  }
  search.oninput=refresh;
  if(filter)filter.onchange=refresh;
  dialog.onclick=event=>{
    const button=event.target.closest('button');
    if(!button)return;
    if(button===use&&selected){dialog.close();select(selected);return}
    if(button.classList.contains('cancel-map')){dialog.close();return}
    if(button.classList.contains('more-stops')){
      limit+=30;drawList();list.querySelectorAll('button')[limit-30]?.focus();return;
    }
    if(button.dataset.station){
      selected=choices.find(s=>s.id===+button.dataset.station);
      if(!list.contains(button)){
        const index=choices.indexOf(selected);
        if(index>=limit){limit=index+1;drawList()}
        list.querySelectorAll('[data-station]')[index]?.scrollIntoView({block:'nearest'});
      }
      center=[selected.x,selected.y];
      for(const option of list.querySelectorAll('[data-station]'))option.setAttribute('aria-pressed',option.dataset.station===button.dataset.station);
      draw();
      if(!list.contains(button))use.focus({preventScroll:true});
    }
  };
  const [plus,minus,home]=area.querySelectorAll('.zoom button');
  plus.onclick=()=>{zoom=Math.min(16,zoom*1.7);draw()};
  minus.onclick=()=>{zoom=Math.max(.05,zoom/1.7);draw()};
  home.onclick=()=>{recenter();draw()};
  plot.onpointerdown=e=>{
    if(e.target.closest('button'))return;
    drag={x:e.clientX,y:e.clientY,center};
    plot.setPointerCapture(e.pointerId);
  };
  plot.onpointermove=e=>{
    if(!drag)return;
    const scale=Math.min(plot.clientWidth/265,plot.clientHeight/160)*zoom;
    center=[drag.center[0]-(e.clientX-drag.x)/scale,drag.center[1]-(e.clientY-drag.y)/scale];
    draw();
  };
  plot.onpointerup=plot.onpointercancel=()=>{drag=null};
  dialog.showModal();recenter(selected);drawList();draw();
  const observer=new ResizeObserver(draw);
  observer.observe(plot);
  dialog.onclose=()=>{observer.disconnect();dialog.replaceChildren();dialog.onclick=null};
}
