const $ = selector=>document.querySelector(selector);
const sheet=$('#sheet');
const h = text=>String(text??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const icon = (name,size=19)=>`<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name]}</svg>`;
const modeIcon = mode=>icon(mode==='Bus'?'bus-front':mode==='Tram'?'tram-front':'train-front',16);
const selectOptions=(list,selected)=>list.map(x=>`<option ${selected===x?'selected':''}>${h(x)}</option>`).join('');
const link=(action,label,i)=>`<button class="link" data-act="${action}">${label}${i?icon(i,16):''}</button>`;
const badge=r=>`<span class="plate c${routeFor(r)?.id??0}">${h(r.line)||modeIcon(r.mode)}</span>`;
const routeFor=r=>lines.find(l=>l.line===r.line&&l.mode===r.mode&&l.city===r.city);
const journey=(a,b)=>`<span class="journey">${h(a)}${a&&b?icon('arrow-right',18):''}${h(b)}</span>`;
const heading=(label,action='')=>`<div class="heading"><h2>${label}</h2>${action}</div>`;
const clock=t=>Number(t.slice(0,2))*60+Number(t.slice(3,5));
const minutes=r=>r.kind==='Ride'&&r.start&&r.end?Math.max(0,clock(r.end)-clock(r.start)+(r.overnight?1440:0)):0;
const duration=m=>m>=60?`${Math.floor(m/60)}h ${m%60}m`:m+' min';
const dayLabel=d=>d===today?'Today':d==='2026-12-15'?'Yesterday':new Date(d+'T12:00').toLocaleDateString('en-GB',{day:'numeric',month:'short',...(d.slice(0,4)!=='2026'?{year:'numeric'}:{})});
const current=()=>records.filter(r=>city==='All cities'||r.city===city).sort((a,b)=>(b.date+b.start).localeCompare(a.date+a.start));
const periodRows=(rows,p)=>rows.filter(r=>r.date>=({'Last 7 days':'2026-12-10','This week':'2026-12-14','This month':'2026-12-01','This year':'2026-01-01'}[p]||''));
const citySelect=(id,val,all=true)=>`<label class="city">${icon('map-pin',17)}<select aria-label="City" id="${id}">${selectOptions(all?['All cities',ns,bg]:[ns,bg],val)}</select>${icon('chevron-down',16)}</label>`;
const segment=(choices,active,action)=>`<div class="segment">${choices.map(c=>`<button type="button" aria-pressed="${c===active}" data-act="${action}:${c}">${c}</button>`).join('')}</div>`;
let records=examples(), tab='Overview', city='All cities', routeCity=ns, period='All time', detail='Recommended';
let nextId=Math.max(0,...records.map(r=>r.id))+1;
let query='', group='Entries', kind='All', metric='Rides', ranking='Lines', timer;
let vehicleFilter=null;
const tabs={Overview:'layout-grid',Logbook:'book-open',Routes:'route',Stats:'chart-no-axes-column',Community:'users-round'};
const navButton=t=>`<button data-act="nav:${t}" ${tab===t?'aria-current="page"':''}>${icon(tabs[t])}${t}</button>`;
const add=`<button class="primary add" data-act="add" aria-label="Log entry">${icon('plus',21)}<span>Log entry</span></button>`;
function themeButton(){
  const dark=document.documentElement.dataset.theme==='dark';
  const label=dark?'Switch to light mode':'Switch to dark mode';
  return `<button class="theme" data-act="theme" title="${label}" aria-label="${label}">${icon(dark?'sun':'moon',21)}</button>`;
}
function render(){
  $('#header').innerHTML=`<div class="wrap bar">
    <button class="brand" data-act="nav:Overview" aria-label="BusLogger overview"><span>Bus<b>Logger</b></span></button>
    <nav aria-label="Desktop">${Object.keys(tabs).map(navButton).join('')}</nav>
    <div class="tools">
      <a class="phone" href="mobile.html" target="_blank" rel="noopener" title="Open fresh mobile preview" aria-label="Open fresh mobile preview in a new tab">${icon('smartphone',21)}</a>
      ${themeButton()}
      <button data-act="settings" aria-label="Settings" title="Settings">${icon('settings',21)}</button>
      <button class="avatar" aria-label="Profile and settings" data-act="settings">MK</button>
    </div></div>`;
  $('#dock').innerHTML=navButton('Overview')+navButton('Logbook')+add+navButton('Routes')+navButton('Stats');
  const selector=vehicleFilter?link('back-stats',icon('arrow-left',16)+' Stats'):tab==='Routes'?citySelect('routes-city',routeCity,false):tab==='Community'?'':citySelect('filter',city);
  $('#content').innerHTML=`<div class="wrap">
    <div class="title"><div><h1>${tab}</h1>${tab==='Overview'?'<p>Wednesday, 16 December 2026</p>':''}</div>
    <div class="tools">${selector}${add}</div></div>
    ${({Overview:overview,Logbook:logbook,Routes:routes,Stats:stats,Community:community}[tab])()}
    <footer class="foot">Design preview with sample data <button class="link" data-act="reset">Reset preview</button></footer>
    </div>`;
}
function routePanel(route,ride){
  const catalog=network[route.city],data=catalog.routes[route.line];
  const action=`data-act="exit-list:${ride.id}" aria-label="Choose exit stop for ${h(route.line)}"`;
  if(!data){
    // BG Voz has stop order but no verified shape.
    return `<button class="stop-strip" ${action}>${route.stops.map(stop=>`<span>${h(stop)}</span>`).join('')}</button>`;
  }
  const {path,visits}=data;
  const extent=axis=>{
    const values=visits.map(point=>point[axis]);
    return [Math.min(...values),Math.max(...values)];
  };
  const [left,right]=extent(0),[top,bottom]=extent(1);
  const scale=Math.min(480/(right-left),186/(bottom-top));
  const cx=(right+left)/2,cy=(top+bottom)/2;
  const position=([x,y])=>[300+(x-cx)*scale,130+(y-cy)*scale];
  const points=visits.map(position);
  const stops=points.map(([x,y],i)=>{
    const end=i===0||i===points.length-1;
    return `<circle cx="${x}" cy="${y}" r="${end?8:3.6}" class="${end?'terminal':'station'}"/>`;
  }).join('');
  function label([x,y],name){
    const east=x>300;
    const dy=y>130?14:-4;
    const offset=name==='Novo naselje'?32:dy;
    return `<text x="${x+(east?-16:16)}" y="${y+offset}" text-anchor="${east?'end':'start'}">${h(name)}</text>`;
  }
  const center=route.line==='3A'||route.line==='3B'?'<text x="294" y="148" text-anchor="middle">Centar</text>':'';
  return `<button class="route-map" data-line="${h(route.line)}" ${action}>
    <svg viewBox="0 0 600 260" aria-hidden="true">
      <g transform="translate(300 130) scale(${scale}) translate(${-cx} ${-cy})">
        <path class="context" d="${catalog.context}"/>
        <path class="casing" d="${path}"/>
        <path class="trace" d="${path}"/>
      </g>
      ${stops}${label(points[0],route.from)}${label(points.at(-1),route.to)}${center}
    </svg>
    <span>${icon('map-pin',15)} Choose exit ${icon('chevron-right',14)}</span>
  </button>`;
}
function feature(open){
  const r=open[0],route=r&&routeFor(r);
  const panel=route?routePanel(route,r):'';
  return `<section class="feature${panel?' has-route':''}">
    <div class="ride-info">${r?`
      <div class="status"><span>${icon('radio',17)} Ride in progress</span>${r.date===today&&r.start<=now?duration(clock(now)-clock(r.start)):dayLabel(r.date)}</div>
      <h2>${badge(r)}${journey(r.from||route?.from||r.city,direction(r)===r.from?'':direction(r))}</h2>
      <div class="facts"><span>${modeIcon(r.mode)} ${r.bus?'#'+h(r.bus):r.mode}</span><span>${icon('map-pin',16)} ${r.city}</span><span>${icon('clock-3',16)} Boarded ${r.start}</span></div>
      <div class="actions"><button class="dark" data-act="close:${r.id}">${icon('circle-stop')}Close log</button>
        <button data-act="edit:${r.id}">${icon('pencil',16)}Edit</button></div>`:`
      <div class="status">${icon('book-open')} Your logbook</div>
      <h2>${current().length?'Ready for the next ride?':'Start your logbook'}</h2>
      <p>Save a ride or a vehicle you spotted.</p>
      <button class="dark" data-act="add">${icon('plus')}Log entry</button>`}
    </div>${panel}</section>${open.slice(1).map(openRow).join('')}`;
}
function openRow(r){
  return `<div class="panel compact">
    <button class="open-entry" data-act="edit:${r.id}">${badge(r)}
      <span><strong>${h(r.from||r.city)}</strong><small>${r.bus?'#'+h(r.bus)+' / ':''}${dayLabel(r.date)} at ${r.start}</small></span>
      <span class="edit-label">${icon('pencil',15)} Edit</span>
    </button>${link('close:'+r.id,'Close log')}</div>`;
}
function row(r,showDate=true){
  const time=r.start+(r.kind==='Ride'&&r.end?(r.start?' – ':'Exited ')+r.end+(r.overnight?' (+1)':''):'');
  const title=r.kind==='Sighting'?(r.model||r.from||'Vehicle sighting'):r.from||r.to?'':routeFor(r)?.to?'To '+routeFor(r).to:r.model||r.mode;
  return `<button class="entry" data-act="edit:${r.id}">
    ${badge(r)}<span class="details"><strong>${title?h(title):journey(r.from,r.to)}</strong>
    <small>${r.kind==='Sighting'?icon('eye',16)+' Sighting':modeIcon(r.mode)} ${r.bus?'#'+h(r.bus):r.mode}<i></i>${r.city}${showDate?'<i></i>'+dayLabel(r.date):''}</small></span>
    <span class="when"><span class="start">${r.start||(r.kind==='Ride'?r.end:'')}</span><span class="interval">${time||'—'}</span><small>${minutes(r)?duration(minutes(r)):r.kind==='Sighting'?'Sighting':'Ride'}</small></span>${icon('chevron-right',17)}
  </button>`;
}
function summary(rows){
  const week=periodRows(rows,'Last 7 days').filter(r=>r.kind==='Ride');
  const days=['Thu','Fri','Sat','Sun','Mon','Tue','Wed'].map((day,i)=>({day,n:week.filter(r=>+r.date.slice(-2)===10+i).length}));
  const peak=Math.max(1,...days.map(d=>d.n));
  return `<section class="panel summary">${heading('Last 7 days',link('weekly','Stats','chevron-right'))}
    <div class="totals"><div><strong>${week.length}</strong>Rides</div><div><strong>${duration(week.reduce((n,r)=>n+minutes(r),0))}</strong>On board</div></div>
    <div class="chart">${days.map(({day,n})=>`<div title="${day}, ${n} rides"><span>${n}</span><b style="height:${n/peak*68+2}px"></b>${day}</div>`).join('')}</div>
    </section>`;
}
function topRows(rows,limit=3){
  const groups=new Map();
  for(const r of rows.filter(r=>r.kind==='Ride')){
    const vehicle=tab==='Stats'&&ranking==='Vehicles', key=vehicle?r.bus:r.line;
    if(!key)continue;
    const id=vehicle?vehicleKey(r):lineKey(r);
    if(!groups.has(id))groups.set(id,{r,key,vehicle,n:0,m:0,timed:0});
    const g=groups.get(id);g.n++;g.m+=minutes(r);if(minutes(r))g.timed++;
  }
  const byTime=tab==='Stats'&&metric==='Time';
  const list=Array.from(groups.values()).filter(g=>!byTime||g.m).sort((a,b)=>byTime?b.m-a.m:b.n-a.n).slice(0,limit);
  return list.map(({r,key,vehicle,n,m,timed})=>{
    const contents=`${vehicle?modeIcon(r.mode):badge(r)}<span class="rank-name"><strong>${vehicle?'#'+h(key):h(routeFor(r)?.to||r.city)}</strong>${tab==='Stats'?`<small>${r.city} / ${r.mode}</small>`:''}</span>
      <span class="rank-value">${byTime?duration(m):n+(n===1?' ride':' rides')}${tab==='Stats'?`<small>${timed} of ${n} timed</small>`:''}</span>`;
    return vehicle?`<button class="rank" data-act="history:${r.id}" title="View vehicle history">${contents}${icon('chevron-right',16)}</button>`:`<div class="rank">${contents}</div>`;
  }).join('')||'<p class="empty">No ranked rides in this period.</p>';
}
function overview(){
  const rows=current(), done=rows.filter(r=>!r.open);
  const commutes=commuteOptions(done);
  return `${feature(rows.filter(r=>r.open))}
    ${commutes.length?`<div class="repeat-bar">
      <button class="repeat" data-act="commutes">${icon('rotate-ccw',17)} Repeat commute
        <span>${commutes.slice(0,3).map(g=>badge(g.r)).join('')}</span>${icon('chevron-right',17)}</button>
      ${commutes.slice(0,2).map(({r})=>`<button class="repeat-direct" data-act="repeat:${r.id}">
        ${badge(r)}${journey(guideStop(r.city,r.from),direction(r))}</button>`).join('')}
    </div>`:''}
    <div class="columns"><section class="panel recent">
      ${heading('Recent entries',link('nav:Logbook','View all','chevron-right'))}
      ${done.slice(0,6).map(r=>row(r)).join('')||'<p class="empty">Your saved entries will appear here.</p>'}
    </section><aside>${summary(rows)}<section class="panel">${heading('Top lines')}${topRows(rows)}</section></aside></div>`;
}

function commuteOptions(rows){
  return frequencies(rows.filter(r=>r.kind==='Ride'&&!r.open&&r.line&&r.from),
    r=>JSON.stringify([lineKey(r),stopKey(r.city,r.from),stopKey(r.city,direction(r))]));
}
function direction(r){
  return r.toward||routeFor(r)?.to||r.to||'';
}
function commutes(){
  const choices=commuteOptions(current()).map(({r,n})=>`<button class="option commute" data-act="repeat:${r.id}">
    ${badge(r)}<span><strong>${journey(guideStop(r.city,r.from),direction(r))}</strong>
    <small>${r.city} · ${r.mode} · ${n} ${n===1?'ride':'rides'}</small></span>${icon('chevron-right',18)}</button>`).join('');
  modal('Repeat commute',`<p class="hint">Choose a previous boarding stop and direction. You can adjust the new ride before starting.</p>${choices}`);
}

// The editor stays mounted. Only an explicit choice commits either ride.
function askTransfer(active,next,save){
  const dialog=$('#transfer');
  dialog.innerHTML=`<div class="modal-head"><h2 id="transfer-title">Transfer to a new ride?</h2>
    <button aria-label="Back to entry" autofocus>${icon('x',22)}</button></div>
    <div class="modal-body">
      ${active.length>1?`<label>Transfer from<select>${active.map(r=>`<option>${h([r.line||r.mode,r.bus&&'#'+r.bus,r.city,r.start].filter(Boolean).join(' · '))}</option>`).join('')}</select></label>`:''}
      <div class="transfer-info" aria-live="polite"></div>
      <button class="primary" id="transfer-confirm">${icon('arrow-right',18)} Transfer</button>
      <button class="outline" id="parallel">Keep ${active.length===1?'both':'all'} open</button>
      <button class="link" id="transfer-back">Back to entry</button>
    </div>`;
  const select=dialog.querySelector('select'),confirm=$('#transfer-confirm');
  function update(){
    const old=active[select?.selectedIndex??0];
    const valid=old.date===next.date&&old.start<=next.start;
    const message=valid?`Transfer ends this ride at <strong>${next.start}</strong>, when your new ride starts.${old.start===next.start?' Both start in the same minute, so the first ride will have no recorded duration.':''}${active.length>1?' Other rides stay open.':''}`:
      'The new ride starts before the selected ride. Adjust the boarding time or leave the existing rides open.';
    dialog.querySelector('.transfer-info').innerHTML=`${[old,next].map((ride,i)=>`<div>${badge(ride)}
      <span><strong>${h(ride.from||ride.mode)}</strong><small>${i?'New ride':'In progress'} · ${ride.start} · ${ride.city}${ride.bus?' · #'+h(ride.bus):''}</small></span></div>`).join('')}<p>${message}</p>`;
    confirm.disabled=!valid;
    confirm.onclick=()=>{if(valid){dialog.close();save(old)}};
  }
  if(select)select.onchange=update;
  dialog.querySelector('.modal-head button').onclick=$('#transfer-back').onclick=()=>dialog.close();
  $('#parallel').onclick=()=>{dialog.close();save()};
  update();
  dialog.showModal();
}

// Match stationSearchText in web/app/lib/transit.ts for Serbian searches.
const cyrillic='абвгдђежзијклљмнњопрстћуфхцчџш';
const latin='a b v g d dj e z z i j k l lj m n nj o p r s t c u f h c c dz s'.split(' ');
const normalize=s=>[...s.toLowerCase()].map(c=>latin[cyrillic.indexOf(c)]??c).join('')
  .normalize('NFD').replace(/[\u0300-\u036f]/g,'').replaceAll('đ','dj');
function searchBox(label){
  return `<label class="search">${icon('search')}<input id="search" type="search" placeholder="${label}" aria-label="${label}" value="${h(query)}"></label>`;
}
function journalResults(){
  const term=normalize(query.trim().replace(/^#/,''));
  const rows=current().filter(r=>(!vehicleFilter||vehicleKey(r)===vehicleFilter.key)&&(kind==='All'||r.kind+'s'===kind)&&
    normalize([r.line,r.bus,r.model,r.from,r.to,r.mode,r.date,r.city].join(' ')).includes(term));
  if(!rows.length){
    if(vehicleFilter&&!query&&kind==='All')return '<div class="panel empty">No entries left for this vehicle.</div>';
    if(query||kind!=='All')return `<div class="panel empty">No matching entries. ${link('clear','Clear filters')}</div>`;
    return `<div class="panel empty">No entries${city==='All cities'?'':' in '+city} yet. ${link('add','Log entry')}${city!=='All cities'?link('clear','Show all cities'):''}</div>`;
  }
  const active=rows.filter(r=>r.open).map(openRow).join('');
  const byBus=group==='By vehicle', groups=new Map();
  for(const r of rows){
    if(r.open)continue;
    const id=byBus?(r.bus?`#${r.bus} / ${r.mode} / ${r.city}`:'Unnumbered '+r.mode+' / '+r.city):dayLabel(r.date);
    if(!groups.has(id))groups.set(id,[]);
    groups.get(id).push(r);
  }
  return active+[...groups].map(([key,list])=>`<section class="panel">${heading(h(key),`<small>${list.length} ${list.length===1?'entry':'entries'}</small>`)}${list.map(r=>row(r,byBus)).join('')}</section>`).join('');
}
function logbook(){
  const history=vehicleFilter?`<div class="vehicle-history">${modeIcon(vehicleFilter.mode)}
    <div><strong>#${h(vehicleFilter.bus)}</strong><small>${vehicleFilter.city} · ${vehicleFilter.mode} · All time</small></div>
    ${link('nav:Logbook','All entries','x')}</div>`:'';
  return `${history}<div class="toolbar">${searchBox('Search lines, vehicles or stops')}${vehicleFilter?'':segment(['Entries','By vehicle'],group,'group')}
    <select id="kind" aria-label="Entry type">${selectOptions(['All','Rides','Sightings'],kind)}</select></div>
    <div class="stack" id="results">${journalResults()}</div>`;
}
function routeList(){
  const term=normalize(query.trim());
  return lines.filter(r=>r.city===routeCity).map(r=>{
    const matches=r.stops.filter(s=>matchesStop(r,s));
    if(!matches.length&&!normalize(r.line+' '+r.mode).includes(term))return '';
    return `<button data-act="route:${r.id}">${badge(r)}<span class="details"><strong>${journey(r.from,r.to)}</strong>
      <small>${modeIcon(r.mode)} ${r.mode} ${matches.length?`<mark>${h(matches.join(' · '))}</mark>`:''}</small></span>${icon('chevron-right',18)}</button>`;
  }).join('')||
    `<div class="empty">No sample routes match. ${link('clear','Clear search')}</div>`;
}
function routes(){
  return `<div class="toolbar">${searchBox('Search lines, destinations or stops')}<p>Selected stops from the offline guide</p></div>
    <section class="panel route-list" id="results">${routeList()}</section>`;
}
function matchesStop(route,name){
  const term=stopText(query);
  if(!term)return false;
  return stopText(name).includes(term)||route.city===ns&&Object.entries(guideNames)
    .some(([full,short])=>name===short&&stopText(full).includes(term));
}
function boardingIndex(route,name){
  if(!name)return -1;
  return route.stops.findIndex(stop=>stopKey(route.city,stop)===stopKey(route.city,name));
}
function showRoute(r,ride){
  const boarded=ride?boardingIndex(r,ride.from):-1;
  const action=ride?'alight:'+ride.id:'board:'+r.id;
  const label=ride?'Exit here':'Board here';
  const stops=r.stops.map((s,i)=>i<=boarded?'':`<button class="stop" data-act="${action}:${i}"><strong>${!ride&&matchesStop(r,s)?`<mark>${h(s)}</mark>`:h(s)}</strong><span>${label} ${icon(ride?'chevron-right':'plus',16)}</span></button>`).join('');
  modal('Line '+r.line,`<div class="line-head">${badge(r)}<div><h3>${journey(r.from,r.to)}</h3><small>${r.city} / ${r.mode}</small></div></div>
    <p>${ride?'Choose an exit stop, then confirm the time.':'Choose a boarding stop to start an entry.'}</p>
    <div class="rail">${stops}</div>${ride?link('close:'+ride.id,'Enter another stop'):''}`);
  sheet.querySelector('.stop mark')?.closest('button').scrollIntoView({block:'nearest'});
}
function community(){
  return `<div class="columns"><section class="panel">
    ${heading('Public sightings')}
    ${[[0,'Solaris Urbino 12','Mina','08:14'],[6,'CAF Urbos 3','Luka','07:50'],[2,'BMC Procity','Ana','07:26']].map(([id,model,name,time])=>`<div class="rank">${badge(lines[id])}<div><strong>${model}</strong><small>${name} / ${lines[id].city}</small></div> <span>${time}</span></div>`).join('')}
    </section><aside><section class="panel">${heading('City guides')}
    ${[ns,bg].map(c=>`<button class="option" data-act="guide:${c}">${icon('map-pinned')}${c}${icon('chevron-right')}</button>`).join('')}</section>
    <section class="panel notes">${heading('Your privacy',icon('lock-keyhole'))}<p>Your logbook is private. All public sightings shown here are fictional.</p></section></aside></div>`;
}
function modal(title,content,actions='',leading=''){
  sheet.innerHTML=`<div class="modal-head"><h2 id="sheet-title">${h(title)}</h2><button aria-label="Dismiss" data-act="dismiss">${icon('x',22)}</button></div>
    <div class="modal-body">${content}</div>${actions?`<div class="modal-actions">${leading}<button data-act="dismiss">Cancel</button>${actions}</div>`:''}`;
  if(!sheet.open)sheet.showModal();
  else (sheet.querySelector('[autofocus]')||sheet.querySelector('button')).focus();
}
function settings(){
  modal('Settings',`<div class="profile"><span class="avatar">MK</span><div><strong>Mila K.</strong><small>Private sample logbook</small></div></div>
    <h3>Log details</h3>
    <p>Choose which fields appear first.</p>
    ${['Minimum','Recommended','Detailed'].map((x,i)=>`<button class="choice" data-act="detail:${x}" aria-pressed="${detail===x}"><span>${x}<small>${['Line, make or model, and size','Adds the garage number and boarding stop','Expands times and exit stop'][i]}</small></span>${detail===x?icon('circle-check'):''}</button>`).join('')}
    <button class="option" data-act="nav:Community">${icon('users-round')} Community ${icon('chevron-right')}</button>
    <button class="option" data-act="reset">${icon('rotate-ccw')} Reset preview</button>
    <p class="hint">The sample clock is set to 16 December 2026 at 08:36. Only the theme is remembered after reload. Nearby stops use a sample location unless you choose Use my location. Your position stays in the open form.</p>`);
}
function focusEntry(id){
  const entry=$('[data-act="edit:'+id+'"]');
  const target=entry||$('#results button')||$('#search')||$('#content');
  target.focus({preventScroll:true});
  if(target!==$('#content'))target.scrollIntoView({block:'nearest'});
}
function flash(message,undo){
  const toast=$('#toast');
  clearTimeout(timer);
  toast.textContent=message;
  const expire=()=>{clearTimeout(timer);timer=setTimeout(()=>toast.replaceChildren(),undo?12000:2800)};
  if(undo){
    const button=document.createElement('button');
    button.textContent='Undo';
    button.onclick=undo;
    for(const event of ['focusin','pointerenter'])button.addEventListener(event,()=>clearTimeout(timer));
    for(const event of ['focusout','pointerleave'])button.addEventListener(event,()=>{
      if(button.isConnected&&!button.matches(':focus, :hover'))expire();
    });
    toast.append(button);
  }
  expire();
}
function confirmRemoval(r){
  // Leave the editor mounted. Cancel and Escape return to the unsaved draft.
  const prompt=$('#remove'),submit=$('#confirm-remove');
  const action='Delete '+r.kind.toLowerCase();
  const identity=[r.bus&&'#'+r.bus,r.from||r.model||r.mode].filter(Boolean).join(' / ');
  const date=new Date(r.date+'T12:00').toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'});
  $('#remove-title').textContent=action+'?';
  $('#remove-summary').innerHTML=`<span class="remove-summary">${badge(r)}
    <span><strong>${h(identity)}</strong><small>${h(r.city)}, ${date}${r.start?' at '+r.start:''}</small></span>
  </span>Only this entry will be removed.`;
  submit.textContent=action;
  submit.onclick=()=>{
    const index=records.indexOf(r);
    if(index<0)return;
    const keyboard=submit.matches(':focus-visible');
    const ids=[...document.querySelectorAll('main [data-act^="edit:"]')].map(el=>Number(el.dataset.act.split(':')[1]));
    const position=ids.indexOf(r.id),neighbor=ids[position+1]??ids[position-1];
    records.splice(index,1);
    prompt.close();
    sheet.close();
    render();
    flash(r.kind+' deleted',()=>{
      records.splice(index,0,r);
      render();
      focusEntry(r.id);
      flash(r.kind+' restored');
    });
    if(keyboard)$('#toast button').focus();
    else focusEntry(neighbor);
  };
  prompt.showModal();
}
const checked=value=>value?'checked':'';
const entryFields=(r)=>`<datalist id="lines"></datalist>
  <label id="overnight" hidden><input name="overnight" type="checkbox" ${checked(r.overnight)}> Exit next day</label>
  <p id="error" role="alert"></p>`;
const input=(label,key,value,extra='')=>`<label>${label}<input name="${key}" value="${h(value)}" ${extra}></label>`;
const submit=text=>`<button class="primary" form="editor" type="submit">${icon('check',18)}${text}</button>`;
function closeLog(r,exitStop=''){
  const route=routeFor(r),suggestions=route?route.stops.slice(boardingIndex(route,r.from)+1):[];
  const simulate=r.date===today&&r.start>=now;
  const exit=(clock(r.start)+15)%1440;
  const proposed=simulate?[Math.floor(exit/60),exit%60].map(n=>String(n).padStart(2,'0')).join(':'):now;
  modal('Close log',`<form id="editor">
    <div class="line-head">${badge(r)}<div><h3>${h(r.from||r.city)}</h3><small>Boarded at ${r.start} ${r.date===today?'today':dayLabel(r.date)}</small></div></div>
    ${input('Exit time','end',proposed,'type="time" required')}
    ${simulate?'<p class="helper">This preview suggests an exit 15 minutes after boarding.</p>':''}
    ${stopField('Exit stop (optional)','to',exitStop)}
    <div class="suggestions">${suggestions.map(s=>`<button type="button" aria-pressed="${s===exitStop}" data-act="exit:${h(s)}">${h(s)}</button>`).join('')}</div>
    ${entryFields(r)}<div class="duration"></div>
  </form>`,submit('Save exit'));
  bindEditor(r,true);
}
function editor(existing,prefill){
  const r=existing||{line:'',date:today,start:now,open:true,city:tab==='Routes'?routeCity:city===bg?bg:ns,mode:'Bus',kind:tab==='Logbook'&&kind==='Sightings'?'Sighting':'Ride',...prefill};
  const minimum=detail==='Minimum';
  const deferNumber=minimum&&!r.bus;
  const deferStop=minimum&&!r.from;
  const boarding=stopField('<span id="from-label">Boarding stop</span>','from',r.from);
  const remove=existing?`<button class="remove-entry" aria-label="Delete ${r.kind.toLowerCase()}" data-act="remove:${r.id}">${icon('trash-2',17)}Delete</button>`:'';
  modal(existing?'Edit '+r.kind.toLowerCase():prefill?.toward?'Repeat commute':'Log entry',`<form id="editor">
    <div class="radios">${['Ride','Sighting'].map(k=>`<label><input type="radio" name="kind" value="${k}" ${checked(k===r.kind)}>${icon(k==='Ride'?'bus-front':'eye',17)} ${k}</label>`).join('')}</div>
    <label id="keep"><input name="open" type="checkbox" ${checked(r.open)}>Keep log open <span>End ride later</span></label>
    <p id="kind-note" class="helper" hidden></p>
    <div class="pair">
      <label>City<select name="city">${selectOptions([ns,bg],r.city)}</select></label>
      <label>Mode<select name="mode">${selectOptions([r.mode],r.mode)}</select></label>
    </div>
    <div class="pair identity">
      ${input('<span id="line-label">Line</span>','line',r.line,'placeholder="e.g. 3A" list="lines" maxlength="48" autofocus')}
      <label ${deferNumber?'hidden':''}><span id="bus-label">Garage number</span><input name="bus" value="${h(r.bus)}" placeholder="e.g. 1124" maxlength="16"></label>
      ${deferNumber?'<button type="button" class="link" id="add-number">Add garage number</button>':''}
    </div>
    <p class="helper" id="identity-help"></p>
    <div class="pair">
      ${input('Make or model','model',r.model,'placeholder="Optional" maxlength="60"')}
      <label>Bus size<select name="size">${selectOptions(['Unknown','Single','Double'],r.size||'Unknown')}</select></label>
    </div>
    ${deferStop?'':boarding}
    ${r.toward?input('Direction','toward',r.toward,'maxlength="120"'):''}
    <details id="timing" ${detail==='Detailed'||existing?'open':''}>
      <summary>Time and stops <span id="time-info"></span>${icon('chevron-down',16)}</summary>
      ${deferStop?boarding:''}
      ${input('Date','date',r.date,'type="date" max="'+today+'" required')}
      <div class="pair">
        ${input('<span id="start-label">Boarded</span>','start',r.start,'type="time"')}
        ${input('Exited','end',r.end,'type="time"')}
      </div>
      ${stopField('Exit stop','to',r.to)}
    </details>
    ${entryFields(r)}
  </form>`,submit(existing?'Save changes':'Save entry'),remove);
  if(deferNumber)$('#add-number').onclick=()=>{
    const field=$('#editor').elements.bus;
    field.parentElement.hidden=false;
    $('#add-number').remove();
    field.focus();
  };
  bindEditor(r,false);
}

function bindEditor(r,closing){
  const form=$('#editor'), f=form.elements;
  const read=key=>f.namedItem(key)?.value.trim()??r[key]??'';
  const original=r.id;
  const refreshStops=bindStops(form,r);
  function values(){
    const ride=read('kind')==='Ride';
    const v={...r,kind:read('kind'),city:read('city'),mode:read('mode'),line:read('line').toUpperCase(),bus:read('bus'),model:read('model'),size:read('size'),
      date:read('date'),start:read('start'),end:read('end'),from:read('from'),to:read('to'),toward:read('toward')};
    for(const key of ['from','to']){
      const field=f.namedItem(key);
      if(field)v[key+'Id']=field.dataset.sid==null?null:Number(field.dataset.sid);
    }
    v.eligible=!closing&&ride&&v.date===today&&!!v.start&&!v.end&&!v.to;
    v.open=v.eligible&&f.open.checked;
    // A sighting can be reclassified without losing the previously recorded ride.
    const reversed=!!(v.start&&v.end&&v.end<v.start);
    v.earlier=ride&&reversed;
    v.overnight=reversed&&f.overnight.checked;
    return v;
  }
  let lastCity=r.city,lastMode=r.mode;
  function refresh(event){
    $('#error').textContent='';
    const invalid=form.querySelector('[aria-invalid]');
    if(invalid){
      invalid.removeAttribute('aria-invalid');
      invalid.removeAttribute('aria-describedby');
    }
    if(closing&&event?.target===f.to){
      for(const button of form.querySelectorAll('.suggestions button'))button.setAttribute('aria-pressed',button.textContent===f.to.value);
    }
    if(!closing){
      const changedCity=event?.target===f.city;
      const changing=changedCity||event?.target===f.mode;
      if(changing&&[f.line,f.bus,f.model,f.from,f.to].some(el=>el.value)
        &&!confirm('Changing the network clears the line, vehicle and stops. Continue?')){
        f.city.value=lastCity;f.mode.value=lastMode;
        return;
      }
      if(!event||changedCity){
        f.mode.innerHTML=selectOptions(f.city.value===ns?['Bus']:['Bus','Tram','BG Voz'],changedCity?'Bus':r.mode);
      }
      if(changing){
        lastCity=f.city.value;lastMode=f.mode.value;
        for(const field of [f.line,f.bus,f.model,f.from,f.to])field.value='';
        f.namedItem('size').value='Unknown';
      }
      if(f.toward&&(changing||event?.target===f.line))f.toward.value='';
    }
    const v=values(), ride=v.kind==='Ride',train=v.mode==='BG Voz';
    if(!closing){
      f.mode.disabled=v.city===ns;
      $('#line-label').textContent=train?'Corridor':'Line';
      f.line.maxLength=train?48:12;
      f.line.placeholder=train?'e.g. BG:1':v.city===ns?'e.g. 3A':'e.g. 95';
      $('#bus-label').textContent=train?'Train marking':'Garage number';
      if($('#add-number'))$('#add-number').textContent=train?'Add train marking':'Add garage number';
      $('#identity-help').textContent=train?'Enter a corridor or train marking.':'A line or garage number is enough.';
      $('#from-label').textContent=ride?'Boarding stop':'Spotted at';
      $('#start-label').textContent=ride?'Boarded':'Time';
      f.end.parentElement.hidden=!ride;
      f.to.closest('.stop-field').hidden=!ride;
      f.namedItem('size').parentElement.hidden=v.mode!=='Bus';
      $('#keep').hidden=!v.eligible;
      if(f.toward)f.toward.parentElement.hidden=!ride;
      const note=original&&r.open?'Saving as a sighting will close this ride.':
        v.end||v.to?'Exit details are kept if you switch back to Ride.':
        !original&&records.some(item=>item.open)?'This sighting will leave your active ride open.':'';
      $('#kind-note').hidden=ride||!note;
      $('#kind-note').textContent=note;
      if(!original)sheet.querySelector('[form=editor]').lastChild.textContent=v.open?'Start ride':ride?'Save ride':'Save sighting';
      $('#time-info').textContent=[v.date===today?'Today':v.date?dayLabel(v.date):'',v.start,ride&&v.end].filter(Boolean).join(' / ');
    }
    refreshStops(v);
    $('#overnight').hidden=!v.earlier;
    if(ride&&!v.earlier)f.overnight.checked=false;
    if(closing)$('.duration').textContent=minutes(v)?'Time on board  '+duration(minutes(v)):'';
  }
  form.addEventListener('input',refresh);
  form.addEventListener('invalid',event=>{const d=event.target.closest('details');if(d)d.open=true},true);
  form.onsubmit=event=>{
    event.preventDefault();
    const v=values();
    function warn(text,field){
      const d=field.closest('details');if(d)d.open=true;
      const error=$('#error');
      (field.closest('.pair')||field.closest('label')).after(error);
      error.textContent=text;
      field.setAttribute('aria-invalid','true');
      field.setAttribute('aria-describedby','error');
      field.focus({preventScroll:true});
      field.scrollIntoView({block:'center'});
    }
    if(!v.line&&!v.bus)return warn(v.mode==='BG Voz'?'Enter a corridor or train marking.':'Enter a line or vehicle number to save.',f.line);
    if(v.earlier&&!v.overnight)return warn('Confirm Exit next day or adjust the exit time.',f.overnight);
    delete v.eligible;delete v.earlier;
    const active=records.filter(item=>item.open&&item.id!==original);
    if(v.open&&!(original&&r.open)&&active.length)return askTransfer(active,v,old=>commit(v,old));
    commit(v);
  };
  function commit(v,previous){
    if(previous){
      previous.end=v.start;
      previous.open=false;
      previous.overnight=false;
    }
    if(original)records=records.map(item=>item.id===original?v:item);
    else records.unshift({...v,id:nextId++});
    if(city!=='All cities'&&city!==v.city)city='All cities';
    sheet.close();
    if(!original){tab='Overview';vehicleFilter=null;query='';kind='All';window.scrollTo(0,0)}
    render();
    if(original)focusEntry(original);
    else $('#content').focus({preventScroll:true});
    flash(previous?'Transferred at '+v.start:closing?'Log closed'+(minutes(v)?'  /  '+duration(minutes(v)):''):original?'Entry updated':v.open?'Ride started':'Entry saved');
  }
  refresh();
}
function go(dest,vehicle=null){
  if(sheet.open)sheet.close();
  vehicleFilter=vehicle;
  tab=dest;query='';kind='All';$('#toast').textContent='';
  render();window.scrollTo(0,0);$('#content').focus({preventScroll:true});
}
document.addEventListener('click',event=>{
  const el=event.target.closest('[data-act]');
  if(!el)return;
  const [action,arg,idx]=el.dataset.act.split(':');
  const r=records.find(item=>item.id===+arg);
  switch(action){
    case 'theme':{
      const value=document.documentElement.dataset.theme==='dark'?'light':'dark';
      setTheme(value);
      try { localStorage.setItem(themeKey,value); } catch {}
      el.outerHTML=themeButton();
      $('.theme').focus({preventScroll:true});
      return;
    }
    case 'nav':return go(arg);
    case 'history':
      group='Entries';
      return go('Logbook',{key:vehicleKey(r),id:r.id,bus:r.bus,city:r.city,mode:r.mode});
    case 'back-stats':{
      const id=vehicleFilter.id;
      go('Stats');
      const target=$('[data-act="history:'+id+'"]')||$('[data-act="ranking:Vehicles"]');
      target?.focus({preventScroll:true});
      target?.scrollIntoView({block:'center'});
      return;
    }
    case 'weekly':period='Last 7 days';return go('Stats');
    case 'settings':return settings();
    case 'dismiss':return sheet.close();
    case 'add':return editor();
    case 'commutes':return commutes();
    case 'repeat':return editor(null,{city:r.city,mode:r.mode,line:r.line,from:r.from,fromId:r.fromId,toward:direction(r)});
    case 'edit':return editor(r);
    case 'remove':return confirmRemoval(r);
    case 'keep-entry':return $('#remove').close();
    case 'close':return closeLog(r);
    case 'exit-list':return showRoute(routeFor(r),r);
    case 'alight':return closeLog(r,routeFor(r).stops[idx]);
    case 'exit':{
      const to=$('#editor').elements.to;
      to.value=arg;to.dispatchEvent(new Event('input',{bubbles:true}));
      return;
    }
    case 'detail':detail=arg;settings();return;
    case 'period':period=arg;break;
    case 'metric':metric=arg;break;
    case 'rhythm':rhythm=arg;break;
    case 'station-view':stationView=arg;break;
    case 'ranking':ranking=arg;break;
    case 'group':group=arg;break;
    case 'route':return showRoute(lines[arg]);
    case 'guide':routeCity=arg;return go('Routes');
    case 'board':{
      const l=lines[arg];
      return editor(null,{city:l.city,line:l.line,mode:l.mode,from:l.stops[idx]});
    }
    case 'clear':query='';kind='All';if(tab==='Logbook'&&!vehicleFilter)city='All cities';break;
    case 'reset':
      records=examples();city='All cities';routeCity=ns;group='Entries';detail='Recommended';
      period='All time';rhythm='Weekday';stationView='Visits';metric='Rides';ranking='Lines';go('Overview');return flash('Preview reset');
    default:return;
  }
  render();
  (document.querySelector('[data-act="'+el.dataset.act+'"]')||$('#search')||$('#content')).focus({preventScroll:true});
});
document.addEventListener('input',event=>{
  if(event.target.id!=='search')return;
  query=event.target.value;
  $('#results').innerHTML=tab==='Routes'?routeList():journalResults();
});
document.addEventListener('change',({target})=>{
  if(target.id==='filter')city=target.value;
  else if(target.id==='routes-city'){routeCity=target.value;query=''}
  else if(target.id==='stats-period')period=target.value;
  else if(target.id==='kind')kind=target.value;
  else return;
  render();$('#'+target.id).focus({preventScroll:true});
});
render();

